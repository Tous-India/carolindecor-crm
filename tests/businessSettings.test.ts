import { describe, expect, it } from "vitest";
import { businessChanges, DEFAULT_BUSINESS, parseBusinessSettings, readSavedBusiness } from "@/lib/businessSettings";
import { stagePlanOf, summarisePayments } from "@/lib/payments";
import { buildStatement, statementFilename, statementMessage } from "@/lib/statement";
import { renderStatement } from "@/lib/statementPdf";

const withStages = (Booking: unknown, Production: unknown, Before: unknown, Handover: unknown) => ({
  ...DEFAULT_BUSINESS,
  stagePercents: { Booking, Production, "Before Installation": Before, Handover },
});

describe("business settings", () => {
  it("start as they were before the page existed", () => {
    expect(DEFAULT_BUSINESS.stagePercents).toEqual({ Booking: 30, Production: 40, "Before Installation": 25, Handover: 5 });
    expect(DEFAULT_BUSINESS.stuckDays).toBe(7);
    expect(readSavedBusiness(undefined)).toEqual(DEFAULT_BUSINESS);
    expect(readSavedBusiness({ stuckDays: 3 })).toEqual(DEFAULT_BUSINESS);
    expect(parseBusinessSettings(DEFAULT_BUSINESS)).toEqual({ ok: true, value: DEFAULT_BUSINESS });
  });
  it("need percentages that total exactly 100", () => {
    expect(parseBusinessSettings(withStages("33.33", "33.33", "33.34", 0)).ok).toBe(true);
    for (const bad of [[30, 40, 25, 4], [30, 40, 25, 5.01], [110, -10, 0, 0], ["", 40, 30, 30], [33.333, 33.333, 33.334, 0]])
      expect(parseBusinessSettings(withStages(...(bad as [number, number, number, number]))).ok).toBe(false);
  });
  it("refuse a bad forecast, day count or company", () => {
    const bad = [
      { forecastPercents: { ...DEFAULT_BUSINESS.forecastPercents, New: 101 } },
      { forecastPercents: {} },
      { stuckDays: 0 }, { stuckDays: 1.5 }, { stuckDays: "" }, { stuckDays: 400 },
      { company: { ...DEFAULT_BUSINESS.company, name: " " } },
      { company: { ...DEFAULT_BUSINESS.company, address: "x".repeat(201) } },
      { company: { ...DEFAULT_BUSINESS.company, phone: { a: 1 } } },
    ];
    for (const patch of bad) expect(parseBusinessSettings({ ...DEFAULT_BUSINESS, ...patch }).ok).toBe(false);
    for (const raw of [null, "x", 5, {}]) expect(parseBusinessSettings(raw).ok).toBe(false);
  });
  it("say what changed", () => {
    const after = { ...DEFAULT_BUSINESS, stuckDays: 10, company: { ...DEFAULT_BUSINESS.company, phone: "0130 1" } };
    expect(businessChanges(DEFAULT_BUSINESS, after)).toEqual(["Days for Stuck changed from 7 to 10", "Phone changed from blank to 0130 1"]);
    expect(businessChanges(DEFAULT_BUSINESS, DEFAULT_BUSINESS)).toEqual([]);
  });
  it("a project saved without a schedule stays on 30/40/25/5", () => {
    expect(stagePlanOf(null).map((r) => r.percent)).toEqual([30, 40, 25, 5]);
  });
});

describe("the company on the statement", () => {
  const today = new Date("2026-12-26T00:00:00Z");
  const company = { name: "New Kitchens Ltd", phone: "0130 123", address: "Plot 5, ".repeat(20), thanks: "" };
  const summary = summarisePayments({ amount: 100 }, [], today);
  it("is the one in the settings, and a blank line is left out", async () => {
    const text = statementMessage({ type: "Door" }, { name: "Asha" }, summary, company);
    expect(text).toContain("your New Kitchens Ltd payment summary");
    expect(text).not.toMatch(/Carol|Thank you/);
    expect(statementFilename("Asha", today, company)).toBe("New-Kitchens-Ltd-statement-Asha-2026-12-26.pdf");
    const pdf = await renderStatement(buildStatement({ type: "Door" }, { name: "Asha", phone: "1" }, summary, today, company));
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  }, 20000);
});
