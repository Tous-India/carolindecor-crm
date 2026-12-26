import { describe, expect, it } from "vitest";
import { buildSearchFilter, escapeRegex, phoneSearchDigits } from "@/lib/search";
import { lastWonEntryDate, stageTimestamps } from "@/lib/leadStage";

describe("search", () => {
  it("returns nothing for an empty query", () => {
    expect(buildSearchFilter("")).toBeNull();
    expect(buildSearchFilter("   ")).toBeNull();
    expect(buildSearchFilter(null)).toBeNull();
  });

  it("escapes regex characters so a query can't widen the match", () => {
    expect(escapeRegex("a.*b")).toBe("a\\.\\*b");
    const f = buildSearchFilter(".*") as { $or: { name?: { $regex: string } }[] };
    expect(f.$or[0].name?.$regex).toBe("\\.\\*");
  });

  it("searches name and email for text, but not phone", () => {
    const f = buildSearchFilter("Rahul") as { $or: Record<string, unknown>[] };
    expect(f.$or.map((c) => Object.keys(c)[0])).toEqual(["name", "email"]);
  });

  it("adds phone matching for number-like queries", () => {
    const f = buildSearchFilter("98765 43210") as { $or: Record<string, unknown>[] };
    expect(f.$or.map((c) => Object.keys(c)[0])).toEqual([
      "name",
      "email",
      "phoneNormalized",
      "phone",
    ]);
  });

  it("strips +91 and a leading 0 from full and partial numbers", () => {
    expect(phoneSearchDigits("+91 98765 43210")).toBe("9876543210");
    expect(phoneSearchDigits("+91 98765")).toBe("98765");
    expect(phoneSearchDigits("098765")).toBe("98765");
    expect(phoneSearchDigits("09876543210")).toBe("9876543210");
  });

  it("ignores short or mixed queries for phone matching", () => {
    expect(phoneSearchDigits("12")).toBe("");
    expect(phoneSearchDigits("Flat 302")).toBe("");
  });
});

describe("stageTimestamps", () => {
  const now = new Date("2026-12-24T10:00:00Z");
  const earlier = new Date("2026-06-01T10:00:00Z");

  it("entering Won sets wonAt; entering Lost sets lostAt", () => {
    expect(stageTimestamps({ previous: "Contacted", next: "Won", current: {}, isConverted: false, now }))
      .toEqual({ lostAt: null, wonAt: now });
    expect(stageTimestamps({ previous: "Contacted", next: "Lost", current: {}, isConverted: false, now }))
      .toEqual({ lostAt: now, wonAt: null });
  });

  it("leaving Won clears wonAt — unless the lead is converted", () => {
    expect(
      stageTimestamps({ previous: "Won", next: "Contacted", current: { wonAt: earlier }, isConverted: false, now })
        .wonAt
    ).toBeNull();
    expect(
      stageTimestamps({ previous: "Won", next: "Contacted", current: { wonAt: earlier }, isConverted: true, now })
        .wonAt
    ).toEqual(earlier);
  });

  it("an unrelated edit of an old Won lead doesn't invent a win date", () => {
    expect(
      stageTimestamps({ previous: "Won", next: "Won", current: { wonAt: null }, isConverted: false, now }).wonAt
    ).toBeNull();
  });
});

describe("lastWonEntryDate", () => {
  it("finds the latest move into Won, including bulk and the old Converted wording", () => {
    const log = [
      { type: "stage_change", text: "Stage changed from New to Converted", date: "2026-01-10" },
      { type: "stage_change", text: "Stage changed from Won to Contacted", date: "2026-02-10" },
      { type: "stage_change", text: "Stage changed from Contacted to Won (bulk update)", date: "2026-03-10" },
      { type: "note", text: "moved to Won", date: "2026-04-10" },
    ];
    expect(lastWonEntryDate(log)?.toISOString().slice(0, 10)).toBe("2026-03-10");
  });

  it("returns null when there is none", () => {
    expect(lastWonEntryDate([])).toBeNull();
    expect(lastWonEntryDate(undefined)).toBeNull();
  });
});
