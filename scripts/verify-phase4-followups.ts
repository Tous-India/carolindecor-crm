import { api, check, makeUser, mobile, RUN, runChecks, signIn, type Session } from "./verifyHarness";

/**
 * Phase 4, second part, against a RUNNING local server on carolcrm_dev: Lost
 * leads and follow-ups, the statement logo, mobiles in the lists, and
 * customers on the board.
 *
 *   npx tsx scripts/verify-phase4-followups.ts
 *
 * Figures are for users who see only their own records. Customers are written
 * straight to the collection: converting through the app notifies the real
 * Admin.
 */
type Card = { _id: string; stage: string; isCustomer?: boolean; convertedCustomerId?: string | null; finalDealValue?: number; wonAt?: string };

void runChecks("verify phase 4, follow-ups and board (writes ZZ TEST data, cleans up by id)", async (created) => {
  const { Lead } = await import("@/models/Lead");
  const { Customer } = await import("@/models/Customer");
  const { Project } = await import("@/models/Project");
  Object.assign(created, { projects: [], customers: [], leads: [] });

  const [a, b, viewer] = await Promise.all([
    makeUser(created, "p4fa", "sales_executive", ["leads.create", "payments.view", "projects.manage", "reports.view"]),
    makeUser(created, "p4fb", "sales_executive", ["leads.create"]),
    makeUser(created, "p4fv", "sales_executive", ["leads.create", "customers.view_all"]),
  ]);
  const [sA, sB, sV] = await Promise.all([a, b, viewer].map((u) => signIn(u.email)));

  const day = (days: number) => new Date(Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + days));
  const now = new Date();
  const doc = (tag: string, owner: { _id: unknown }, x: object) => ({
    name: `ZZ TEST ${tag} ${RUN}`, phone: mobile(), source: "Website", stage: "New", owner: owner._id, createdBy: owner._id,
    activityLog: [], interestedIn: [], tags: [], createdAt: now, updatedAt: now, ...x,
  });
  const lead = async (tag: string, x: object = {}, owner = a) => {
    const { insertedId } = await Lead.collection.insertOne(doc(tag, owner, x) as never);
    created.leads.push(String(insertedId));
    return String(insertedId);
  };
  const customer = async (from: string, owner = a, x: object = {}) => {
    const c = await Customer.create({ name: `ZZ TEST cust ${RUN}`, phone: mobile(), owner: owner._id, createdBy: owner._id, convertedFromLead: from, ...x });
    created.customers.push(String(c._id));
    return c;
  };

  console.log("1. Lost leads and follow-ups");
  const lost = { stage: "Lost", lostReason: "Competitor" };
  const [lostOverdue] = await Promise.all([
    lead("lost overdue", { ...lost, isHot: true, nextFollowUpDate: day(-3) }),
    lead("lost today", { ...lost, nextFollowUpDate: day(0) }),
    lead("lost tomorrow", { ...lost, nextFollowUpDate: day(1) }),
    lead("open overdue", { isHot: true, nextFollowUpDate: day(-3) }),
    lead("open today", { nextFollowUpDate: day(0) }),
    lead("open tomorrow", { nextFollowUpDate: day(1) }),
    lead("won overdue", { stage: "Won", finalDealValue: 1000, wonAt: day(-1), isHot: true, nextFollowUpDate: day(-3) }),
  ]);
  const windowOf = async (w: string, s: Session = sA) =>
    (await api(s, "GET", `/api/leads/followups?window=${w}`)).body as { leads: { _id: string; stage: string }[]; counts: Record<string, number> };
  const dash = async (s: Session = sA) => (await api(s, "GET", "/api/dashboard")).body;
  const tabs = await Promise.all(["today", "tomorrow", "next7", "overdue"].map((w) => windowOf(w)));
  check("no Lost lead in Today, Tomorrow, Next 7 days or Overdue", tabs.every((t) => t.leads.every((l) => l.stage !== "Lost")) && tabs.map((t) => t.leads.length).join() === "1,1,2,2", tabs.map((t) => t.leads.length));
  check("…nor in their counts", [tabs[0].counts.today, tabs[0].counts.tomorrow, tabs[0].counts.next7, tabs[0].counts.overdue].join() === "1,1,2,2", tabs[0].counts);
  check("Won still counts", tabs[3].leads.some((l) => l.stage === "Won"));
  const hot = await windowOf("hot");
  check("Hot: no Lost lead in the list or the count; open and Won ones stay", hot.leads.map((l) => l.stage).sort().join() === "New,Won" && hot.counts.hot === 2, { stages: hot.leads.map((l) => l.stage), n: hot.counts.hot });
  check("…the hot mark stays on the lead", (await Lead.findById(lostOverdue, "isHot").lean())?.isHot === true);
  const d = await dash();
  check("Dashboard: due box, due list and overdue leave them out", d.metrics.followUpsDueToday === 3 && d.followUpsDue.length === 3 && d.followUpsDue.every((l: { stage: string }) => l.stage !== "Lost") && d.attention.overdueFollowUps === 2, { m: d.metrics.followUpsDueToday, a: d.attention });
  const kept = await Lead.findById(lostOverdue, "nextFollowUpDate").lean();
  check("the date stays on the lead", kept?.nextFollowUpDate?.getTime() === day(-3).getTime());
  const reopened = await api(sA, "PATCH", `/api/leads/${lostOverdue}`, { stage: "Contacted" });
  check("reopened, it is back in Overdue with the same date", reopened.status === 200 && (await windowOf("overdue")).leads.some((l) => l._id === lostOverdue) && String(reopened.body.lead.nextFollowUpDate).slice(0, 10) === day(-3).toISOString().slice(0, 10));
  const hotAgain = await windowOf("hot");
  check("…and in Hot", hotAgain.counts.hot === 3 && hotAgain.leads.some((l) => l._id === lostOverdue));
  await api(sA, "PATCH", `/api/leads/${lostOverdue}`, { stage: "Lost", lostReason: "Competitor" });
  check("lost again, it leaves again", (await windowOf("hot")).counts.hot === 2 && (await windowOf("overdue")).counts.overdue === 2 && (await dash()).attention.overdueFollowUps === 2);

  console.log("2. Board");
  const became = await lead("became", { stage: "Negotiation", nextFollowUpDate: day(-3) });
  const theirs = await lead("their customer", { stage: "Won", finalDealValue: 700, wonAt: day(-40) });
  const [mine, other] = await Promise.all([customer(became, a, { finalDealValue: 5000 }), customer(theirs, b)]);
  await lead("spam", { isSpam: true });
  const many = await Lead.collection.insertMany(
    Array.from({ length: 52 }, (_, i) => doc(`won ${i}`, a, { stage: "Won", finalDealValue: 100, wonAt: day(-60 - i) })) as never[]
  );
  created.leads.push(...Object.values(many.insertedIds).map(String));
  const boardOf = async (s: Session) => (await api(s, "GET", "/api/leads/board")).body.leads as Card[];
  const board = await boardOf(sA);
  const card = board.find((l) => l._id === became);
  check("a converted lead sits under Won, whatever its stage says", card?.stage === "Won" && card.isCustomer === true && card.convertedCustomerId === String(mine._id), card);
  check("…with the customer's deal value and date when the lead has none", card?.finalDealValue === 5000 && !!card.wonAt, card);
  const hidden = board.find((l) => l._id === theirs);
  check("someone else's customer is tagged, without a way to open them", hidden?.isCustomer === true && hidden.convertedCustomerId === null && !JSON.stringify(board).includes(String(other._id)), hidden);
  check("…and the customer route refuses it too", (await api(sA, "GET", `/api/customers/${other._id}`)).status === 404);
  const byStage = (await dash()).leadsByStage as { stage: string; count: number }[];
  check("every column's full count is the Dashboard's", byStage.every((s) => board.filter((l) => l.stage === s.stage).length === s.count) && board.filter((l) => l.stage === "Won").length === 55, byStage);
  check("own leads only", (await boardOf(sB)).length === 0 && (await boardOf(sV)).length === 0);
  check("a converted lead is in no follow-up tab", !(await windowOf("overdue")).leads.some((l) => l._id === became));

  console.log("3. Mobile in the lists, and the statement");
  const project = await Project.create({
    customer: mine._id, type: "Modular Kitchen", amount: 100000, projectDate: day(-20), createdBy: a._id, status: "Completed", completedDate: day(-2),
    stagePlan: [["Booking", 30], ["Production", 40], ["Before Installation", 25], ["Handover", 5]].map(([stage, percent]) => ({ stage, percent, dueDate: null })) as never,
  });
  created.projects.push(String(project._id));
  const [pay, done] = await Promise.all([api(sA, "GET", "/api/payments"), api(sA, "GET", "/api/projects?status=Completed")]);
  check("Payments list carries the mobile", pay.body.rows.length === 1 && pay.body.rows[0].customer.phone === mine.phone, pay.body.rows?.[0]?.customer);
  check("Completed list carries the mobile", done.body.projects.length === 1 && done.body.projects[0].customer.phone === mine.phone);
  const pdf = await api(sA, "GET", `/api/projects/${project._id}/statement`);
  check("the statement has the logo", pdf.status === 200 && Buffer.from(pdf.body).includes("/Subtype /Image"));
});
