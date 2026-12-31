import { api, check, makeUser, mobile, readXlsx, RUN, runChecks, signIn, type Session } from "./verifyHarness";

/**
 * Part D end to end, against a RUNNING local server on carolcrm_dev: stuck
 * leads, the attention counts, the board, reports and completed projects.
 *
 *   npx tsx scripts/verify-phase2-reports.ts
 *
 * Figures are checked for a user who sees only their own records, so what
 * else is in the database can't change them.
 */
void runChecks("verify phase 2, reports (writes ZZ TEST data, cleans up by id)", async (created) => {
  const { Lead } = await import("@/models/Lead");
  const { Customer } = await import("@/models/Customer");
  const { Project } = await import("@/models/Project");
  const { Payment } = await import("@/models/Payment");
  Object.assign(created, { payments: [], projects: [], customers: [], leads: [] });

  const own = ["leads.create", "customers.create", "projects.manage", "reports.view"];
  const [exec, plain, payer] = await Promise.all([
    makeUser(created, "exec", "sales_executive", [...own, "payments.view"]),
    makeUser(created, "plain", "sales_executive", own),
    makeUser(created, "none", "sales_executive", ["leads.create"]),
  ]);
  const [sExec, sPlain, sNone] = await Promise.all([exec, plain, payer].map((u) => signIn(u.email)));

  const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
  /** Straight into the collection, so the ages are what the test says. */
  const lead = async (tag: string, x: object = {}, owner = exec) => {
    const { insertedId } = await Lead.collection.insertOne({
      name: `ZZ TEST ${tag} ${RUN}`, phone: mobile(), source: "Website", stage: "New", owner: owner._id, createdBy: owner._id,
      activityLog: [], interestedIn: [], tags: [], createdAt: ago(20), updatedAt: ago(1), ...x,
    } as never);
    created.leads.push(String(insertedId));
    return String(insertedId);
  };
  const future = new Date(Date.now() + 5 * 86_400_000);
  const [stuck, called] = await Promise.all([
    lead("stuck", { updatedAt: ago(8), nextFollowUpDate: future }),
    lead("called", { updatedAt: ago(8), lastContactedAt: ago(3), nextFollowUpDate: future }),
    lead("recent", { updatedAt: ago(6), nextFollowUpDate: ago(2), quotationValue: 100000 }),
    lead("held", { updatedAt: ago(30), stage: "On Hold" }),
    lead("lost", { updatedAt: ago(30), stage: "Lost", lostReason: "Competitor", enquiryDate: new Date("2026-11-03") }),
    lead("spam", { updatedAt: ago(30), isSpam: true }),
  ]);
  const won = await lead("won", { stage: "Won", enquiryDate: new Date("2026-10-10"), wonAt: new Date("2026-11-20T10:00:00Z"), quotationValue: 420000, finalDealValue: 390000, city: "Sonipat" });
  const became = await lead("became", { stage: "Negotiation", updatedAt: ago(30), enquiryDate: new Date("2026-11-05"), wonAt: new Date("2026-12-01"), finalDealValue: 110000, source: "BNI" });
  const theirs = await lead("theirs", { updatedAt: ago(30) }, plain);
  const customer = await Customer.create({ name: `ZZ TEST cust ${RUN}`, phone: mobile(), owner: exec._id, createdBy: exec._id, convertedFromLead: became, city: "Gohana" });
  created.customers.push(String(customer._id));
  const project = await Project.create({
    customer: customer._id, type: "Modular Kitchen", amount: 100000, projectDate: new Date("2026-03-01"), createdBy: exec._id, status: "Completed", completedDate: new Date("2026-03-31"),
    stagePlan: [["Booking", 30], ["Production", 40], ["Before Installation", 25], ["Handover", 5]].map(([stage, percent]) => ({ stage, percent, dueDate: stage === "Booking" ? ago(10) : null })) as never,
  });
  created.projects.push(String(project._id));
  const pay = (amount: number, x: object = {}) => ({ project: project._id, stage: "Booking" as const, amount, receivedOn: new Date("2026-11-25"), mode: "UPI" as const, enteredBy: exec._id, enteredByName: "ZZ TEST", idempotencyKey: `rep-${RUN}-${amount}`, ...x });
  for (const p of [pay(12000), pay(500, { cancelledAt: new Date(), cancelReason: "Test", cancelledByName: "ZZ TEST" })]) created.payments.push(String((await Payment.create(p))._id));

  console.log("1. Stuck, no date, overdue");
  const windowOf = async (w: string, s: Session = sExec) => (await api(s, "GET", `/api/leads/followups?window=${w}`)).body;
  const ids = (b: { leads: { _id: string }[] }) => b.leads.map((l) => l._id).sort();
  const st = await windowOf("stuck");
  check("stuck: untouched for 8 days and On Hold are in; contacted 3 days ago, Lost, Won, converted and spam are out", st.leads.length === 2 && ids(st).includes(stuck) && !ids(st).includes(called), st.leads.map((l: { name: string }) => l.name));
  check("…longest wait first", st.leads[0].name.includes("held"));
  const nd = await windowOf("nodate");
  check("no date: open leads only", nd.leads.length === 1 && nd.leads[0].name.includes("held") && nd.counts.nodate === 1 && nd.counts.stuck === 2, nd.counts);
  const touched = await api(sExec, "PATCH", `/api/leads/${stuck}`, { nextFollowUpDate: "2027-01-05" });
  check("updating a lead takes it off the stuck list", touched.status === 200 && (await windowOf("stuck")).counts.stuck === 1);
  check("only own leads for someone without view_all", ids(await windowOf("stuck", sPlain)).join() === theirs);

  console.log("2. Dashboard counts");
  const dash = (await api(sExec, "GET", "/api/dashboard")).body;
  check("counts match the lists they open", dash.attention?.stuckLeads === 1 && dash.attention.leadsWithoutFollowUp === 1 && dash.attention.overdueFollowUps === 1, dash.attention);
  check("overdue payments: one project, what is still owed on the stage", dash.attention?.overduePayments?.count === 1 && dash.attention.overduePayments.amount === 18000, dash.attention);
  check("…withheld without payments.view", (await api(sPlain, "GET", "/api/dashboard")).body.attention.overduePayments === null);

  console.log("3. Reports");
  const report = async (q = "", s: Session = sExec) => api(s, "GET", `/api/reports/leads${q}`);
  check("needs reports.view", (await report("", sNone)).status === 403 && [401, 307].includes((await api(null, "GET", "/api/reports/leads")).status));
  const all = (await report()).body;
  check("totals agree with the dashboard", all.totals.all === dash.metrics.allLeads && all.totals.won === dash.metrics.wonLeads && all.totals.open === dash.metrics.openLeads && all.totals.conversionRate === dash.metrics.conversionRate, { r: all.totals, d: dash.metrics });
  check("deal value, average, received (cancelled left out)", all.totals.finalDealValue === 500000 && all.totals.averageDealSize === 250000 && all.totals.received === 12000, all.totals);
  const nov = (await report("?from=2026-11-01&to=2026-11-30")).body;
  check("November: 2 enquiries, 1 won then, 50% conversion", nov.totals.all === 2 && nov.totals.won === 1 && nov.totals.lost === 1 && nov.totals.conversionRate === 50 && nov.totals.finalDealValue === 390000 && nov.totals.received === 12000, nov.totals);
  check("received is credited to the lead's source and the customer's city", nov.groups.source.find((g: { label: string }) => g.label === "BNI")?.received === 12000 && nov.groups.city.find((g: { label: string }) => g.label === "Gohana")?.received === 12000, nov.groups.source);
  check("lost reasons", nov.groups.lostReason.length === 1 && nov.groups.lostReason[0].label === "Competitor");
  check("forecast ignores the dates, and Measurement counts at 30%", nov.forecast.total === 5000 && nov.forecast.rows.find((r: { stage: string }) => r.stage === "Measurement")?.percent === 30, nov.forecast);
  const p = (await report("", sPlain)).body;
  check("without payments.view, no amount received anywhere", p.totals.received === null && p.groups.owner.every((g: { received: unknown }) => g.received === null), p.totals);
  check("own leads only", p.totals.all === 1, p.totals);
  const byMonth = nov.groups.month.find((g: { key: string }) => g.key === "2026-11");
  check("conversion is made of the leads' own won count, not the month's sales", all.groups.month.every((g: { leads: number; leadsWon: number; conversion: number | null }) => g.conversion === (g.leads ? Math.round((g.leadsWon / g.leads) * 1000) / 10 : null)) && byMonth?.leads === 2 && nov.totals.leadsWon === 1 && all.totals.leadsWon === all.totals.won, { byMonth, t: nov.totals });
  check("a bad date is refused", (await report("?from=2026-02-31")).status === 400);
  const [xl, xlPlain] = await Promise.all([report("?format=xlsx"), report("?format=xlsx", sPlain)]);
  const [rows, rowsPlain] = await Promise.all([readXlsx(xl.body), readXlsx(xlPlain.body)]);
  check("export has the same figures", rows.some((r) => r["Grouped By"] === "City" && r.Name === "Sonipat" && r["Final Deal Value"] === 390000) && "Amount Received" in rows[0] && "Of Those Leads, Won So Far" in rows[0] && "Won (by Date Won)" in rows[0], rows.slice(0, 3));
  check("…without the received column when payments are hidden", rowsPlain.length > 0 && !("Amount Received" in rowsPlain[0]));
  check("export needs reports.view", (await report("?format=xlsx", sNone)).status === 403);

  console.log("4. Board");
  const board = (await api(sExec, "GET", "/api/leads/board")).body.leads as { _id: string; stage: string; isCustomer?: boolean }[];
  check("every stage, Won and Lost included, spam not; a converted lead is under Won", board.length === 7 && board.some((l) => l._id === won) && board.find((l) => l._id === became)?.stage === "Won" && board.find((l) => l._id === became)?.isCustomer === true, board.length);
  check("own leads only", (await api(sPlain, "GET", "/api/leads/board")).body.leads.length === 1);
  check("signed out refused", [401, 307].includes((await api(null, "GET", "/api/leads/board")).status));

  console.log("5. Completed projects");
  const done = (await api(sExec, "GET", "/api/projects?status=Completed")).body.projects;
  check("listed with its handover date", done.length === 1 && done[0].completedDate.startsWith("2026-03-31"), done);
  check("nobody else's", (await api(sPlain, "GET", "/api/projects?status=Completed")).body.projects.length === 0);
});
