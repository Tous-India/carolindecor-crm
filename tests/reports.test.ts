import { describe, expect, it } from "vitest";
import { DEFAULT_BUSINESS } from "@/lib/businessSettings";
import { computeForecast, computeReport, everyMonth, reportColumns, type ReportLead } from "@/lib/reports";
import { addDays, startOfToday } from "@/lib/followupDates";
import { financialYear } from "@/lib/financialYear";
import { computeLeadMetrics } from "@/lib/leadMetrics";
import { daysSinceUpdate, followUpStatus, isStuck, stuckFilter } from "@/lib/attention";

let n = 0;
const lead = (x: Partial<ReportLead>): ReportLead => ({ _id: `l${++n}`, stage: "New", createdAt: "2026-05-10T06:00:00Z", source: "Website", ...x });
const day = (d: string) => new Date(`${d}T00:00:00Z`);

describe("sales report", () => {
  const march = lead({ enquiryDate: "2026-03-05", stage: "Won", wonAt: "2026-06-10T08:00:00Z", city: "Sonipat", quotationValue: 400000, finalDealValue: 390000, owner: "u1" });
  const lost = lead({ enquiryDate: "2026-06-02", stage: "Lost", lostReason: "Competitor", city: "Other", cityOther: "Jind", quotationValue: 100000.1 });
  const open = lead({ enquiryDate: "2026-06-03", quotationValue: 200000.2, city: "Sonipat", owner: "u1" });
  const became = lead({ enquiryDate: "2026-06-04", stage: "Contacted" });
  const spam = lead({ isSpam: true, enquiryDate: "2026-06-04", quotationValue: 999 });
  const leads = [march, lost, open, became, spam];
  const conversions = new Map([[String(became._id), { at: "2026-07-01T00:00:00Z", finalDealValue: 110000 }]]);
  const receipts = [
    { amount: 70000.1, on: "2026-06-15", city: "Sonipat", source: "Website", owner: "u1" },
    { amount: 0.2, on: "2026-07-15", city: "Sonipat", source: "Website", owner: "u1" },
  ];
  const run = (from?: string, to?: string) =>
    computeReport({ leads, conversions, receipts, from: from ? day(from) : null, to: to ? day(to) : null, ownerNames: new Map([["u1", "Asha"]]) });

  it("agrees with the Dashboard when no dates are chosen", () => {
    const r = run();
    const m = computeLeadMetrics(leads, conversions.keys());
    expect([r.total.leads, r.open, r.total.won, r.total.lost, r.total.conversion]).toEqual([m.all, m.open, m.won, m.lost, m.conversionRate]);
    expect(r.total.received).toBe(70000.3);
    expect(r.averageDealSize).toBe(250000);
  });
  it("counts a lead where it enquired and a win where it was won", () => {
    const months = Object.fromEntries(run().groups.month.map((m) => [m.label, m]));
    expect(months["Mar 2026"]).toMatchObject({ leads: 1, won: 0, conversion: 100, finalDealValue: 0 });
    expect(months["Jun 2026"]).toMatchObject({ leads: 3, won: 1, lost: 1, conversion: 33.3, finalDealValue: 390000, received: 70000.1, quotationValue: 300000.3 });
    expect(months["Jul 2026"]).toMatchObject({ leads: 0, won: 1, conversion: null, finalDealValue: 110000, received: 0.2 });
  });
  it("shows why a month with no sales can have 100% conversion", () => {
    const enquired = { enquiryDate: "2026-07-08", stage: "Won", finalDealValue: 100000 };
    const r = computeReport({
      leads: [
        lead({ ...enquired, wonAt: "2026-09-15T00:00:00Z" }),
        lead({ ...enquired, wonAt: "2026-10-01T00:00:00Z" }),
        lead({ enquiryDate: "2026-09-02" }),
      ],
      conversions: new Map(),
      receipts: [],
    });
    const [jul, sep, oct] = r.groups.month;
    expect(jul).toMatchObject({ label: "Jul 2026", leads: 2, leadsWon: 2, conversion: 100, won: 0, finalDealValue: 0 });
    expect(sep).toMatchObject({ label: "Sep 2026", leads: 1, leadsWon: 0, conversion: 0, won: 1, finalDealValue: 100000 });
    expect(oct).toMatchObject({ label: "Oct 2026", leads: 0, leadsWon: 0, conversion: null, won: 1 });
    // Every win is counted once in each column, so both totals agree.
    expect(r.total).toMatchObject({ leads: 3, leadsWon: 2, won: 2, conversion: 66.7, finalDealValue: 200000 });
  });
  it("never gives two columns the same name when they can differ", () => {
    for (const when of ["this month", "in this period"] as const) {
      const names = Object.values(reportColumns(when));
      expect(new Set(names).size).toBe(names.length);
    }
  });
  it("includes both ends of the chosen dates and nothing else", () => {
    expect(run("2026-06-02", "2026-06-10").total).toMatchObject({ leads: 3, won: 1, lost: 1, received: 0 });
    expect(run("2026-06-03", "2026-06-09").total).toMatchObject({ leads: 2, won: 0, lost: 0 });
  });
  it("groups by city, salesperson and lost reason", () => {
    const { groups } = run();
    expect(groups.city.find((c) => c.label === "Jind")).toMatchObject({ leads: 1, lost: 1 });
    expect(groups.city.find((c) => c.label === "Not recorded")).toMatchObject({ leads: 1, won: 1 });
    expect(groups.owner.find((o) => o.label === "Asha")).toMatchObject({ leads: 2, won: 1, received: 70000.3 });
    expect(groups.lostReason).toHaveLength(1);
    expect(groups.lostReason[0]).toMatchObject({ label: "Competitor", lost: 1, quotationValue: 100000.1 });
  });
  it("makes every grouping add up to the total", () => {
    const { groups, total } = run();
    for (const g of ["month", "city", "source", "owner"] as const)
      for (const k of ["leads", "leadsWon", "won", "lost", "finalDealValue", "received"] as const)
        expect(Math.round(groups[g].reduce((s, r) => s + r[k], 0) * 100)).toBe(Math.round(total[k] * 100));
  });
  it("never invents a date or a value for an old win", () => {
    const old = computeReport({ leads: [lead({ stage: "Won" })], conversions: new Map(), receipts: [] });
    expect(old).toMatchObject({ wonWithoutDate: 1, wonWithoutValue: 1, averageDealSize: null });
    expect(old.groups.month.find((m) => m.key === "Not recorded")?.won).toBe(1);
    expect(computeReport({ leads: [lead({ stage: "Won" })], conversions: new Map(), receipts: [], from: day("2000-01-01") }).total.won).toBe(0);
  });
  it("uses Indian days for a lead with only a created time", () => {
    const late = lead({ createdAt: "2026-05-31T19:00:00Z" });
    expect(computeReport({ leads: [late], conversions: new Map(), receipts: [] }).groups.month[0].label).toBe("Jun 2026");
  });
});

describe("month by salesperson", () => {
  const won = (owner: string | null, wonAt: string | null, finalDealValue: number | null) =>
    lead({ stage: "Won", enquiryDate: "2026-01-05", owner, wonAt, finalDealValue });
  const leads = [
    won("u1", "2026-02-10T06:00:00Z", 100000.1),
    won("u1", "2026-02-11T06:00:00Z", 200000.2),
    won("u2", "2026-02-12T06:00:00Z", 50000),
    won("u3", "2026-05-31T19:00:00Z", 70000), // 1 June in India
    won(null, "2026-05-02T06:00:00Z", 30000),
    won("u2", null, 40000),
    won("u2", "2026-04-02T06:00:00Z", null),
    lead({ owner: "u4", finalDealValue: 999999 }),
  ];
  // Two people can have the same name.
  const ownerNames = new Map([["u1", "Zoya"], ["u2", "Asha"], ["u3", "Asha"], ["u4", "Never sold"]]);
  const run = (from?: string, to?: string) =>
    computeReport({ leads, conversions: new Map(), receipts: [], ownerNames, from: from ? day(from) : null, to: to ? day(to) : null });

  it("puts each deal in the month it was won, under its owner", () => {
    const { salesByPerson: s } = run();
    expect(s.people.map((p) => p.key)).toEqual(["u2", "u3", "u1", "Unassigned"]);
    expect(s.rows.map((r) => [r.label, ...r.values, r.total])).toEqual([
      ["Feb 2026", 50000, 0, 300000.3, 0, 350000.3],
      ["Apr 2026", 0, 0, 0, 0, 0],
      ["May 2026", 0, 0, 0, 30000, 30000],
      ["Jun 2026", 0, 70000, 0, 0, 70000],
      ["Not recorded", 40000, 0, 0, 0, 40000],
    ]);
    expect([s.totals, s.total]).toEqual([[90000, 70000, 300000.3, 30000], 490000.3]);
  });
  it("adds up both ways to the report's final deal value, with and without dates", () => {
    for (const r of [run(), run("2026-02-11", "2026-05-31"), run("2030-01-01")]) {
      const { rows, totals, total } = r.salesByPerson;
      const sum = (n: number[]) => Math.round(n.reduce((a, b) => a + b, 0) * 100) / 100;
      expect(total).toBe(r.total.finalDealValue);
      expect(sum(totals)).toBe(total);
      expect(sum(rows.map((x) => x.total))).toBe(total);
      for (const row of rows) expect(row.total).toBe(r.groups.month.find((m) => m.key === row.key)?.finalDealValue);
    }
  });
  it("keeps everyone's column when dates are chosen, and leaves undated wins out", () => {
    const s = run("2026-05-01", "2026-05-31").salesByPerson;
    expect(s.people).toHaveLength(4);
    expect(s.rows.map((r) => r.label)).toEqual(["May 2026"]);
  });
});

it("counts fake leads among the lost ones of the month they enquired", () => {
  const at = (enquiryDate: string, lostReason: string, stage = "Lost") => lead({ enquiryDate, lostReason, stage });
  const leads = [at("2026-01-03", "Fake Lead"), at("2026-01-04", "Not genuine"), at("2026-01-05", "Competitor"), at("2026-02-05", "Fake Lead"), at("2026-02-06", "Fake Lead", "New")];
  const run = (isFake?: (r: string) => boolean) => computeReport({ leads, conversions: new Map(), receipts: [], isFake });
  expect(run().groups.month.map((m) => [m.lost, m.fake])).toEqual([[3, 1], [1, 1]]);
  expect(run((r) => r === "Not genuine").total).toMatchObject({ lost: 4, fake: 1 });
  expect(reportColumns("this month", "Not genuine").fake).toBe("Of those leads, Not genuine");
});

it("lists every month between the first and the last for the charts", () => {
  expect(everyMonth(["2026-02", "Not recorded", "2025-11"]).map((m) => m.label)).toEqual(["Nov 2025", "Dec 2025", "Jan 2026", "Feb 2026"]);
  expect(everyMonth(["Not recorded"])).toEqual([]);
  // A mistyped year does not draw a hundred years.
  expect(everyMonth(["1926-01", "2026-01"])).toHaveLength(2);
});

describe("weighted forecast", () => {
  it("uses the agreed percentages, and open leads only", () => {
    const at = (stage: string, quotationValue: number | null = 100000) => lead({ stage, quotationValue });
    const converted = at("Negotiation");
    const f = computeForecast(
      [at("New"), at("Contacted"), at("In Designing"), at("Site Visit"), at("Quotation Sent"), at("Negotiation"), at("On Hold"), at("Measurement"), at("Won"), at("Lost"), at("New", null), converted],
      new Set([String(converted._id)]),
      DEFAULT_BUSINESS.forecastPercents
    );
    expect(f.total).toBe(5000 + 10000 + 20000 + 30000 + 50000 + 70000 + 10000 + 30000);
    expect(f.rows.find((r) => r.stage === "Measurement")).toMatchObject({ percent: 30, weighted: 30000 });
    expect(f.withoutValue).toBe(1);
  });
});

it("puts a day in its Indian financial year", () => {
  expect([
    "2026-03-31", "2026-04-01", "2027-03-31", "2099-12-01", "2026-03-31T18:30:00Z",
  ].map(financialYear)).toEqual(["2025-26", "2026-27", "2026-27", "2099-00", "2026-27"]);
});

it("calls a lead stuck only after more than seven days without contact or change", () => {
  const f = stuckFilter(DEFAULT_BUSINESS.stuckDays, new Date("2026-12-26T10:00:00Z"));
  expect(f.updatedAt.$lt.toISOString()).toBe("2026-12-19T10:00:00.000Z");
  expect(f.lastContactedAt.$not.$gte).toEqual(f.updatedAt.$lt);
  expect(f.stage.$nin).toEqual(["Won", "Lost"]);
});

it("counts the days since an update by the same rule as Stuck", () => {
  const now = new Date("2026-12-26T10:00:00Z");
  const before = stuckFilter(7, now).updatedAt.$lt;
  const ago = (ms: number) => new Date(before.getTime() + ms).toISOString();
  expect(daysSinceUpdate({ updatedAt: ago(-1) }, now)).toBe(7); // stuck
  expect(daysSinceUpdate({ updatedAt: ago(1) }, now)).toBe(6); // not yet
  expect(daysSinceUpdate({ updatedAt: ago(-86_400_000 * 20), lastContactedAt: ago(-86_400_000) }, now)).toBe(8);
  expect(daysSinceUpdate({ updatedAt: ago(-86_400_000), lastContactedAt: null }, now)).toBe(8);
  expect(daysSinceUpdate({ updatedAt: now, lastContactedAt: "2026-12-30" }, now)).toBe(0);
  expect(daysSinceUpdate({}, now)).toBeNull();
});

it("calls one lead stuck exactly when the Stuck tab would list it", () => {
  const now = new Date("2026-12-26T10:00:00Z");
  const before = stuckFilter(7, now).updatedAt.$lt.getTime();
  const at = (ms: number, x: object = {}) => isStuck({ stage: "New", updatedAt: new Date(before + ms), ...x }, 7, now);
  // 7 days and an hour is stuck, though it shows as 7 days.
  expect([at(-3_600_000), at(-1), at(0), at(1)]).toEqual([true, true, false, false]);
  expect(at(-1, { lastContactedAt: now })).toBe(false);
  expect(at(-1, { stage: "On Hold" })).toBe(true);
  for (const x of [{ stage: "Won" }, { stage: "Lost" }, { isSpam: true }, { convertedCustomerId: "c1" }]) expect(at(-1, x)).toBe(false);
});

it("labels a follow-up as the Follow-ups page files it", () => {
  const on = (days: number, x: object = {}) => followUpStatus({ stage: "New", nextFollowUpDate: addDays(startOfToday(), days), ...x });
  expect([on(-1), on(0), on(1), on(30)]).toEqual(["Overdue", "Today", "Upcoming", "Upcoming"]);
  expect(followUpStatus({ stage: "New" })).toBe("No date");
  // Won still counts while it has a date; it is not "missing" one.
  expect([on(-1, { stage: "Won" }), followUpStatus({ stage: "Won" })]).toEqual(["Overdue", null]);
  for (const x of [{ stage: "Lost" }, { isSpam: true }, { convertedCustomerId: "c1" }]) expect(on(-1, x)).toBeNull();
});
