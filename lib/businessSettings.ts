import { DEFAULT_STAGE_PERCENTS, PAYMENT_STAGES, STAGE_FORECAST_PERCENT, type PaymentStage } from "@/lib/constants";
import type { FieldResult } from "@/lib/recordFields";

/**
 * Settings → Business. Anything never saved, or unreadable, has the value it
 * had before the page existed. No database access: used by both sides.
 */
export type ForecastStage = keyof typeof STAGE_FORECAST_PERCENT;
export const FORECAST_STAGES = Object.keys(STAGE_FORECAST_PERCENT) as ForecastStage[];

export type Company = { name: string; phone: string; address: string; thanks: string };

export type BusinessSettings = {
  /** For NEW projects. One saved without a schedule stays on 30/40/25/5: see stagePlanOf. */
  stagePercents: Record<PaymentStage, number>;
  forecastPercents: Record<ForecastStage, number>;
  stuckDays: number;
  /** As the client sees it on the payment statement. */
  company: Company;
};

export const DEFAULT_BUSINESS: BusinessSettings = {
  stagePercents: { ...DEFAULT_STAGE_PERCENTS },
  forecastPercents: { ...STAGE_FORECAST_PERCENT },
  stuckDays: 7,
  company: {
    name: "Carol InDecor",
    phone: "",
    address: "",
    thanks: "Thank you for choosing Carol InDecor.",
  },
};

export const COMPANY_FIELDS = [
  ["name", "Company name", 60],
  ["phone", "Phone", 60],
  ["address", "Address", 200],
  ["thanks", "Thank-you line", 160],
] as const;

function percentOf(raw: unknown, label: string): FieldResult<number> {
  const text = String(raw ?? "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text) || Number(text) > 100) {
    return { ok: false, error: `${label}: enter a percentage from 0 to 100, with at most two decimals.` };
  }
  return { ok: true, value: Number(text) };
}

/** Reads the whole form: every setting is sent and checked together. */
export function parseBusinessSettings(raw: unknown): FieldResult<BusinessSettings> {
  const body = (raw ?? {}) as Record<string, Record<string, unknown> | undefined> & { stuckDays?: unknown };

  const stagePercents = {} as BusinessSettings["stagePercents"];
  for (const stage of PAYMENT_STAGES) {
    const p = percentOf(body.stagePercents?.[stage], stage);
    if (!p.ok) return p;
    stagePercents[stage] = p.value;
  }
  const total = Object.values(stagePercents).reduce((sum, p) => sum + Math.round(p * 100), 0) / 100;
  if (total !== 100) {
    return { ok: false, error: `The payment percentages must add up to 100. They add up to ${total}.` };
  }

  const forecastPercents = {} as BusinessSettings["forecastPercents"];
  for (const stage of FORECAST_STAGES) {
    const p = percentOf(body.forecastPercents?.[stage], `Forecast for ${stage}`);
    if (!p.ok) return p;
    forecastPercents[stage] = p.value;
  }

  const days = String(body.stuckDays ?? "").trim();
  if (!/^\d+$/.test(days) || Number(days) < 1 || Number(days) > 365) {
    return { ok: false, error: "Days for Stuck must be a whole number from 1 to 365." };
  }

  const company = {} as Company;
  for (const [key, label, max] of COMPANY_FIELDS) {
    const value = body.company?.[key] ?? "";
    if (typeof value !== "string") return { ok: false, error: `${label} must be text.` };
    const text = value.trim().replace(/\s+/g, " ");
    if (text.length > max) return { ok: false, error: `${label} is too long (${max} characters at most).` };
    company[key] = text;
  }
  if (!company.name) return { ok: false, error: "Enter the company name." };

  return { ok: true, value: { stagePercents, forecastPercents, stuckDays: Number(days), company } };
}

/** The saved settings, or today's when they are missing or don't make sense. */
export function readSavedBusiness(raw: unknown): BusinessSettings {
  const parsed = raw ? parseBusinessSettings(raw) : null;
  return parsed?.ok ? parsed.value : DEFAULT_BUSINESS;
}

/** One line per change, for the audit log. */
export function businessChanges(before: BusinessSettings, after: BusinessSettings): string[] {
  const out: string[] = [];
  const compare = (label: string, a: string | number, b: string | number, unit = "") => {
    if (a !== b) out.push(`${label} changed from ${a === "" ? "blank" : `${a}${unit}`} to ${b === "" ? "blank" : `${b}${unit}`}`);
  };
  for (const s of PAYMENT_STAGES) compare(`Payment default for ${s}`, before.stagePercents[s], after.stagePercents[s], "%");
  for (const s of FORECAST_STAGES) compare(`Forecast for ${s}`, before.forecastPercents[s], after.forecastPercents[s], "%");
  compare("Days for Stuck", before.stuckDays, after.stuckDays);
  for (const [key, label] of COMPANY_FIELDS) compare(label, before.company[key], after.company[key]);
  return out;
}
