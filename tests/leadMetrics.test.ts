import { describe, expect, it } from "vitest";
import {
  computeLeadMetrics,
  effectiveStage,
  isOpenLead,
  NO_OWNER_KEY,
  type MetricLead,
} from "@/lib/leadMetrics";

const A = "owner-a";
const B = "owner-b";

/**
 * A small pipeline that reproduces the reported bug: the Dashboard and the
 * Reports page disagreed because Won and converted leads were dropped by one
 * and not the other.
 */
const leads: MetricLead[] = [
  { _id: "1", stage: "New", owner: A, source: "Website", isHot: true },
  { _id: "2", stage: "Contacted", owner: A, source: "Referral" },
  { _id: "3", stage: "Site Visit", owner: B, source: "Website" },
  { _id: "4", stage: "Lost", owner: B, source: "Walk-in" },
  { _id: "5", stage: "Won", owner: A, source: "Referral" }, // won, never converted
  { _id: "6", stage: "Won", owner: B, source: "Website" }, // won AND converted
  { _id: "7", stage: "Contacted", owner: A, source: "Referral" }, // converted, stage edited later
  { _id: "8", stage: "New", owner: null, source: "Website" }, // unassigned website lead
  { _id: "9", stage: "New", owner: null, source: "Website", isSpam: true }, // spam
];
const converted = ["6", "7"];

describe("computeLeadMetrics", () => {
  const m = computeLeadMetrics(leads, converted);

  it("excludes spam from every count", () => {
    expect(m.all).toBe(8);
    expect(Object.values(m.byStage).reduce((a, b) => a + b, 0)).toBe(8);
    expect(m.bySource.Website).toBe(4); // 1, 3, 6, 8 — not the spam lead 9
  });

  it("counts Won as stage Won OR converted — each lead once", () => {
    // 5 (stage Won), 6 (Won and converted — once, not twice), 7 (converted).
    expect(m.won).toBe(3);
    expect(m.byStage.Won).toBe(3);
  });

  it("a converted lead counts as Won even after its stage was edited", () => {
    expect(m.byStage.Contacted).toBe(1); // only lead 2; lead 7 is under Won
  });

  it("open = not Won, not Lost, not converted, not spam", () => {
    // 1, 2, 3, 8
    expect(m.open).toBe(4);
    expect(m.lost).toBe(1);
    expect(m.open + m.won + m.lost).toBe(m.all);
  });

  it("conversion = Won / all leads", () => {
    expect(m.conversionRate).toBe(37.5); // 3 / 8
  });

  it("hot counts open leads only", () => {
    expect(m.hotOpen).toBe(1);
    const closedHot = computeLeadMetrics([{ _id: "x", stage: "Won", isHot: true }], []);
    expect(closedHot.hotOpen).toBe(0);
  });

  it("breaks down by owner, with unassigned leads under their own key", () => {
    expect(m.byOwner[A]).toEqual({ all: 4, won: 2 });
    expect(m.byOwner[B]).toEqual({ all: 3, won: 1 });
    expect(m.byOwner[NO_OWNER_KEY]).toEqual({ all: 1, won: 0 });
  });

  it("is 0% rather than NaN with no leads", () => {
    const empty = computeLeadMetrics([], []);
    expect(empty.all).toBe(0);
    expect(empty.conversionRate).toBe(0);
  });

  it("accepts converted ids as ObjectId-like values", () => {
    const ids = [{ toString: () => "6" }, { toString: () => "7" }];
    expect(computeLeadMetrics(leads, ids).won).toBe(3);
  });

  it("counts leads created since a date", () => {
    const dated = computeLeadMetrics(
      [
        { _id: "a", stage: "New", createdAt: "2026-12-01T10:00:00Z" },
        { _id: "b", stage: "New", createdAt: "2026-11-30T10:00:00Z" },
        { _id: "c", stage: "Won", createdAt: "2026-12-20T10:00:00Z" },
      ],
      [],
      { since: new Date("2026-12-01T00:00:00Z") }
    );
    expect(dated.createdSince).toBe(2);
  });
});

describe("effectiveStage / isOpenLead", () => {
  const set = new Set(["7"]);
  it("reads an unknown stage as New rather than dropping the lead", () => {
    expect(effectiveStage({ _id: "z", stage: "Converted" }, new Set())).toBe("New");
  });
  it("a converted lead is not open", () => {
    expect(isOpenLead({ _id: "7", stage: "Contacted" }, set)).toBe(false);
  });
  it("a spam lead is not open", () => {
    expect(isOpenLead({ _id: "s", stage: "New", isSpam: true }, new Set())).toBe(false);
  });
});
