import { api, check, makeUser, mobile, readXlsx, RUN, runChecks, signIn, type Session } from "./verifyHarness";

/**
 * Phase 4 end to end, against a RUNNING local server on carolcrm_dev: month
 * by salesperson, fake leads, days since update and the export.
 *
 *   npx tsx scripts/verify-phase4-reports.ts
 *
 * Exact figures are checked for users who see only their own records, so what
 * else is in the database can't change them. For someone who sees everything,
 * only that the figures add up. Wins are written straight into the
 * collection: converting through the app would notify the real Admin.
 */
type Sales = {
  people: { key: string; label: string }[];
  rows: { key: string; values: number[]; total: number }[];
  totals: number[];
  total: number;
};
type Month = { key: string; lost: number; fake: number };

void runChecks("verify phase 4, reports (writes ZZ TEST data, cleans up by id)", async (created) => {
  const { Lead } = await import("@/models/Lead");
  created.leads = [];

  const [a, b, boss, none] = await Promise.all([
    makeUser(created, "p4a", "sales_executive", ["leads.create", "reports.view"]),
    makeUser(created, "p4b", "sales_executive", ["leads.create", "reports.view"]),
    makeUser(created, "p4all", "sales_executive", ["leads.create", "leads.view_all", "reports.view"]),
    makeUser(created, "p4none", "sales_executive", ["leads.create"]),
  ]);
  const [sA, sB, sBoss, sNone] = await Promise.all([a, b, boss, none].map((u) => signIn(u.email)));

  const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
  const lead = async (tag: string, owner: { _id: unknown } | null, x: object) => {
    const { insertedId } = await Lead.collection.insertOne({
      name: `ZZ TEST ${tag} ${RUN}`, phone: mobile(), source: "Website", stage: "New", owner: owner?._id ?? null, createdBy: a._id,
      activityLog: [], interestedIn: [], tags: [], createdAt: ago(20), updatedAt: ago(1), ...x,
    } as never);
    created.leads.push(String(insertedId));
    return String(insertedId);
  };
  const report = (s: Session, q = "") => api(s, "GET", `/api/reports/leads${q}`);
  const enquiryDate = new Date("2026-08-05");
  const sum = (n: number[]) => n.reduce((x, y) => x + y, 0);

  const before = (await report(sBoss)).body.salesByPerson as Sales;
  await Promise.all([
    lead("oct", a, { stage: "Won", enquiryDate, wonAt: new Date("2026-10-10T06:00:00Z"), finalDealValue: 300000 }),
    lead("nov", a, { stage: "Won", enquiryDate, wonAt: new Date("2026-11-10T06:00:00Z"), finalDealValue: 200000 }),
    lead("undated", a, { stage: "Won", enquiryDate, finalDealValue: 50000 }),
    lead("other", b, { stage: "Won", enquiryDate, wonAt: new Date("2026-10-12T06:00:00Z"), finalDealValue: 70000 }),
    lead("nobody", null, { stage: "Won", enquiryDate, wonAt: new Date("2026-10-13T06:00:00Z"), finalDealValue: 11000 }),
    lead("fake", a, { stage: "Lost", enquiryDate, lostReason: "Fake Lead" }),
    lead("lost", a, { stage: "Lost", enquiryDate, lostReason: "Competitor" }),
  ]);
  const longest = await lead("wait 12", a, { updatedAt: ago(12.5) });
  // Changed longer ago, but called since: this is the shorter wait.
  const called = await lead("wait 9", a, { updatedAt: ago(30), lastContactedAt: ago(9.5) });
  await lead("not stuck", a, { updatedAt: ago(30), lastContactedAt: ago(3) });

  console.log("1. Month by salesperson");
  const all = (await report(sA)).body;
  const mine = all.salesByPerson as Sales;
  check("own wins only, in the month won, with undated ones apart",
    JSON.stringify(mine.rows.map((r) => [r.key, r.values[0], r.total])) ===
      JSON.stringify([["2026-10", 300000, 300000], ["2026-11", 200000, 200000], ["Not recorded", 50000, 50000]]), mine.rows);
  check("no other salesperson's column", mine.people.map((p) => p.key).join() === `${a._id},Unassigned` && !JSON.stringify(all).includes(String(b._id)), mine.people);
  check("totals both ways, equal to the report's", sum(mine.totals) === 550000 && mine.total === 550000 && all.totals.finalDealValue === 550000, mine);
  const oct = (await report(sA, "?from=2026-10-01&to=2026-10-31")).body.salesByPerson as Sales;
  check("follows the date filter, and a period leaves undated wins out", oct.rows.length === 1 && oct.total === 300000, oct);
  const later = (await report(sBoss)).body;
  const every = later.salesByPerson as Sales;
  const of = (s: Sales, key: string) => s.totals[s.people.findIndex((p) => p.key === key)] ?? 0;
  check("someone who sees all leads gets each person and Unassigned", of(every, String(a._id)) === 550000 && of(every, String(b._id)) === 70000 && of(every, "Unassigned") >= 11000 && every.people.at(-1)?.key === "Unassigned", every.people.length);
  check("…and it still adds up", Math.abs(sum(every.totals) - every.total) < 0.01 && Math.abs(sum(every.rows.map((r) => r.total)) - every.total) < 0.01 && every.total === later.totals.finalDealValue && every.total >= before.total, every.total);

  console.log("2. Fake leads");
  const aug = (all.groups.month as Month[]).find((m) => m.key === "2026-08");
  check("counted among the lost ones of the month they enquired", aug?.lost === 2 && aug.fake === 1 && all.totals.fake === 1 && typeof all.fakeName === "string", { aug, name: all.fakeName });
  check("nobody else's", (await report(sB)).body.totals.fake === 0);

  console.log("3. Export");
  const [file, fileB] = await Promise.all([report(sA, "?format=xlsx"), report(sB, "?format=xlsx")]);
  const [first, second, theirs, theirsFirst] = await Promise.all([readXlsx(file.body), readXlsx(file.body, 1), readXlsx(fileB.body, 1), readXlsx(fileB.body)]);
  const fakeColumn = `Of Those Leads, ${all.fakeName}`;
  check("fake leads by month", first.find((r) => r["Grouped By"] === "Month" && r.Name === "Aug 2026")?.[fakeColumn] === 1, first[0]);
  const name = mine.people[0].label;
  check("month by salesperson with its totals",
    second.length === 4 && second[0]["Month Won"] === "Oct 2026" && second[0][name] === 300000 && second[2]["Month Won"] === "Not recorded" &&
      second[3]["Month Won"] === "Total" && second[3][name] === 550000 && second[3].Unassigned === 0 && second[3].Total === 550000, second);
  check("only own figures in either sheet", theirs.length === 2 && theirs[1].Total === 70000 && !(name in theirs[0]) && !JSON.stringify(theirsFirst).includes(name), theirs);
  const empty = await report(sA, "?from=2030-01-01&to=2030-01-31&format=xlsx");
  check("an empty period still opens", empty.status === 200 && (await readXlsx(empty.body, 1)).length === 1);
  check("export and page need reports.view", (await report(sNone, "?format=xlsx")).status === 403 && (await report(sNone)).status === 403);

  console.log("4. Days since update");
  const stuck = (await api(sA, "GET", "/api/leads/followups?window=stuck")).body.leads as { _id: string }[];
  check("the later of contact and change decides the order", stuck.map((l) => l._id).join() === [longest, called].join(), stuck.length);
  const { daysSinceUpdate } = await import("@/lib/attention");
  check("the list carries what the days are worked out from", stuck.map((l) => daysSinceUpdate(l as never)).join() === "12,9");
  const detail = (await api(sA, "GET", `/api/leads/${called}`)).body;
  check("so do the lead's details", daysSinceUpdate(detail.lead ?? detail) === 9);
  check("own stuck leads only", (await api(sB, "GET", "/api/leads/followups?window=stuck")).body.leads.length === 0);
});
