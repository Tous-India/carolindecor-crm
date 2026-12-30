import type { CallOutcome } from "@/lib/constants";

/**
 * Which timeline entries a person wrote, and so may be corrected or deleted.
 *
 * Everything the CRM writes itself is history and stays as it is: stage and
 * owner changes, amounts, hot, follow-up dates, spam, WhatsApp, conversion,
 * imports and website enquiries.
 *
 * Plain code, used by the timeline and by the route behind it.
 */

/** Longest note or call note, in characters. */
export const MAX_ENTRY_LENGTH = 5000;

/**
 * How the CRM's own notes begin. A note typed since 30 December 2026 is
 * marked `manual`; this list tells the older ones apart. A typed note that
 * happens to begin the same way stays locked, which is the safe mistake.
 *
 * Writing a new kind of automatic note? Add it here. tests/activityEntries
 * checks every text the CRM writes today.
 */
const AUTOMATIC = [
  /^Stage changed from /,
  /^Owner changed from [\s\S]+ to /,
  /^(Marked|Unmarked) as hot$/,
  /^Follow-up date changed from .+ to /,
  /^(Quotation|Final deal) value changed from /,
  /^Lost reason: /,
  /^Marked as spam($| during the existing-spam review)/,
  /^Marked as not spam($| \(was flagged: )/,
  /^Marked WhatsApp message as sent$/,
  /^Removed the WhatsApp message sent mark$/,
  /^WhatsApp chat opened/,
  /^Converted to Customer$/,
  /^Converted from lead: /,
  /^Created by import from a spreadsheet/,
  /^Enquiry from the website contact form\./,
];

export function isManualEntry(entry: { type?: string | null; text?: string | null; manual?: boolean | null }): boolean {
  if (entry.type === "call") return true;
  if (entry.type !== "note" && entry.type !== "email") return false;
  return entry.manual === true || !AUTOMATIC.some((pattern) => pattern.test(entry.text ?? ""));
}

/** What a logged call says in the timeline: "Connected · 5 min — asked for a price". */
export function callText(outcome: CallOutcome, durationMinutes: number | null, notes: string): string {
  const summary = durationMinutes === null ? outcome : `${outcome} · ${durationMinutes} min`;
  return notes ? `${summary} — ${notes}` : summary;
}

/** Only the notes of a call, without the outcome and length in front. */
export function callNotes(entry: { text: string; outcome?: string | null }): string {
  const { text, outcome } = entry;
  if (!outcome || !text.startsWith(outcome)) return text;
  return text.slice(outcome.length).replace(/^\s*(·\s*\d+\s*min)?\s*(—\s*)?/, "").trim();
}

/** Length of a call as typed. Blank is null; undefined means it isn't valid. */
export function parseCallMinutes(raw: unknown): number | null | undefined {
  if (raw === undefined || raw === null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 24 * 60 ? Math.round(n) : undefined;
}

type Entry = { type?: string | null; outcome?: string | null; date?: Date | null };

/**
 * A lead's "last contacted" after one of its calls was edited or deleted.
 * undefined leaves it alone.
 *
 * Logging a connected call sets it (lib/callLog). So if this call is what set
 * it and no longer counts, it goes back to the latest call that does. A date
 * someone typed in themselves is never touched.
 */
export function lastContactAfter(
  current: Date | null | undefined,
  before: Entry,
  after: Entry | null,
  others: readonly Entry[]
): Date | null | undefined {
  if (!before.date) return undefined;
  if (after?.type === "call" && after.outcome === "Connected") {
    return !current || current < before.date ? before.date : undefined;
  }
  const setIt =
    before.outcome === "Connected" && !!current && Math.abs(current.getTime() - before.date.getTime()) < 5000;
  if (!setIt) return undefined;
  return others.reduce<Date | null>(
    (latest, e) =>
      e.type === "call" && e.outcome === "Connected" && e.date && (!latest || e.date > latest) ? e.date : latest,
    null
  );
}
