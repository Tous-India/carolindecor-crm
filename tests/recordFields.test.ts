import { describe, expect, it } from "vitest";
import { DEFAULT_LISTS } from "@/lib/lists";
import {
  cityLabel,
  enquiryDateOf,
  moneyChangeNotes,
  parseDay,
  parseMoney,
  parsePastDay,
  parseSiteFields,
  sectorLabel,
} from "@/lib/recordFields";

const value = <T,>(r: { ok: true; value: T } | { ok: false; error: string }) => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

describe("parseMoney", () => {
  it("treats blank as not stated, never as zero", () => {
    for (const blank of ["", "  ", null, undefined]) expect(value(parseMoney(blank, "X"))).toBeNull();
  });
  it("reads Indian grouping and the rupee sign", () => {
    expect(value(parseMoney("₹3,90,000", "X"))).toBe(390000);
    expect(value(parseMoney(" 12,79,458 ", "X"))).toBe(1279458);
    expect(value(parseMoney("1500.50", "X"))).toBe(1500.5);
  });
  it("refuses zero, negatives, text, exponents and extra decimals rather than changing them", () => {
    for (const bad of ["0", 0, "-5", "3.9 lakh", "1e6", "12.345", NaN, Infinity, {}, true, "99999999999"]) {
      expect(parseMoney(bad, "X").ok, String(bad)).toBe(false);
    }
  });
});

describe("dates", () => {
  it("accepts a real day and refuses an impossible one", () => {
    expect(value(parseDay("2026-02-28", "D"))?.toISOString()).toBe("2026-02-28T00:00:00.000Z");
    for (const bad of ["2026-02-31", "0202-08-09", "28/02/2026", "soon", 5]) {
      expect(parseDay(bad, "D").ok, String(bad)).toBe(false);
    }
  });
  it("refuses a future day where only the past makes sense", () => {
    const next = new Date(Date.now() + 5 * 86_400_000).toISOString();
    expect(parsePastDay(next, "D").ok).toBe(false);
    expect(parsePastDay(new Date().toISOString(), "D").ok).toBe(true);
  });
  it("falls back to createdAt for leads that never recorded an enquiry date", () => {
    expect(enquiryDateOf({ createdAt: "a" })).toBe("a");
    expect(enquiryDateOf({ createdAt: "a", enquiryDate: null })).toBe("a");
    expect(enquiryDateOf({ createdAt: "a", enquiryDate: "b" })).toBe("b");
  });
});

describe("parseSiteFields", () => {
  it("returns only the keys that were sent", () => {
    expect(value(parseSiteFields({ name: "x" }, DEFAULT_LISTS))).toEqual({});
    expect(value(parseSiteFields({ architect: " Asha " }, DEFAULT_LISTS))).toEqual({ architect: "Asha" });
  });
  it("turns blanks into cleared fields, not errors", () => {
    expect(value(parseSiteFields({ sector: "", city: "", address: "", quotationValue: "" }, DEFAULT_LISTS))).toEqual({
      sector: undefined, sectorOther: undefined, city: undefined, cityOther: undefined, address: undefined, quotationValue: null,
    });
  });
  it("keeps the free text only beside Other", () => {
    expect(value(parseSiteFields({ city: "Other", cityOther: "Jind" }, DEFAULT_LISTS))).toEqual({ city: "Other", cityOther: "Jind" });
    expect(value(parseSiteFields({ city: "Delhi", cityOther: "Jind" }, DEFAULT_LISTS))).toEqual({ city: "Delhi", cityOther: undefined });
    expect(value(parseSiteFields({ sectorOther: "Kakroi Road" }, DEFAULT_LISTS, { sector: "Others" }))).toEqual({ sectorOther: "Kakroi Road" });
  });
  it("refuses values outside the lists", () => {
    expect(parseSiteFields({ city: "Mumbai" }, DEFAULT_LISTS).ok).toBe(false);
    expect(parseSiteFields({ sector: "Sector 99" }, DEFAULT_LISTS).ok).toBe(false);
  });
  it("labels show the typed name for Other", () => {
    expect(cityLabel({ city: "Other", cityOther: "Jind" })).toBe("Jind");
    expect(cityLabel({ city: "Other" })).toBe("Other");
    expect(sectorLabel({ sector: "Sector 14", sectorOther: "stale" })).toBe("Sector 14");
    expect(sectorLabel({})).toBe("");
  });
});

describe("moneyChangeNotes", () => {
  it("logs real changes only; null and missing are the same", () => {
    expect(moneyChangeNotes({}, { quotationValue: null, finalDealValue: null })).toEqual([]);
    expect(moneyChangeNotes({ quotationValue: 390000 }, { quotationValue: 400000 })).toEqual([
      "Quotation value changed from ₹3,90,000 to ₹4,00,000",
    ]);
  });
});
