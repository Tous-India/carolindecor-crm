import { CITY_OTHER, SECTOR_OTHER } from "@/lib/constants";
import { parseListChoice, type Lists } from "@/lib/lists";

/**
 * Reading the site, referral and value fields a lead and a customer share.
 *
 * Every way in — add, edit, import — goes through here, because the forms
 * send "" for anything left blank and both obvious ways of handling that are
 * wrong: a list's enum rejects "", and Number("") is 0, which would record
 * "not quoted yet" as a quotation of nothing.
 *
 * Plain, isomorphic code with no database access.
 */

export type FieldResult<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * One value from a list fixed in the code. Blank means "no value"; anything
 * else is an error. For the lists Admin edits, see parseListChoice.
 */
export function parseChoice<T extends string>(
  raw: unknown,
  options: readonly T[],
  label: string
): FieldResult<T | undefined> {
  const text = typeof raw === "string" ? raw.trim() : raw;
  if (text === undefined || text === null || text === "") return { ok: true, value: undefined };
  if (typeof text === "string" && (options as readonly string[]).includes(text)) {
    return { ok: true, value: text as T };
  }
  return {
    ok: false,
    error: `${label} "${String(text).slice(0, 60)}" is not valid. Choose one of: ${options.join(", ")}.`,
  };
}

/**
 * A lead's source, which every form must give. The one exception is a lead
 * that arrived without one: it can still be edited before anyone knows.
 */
export function parseLeadSource(
  raw: unknown,
  lists: Lists,
  { stored, isEdit = false, allowHidden }: { stored?: string | null; isEdit?: boolean; allowHidden?: boolean } = {}
): FieldResult<string | undefined> {
  const source = parseListChoice(raw, lists, "source", "Source", { stored, allowHidden });
  if (source.ok && !source.value && (!isEdit || stored)) return { ok: false, error: "Choose a source." };
  return source;
}

/** Something was typed as a mobile. Every form and import must give one. */
export const hasPhone = (raw: unknown) =>
  (typeof raw === "string" || typeof raw === "number") && String(raw).trim() !== "";

/** Above this it is a typing mistake, not a kitchen. ₹100 crore. */
const MAX_MONEY = 1_000_000_000;

/**
 * An amount in rupees, or null when left blank.
 *
 * Accepts "₹3,90,000" as typed. Never rounds: an amount with more than two
 * decimals is refused, because quietly changing a figure is worse than
 * asking for it again.
 */
export function parseMoney(
  raw: unknown,
  label: string,
  opts: { allowZero?: boolean } = {}
): FieldResult<number | null> {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== "string" && typeof raw !== "number") {
    return { ok: false, error: `${label} must be a number.` };
  }
  const text = String(raw).replace(/[₹,\s]/g, "");
  if (text === "") return { ok: true, value: null };
  if (!/^-?\d+(\.\d+)?$/.test(text)) {
    return { ok: false, error: `${label} "${String(raw).slice(0, 40)}" is not a number.` };
  }
  const value = Number(text);
  if (value < 0) return { ok: false, error: `${label} can't be negative.` };
  if (value === 0 && !opts.allowZero) {
    return { ok: false, error: `${label} must be more than 0. Leave it blank if it isn't known.` };
  }
  if (value > MAX_MONEY) return { ok: false, error: `${label} is too large.` };
  if (/\.\d{3,}$/.test(text)) {
    return { ok: false, error: `${label} can have at most two decimals.` };
  }
  return { ok: true, value };
}

/** A calendar day (YYYY-MM-DD), stored at UTC midnight like every other date-only field. */
export function parseDay(raw: unknown, label: string): FieldResult<Date | null> {
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: null };
  const day = typeof raw === "string" ? raw.slice(0, 10) : "";
  const date = new Date(`${day}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    Number.isNaN(date.getTime()) ||
    // 2026-02-31 parses as 3 March; the round trip catches it.
    date.toISOString().slice(0, 10) !== day ||
    date.getUTCFullYear() < 2000 ||
    date.getUTCFullYear() > 2100
  ) {
    return { ok: false, error: `${label} is not a valid date.` };
  }
  return { ok: true, value: date };
}

const TEXT_FIELDS = [
  ["address", 500, "Address"],
  ["architect", 120, "Architect"],
  ["referredBy", 120, "Referred by"],
] as const;

export type SiteFieldValues = Partial<{
  address: string | undefined;
  sector: string | undefined;
  sectorOther: string | undefined;
  city: string | undefined;
  cityOther: string | undefined;
  architect: string | undefined;
  referredBy: string | undefined;
  quotationValue: number | null;
  finalDealValue: number | null;
}>;

function parseText(raw: unknown, label: string, max: number): FieldResult<string | undefined> {
  if (raw === undefined || raw === null) return { ok: true, value: undefined };
  if (typeof raw !== "string") return { ok: false, error: `${label} must be text.` };
  const value = raw.trim();
  if (value.length > max) return { ok: false, error: `${label} is too long (${max} characters at most).` };
  return { ok: true, value: value || undefined };
}

/**
 * Reads whichever of the shared fields are present in a request body.
 *
 * Only keys the body actually has come back, so a one-field PATCH never
 * clears the others. A blank comes back as undefined/null: assigning it
 * clears the field.
 *
 * `current` is the stored record on an edit. It is what lets the "Other"
 * text arrive in a request that doesn't repeat the list value beside it, and
 * what lets a record keep an option that has since been hidden.
 */
export function parseSiteFields(
  body: Record<string, unknown>,
  lists: Lists,
  current: { sector?: string | null; city?: string | null } = {},
  opts: { allowHidden?: boolean } = {}
): FieldResult<SiteFieldValues> {
  const out: SiteFieldValues = {};

  for (const [key, max, label] of TEXT_FIELDS) {
    if (!(key in body)) continue;
    const parsed = parseText(body[key], label, max);
    if (!parsed.ok) return parsed;
    out[key] = parsed.value;
  }

  if ("sector" in body || "sectorOther" in body) {
    const raw = "sector" in body ? body.sector : current.sector;
    const choice = parseListChoice(raw, lists, "sector", "Sector / society", { ...opts, stored: current.sector });
    if (!choice.ok) return choice;
    const other = parseText(body.sectorOther, "Sector / society name", 120);
    if (!other.ok) return other;
    if ("sector" in body) out.sector = choice.value;
    // The free text means something only beside "Others"; left behind after a
    // change to a listed value it would contradict it.
    if (choice.value !== SECTOR_OTHER) out.sectorOther = undefined;
    else if ("sectorOther" in body) out.sectorOther = other.value;
  }

  if ("city" in body || "cityOther" in body) {
    const raw = "city" in body ? body.city : current.city;
    const choice = parseListChoice(raw, lists, "city", "City", { ...opts, stored: current.city });
    if (!choice.ok) return choice;
    const other = parseText(body.cityOther, "City name", 120);
    if (!other.ok) return other;
    if ("city" in body) out.city = choice.value;
    if (choice.value !== CITY_OTHER) out.cityOther = undefined;
    else if ("cityOther" in body) out.cityOther = other.value;
  }

  for (const [key, label] of [
    ["quotationValue", "Quotation value"],
    ["finalDealValue", "Final deal value"],
  ] as const) {
    if (!(key in body)) continue;
    const parsed = parseMoney(body[key], label);
    if (!parsed.ok) return parsed;
    out[key] = parsed.value;
  }

  return { ok: true, value: out };
}

/** "Sector 14", or the typed name when the list said Others. */
export function sectorLabel(r: { sector?: string | null; sectorOther?: string | null }) {
  return (r.sector === SECTOR_OTHER && r.sectorOther) || r.sector || "";
}

export function cityLabel(r: { city?: string | null; cityOther?: string | null }) {
  return (r.city === CITY_OTHER && r.cityOther) || r.city || "";
}

/** When the enquiry came in. Older leads never recorded it: the day they were added stands in. */
export function enquiryDateOf<T extends Date | string>(lead: {
  enquiryDate?: T | null;
  createdAt: T;
}): T {
  return lead.enquiryDate ?? lead.createdAt;
}

/** Timeline text for the two amounts, so a changed figure always leaves a trail. */
export function moneyChangeNotes(
  before: { quotationValue?: number | null; finalDealValue?: number | null },
  after: { quotationValue?: number | null; finalDealValue?: number | null }
): string[] {
  const show = (v?: number | null) => (v == null ? "none" : `₹${v.toLocaleString("en-IN")}`);
  const notes: string[] = [];
  for (const [key, label] of [
    ["quotationValue", "Quotation value"],
    ["finalDealValue", "Final deal value"],
  ] as const) {
    if ((before[key] ?? null) !== (after[key] ?? null)) {
      notes.push(`${label} changed from ${show(before[key])} to ${show(after[key])}`);
    }
  }
  return notes;
}

/** A day that has already happened. One day of slack, because the server runs on UTC. */
export function parsePastDay(raw: unknown, label: string): FieldResult<Date | null> {
  const parsed = parseDay(raw, label);
  if (parsed.ok && parsed.value && parsed.value.getTime() > Date.now() + 86_400_000) {
    return { ok: false, error: `${label} can't be in the future.` };
  }
  return parsed;
}
