/**
 * Every user-facing date in the app, in one place.
 *
 * The app is used in India and the rest of the UI is day-first, but
 * `toLocaleDateString()` with no arguments follows the *browser's* locale —
 * so the same record read 10/08/2026 on one machine and 8/10/2026 on
 * another, with nothing on screen to say which. These functions are
 * explicit: day first, always, regardless of where the browser thinks it is.
 *
 * Built from the date parts rather than passing "en-GB" to toLocaleDateString,
 * because that still defers to the runtime's ICU data for separators and
 * zero-padding. Manual assembly gives exactly DD/MM/YYYY on every engine.
 *
 * WHAT DOES NOT BELONG HERE
 *  - `<input type="date">` values. Those are an HTML wire format that is
 *    always YYYY-MM-DD; the browser renders them in its own locale and that
 *    cannot be changed. Use toISOInputValue() for those.
 *  - Query parameters and filenames, which stay ISO so they sort and parse.
 */

/*
 * LOCAL parts, not UTC — deliberately, and this differs from the export
 * writer, which uses UTC.
 *
 * These run in the browser, where "the 10th" means the user's 10th; that is
 * also exactly what toLocaleDateString() did before, so nothing shifts.
 * The export writer runs on the server, where there is no user timezone to
 * speak for and UTC is the only deterministic answer. The two agree for
 * every user ahead of UTC, which is the whole of this app's audience.
 */

/** Accepts what the API actually hands us: an ISO string, a Date, or null. */
type DateInput = string | number | Date | null | undefined;

function toDate(value: DateInput): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * 10/08/2026 — the standard display format everywhere in the app.
 *
 * `fallback` is what to render when there is no date; "-" matches the dash
 * the tables already use for empty cells.
 */
export function formatDate(value: DateInput, fallback = "-"): string {
  const d = toDate(value);
  if (!d) return fallback;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/**
 * 10/08/2026, read from UTC parts — for code running on the server, where
 * there is no user timezone to speak for.
 *
 * Two callers need this. The export writers, which run in a route. And the
 * activity-log notes ("Follow-up date changed from X to Y"), whose text is
 * composed once and stored, so it must not depend on which machine wrote it.
 */
export function formatDateUTC(value: DateInput, fallback = "-"): string {
  const d = toDate(value);
  if (!d) return fallback;
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

/**
 * 10/08/2026, 14:35 — for activity and audit entries, where the time is the
 * point. 24-hour, because 2:35 without an am/pm marker is ambiguous and the
 * marker is locale-dependent again.
 */
export function formatDateTime(value: DateInput, fallback = "-"): string {
  const d = toDate(value);
  if (!d) return fallback;
  return `${formatDate(d)}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Rewrites any YYYY-MM-DD inside a sentence to DD/MM/YYYY.
 *
 * Activity-log notes compose their text once and store it, so entries written
 * before this change still read "Follow-up date changed from none to
 * 2026-08-08" and always will. The writers now format the date properly, but
 * that does nothing for the history already in the database.
 *
 * Normalising at render time fixes every existing entry without a migration
 * rewriting stored prose — and it is a no-op on new entries, which no longer
 * contain an ISO date to match.
 *
 * Deliberately narrow: it only matches a full ISO date on a word boundary, so
 * it cannot touch a phone number, an amount, or a name.
 */
export function humaniseDatesInText(text: string): string {
  return text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_m, y, m, d) => `${d}/${m}/${y}`);
}

/*
 * There is deliberately no helper here for `<input type="date">` values.
 *
 * Those must be YYYY-MM-DD, and the call sites already produce it with
 * `toISOString().slice(0, 10)` — which is the correct choice for this data:
 * the dates are date-only values stored at UTC midnight, so reading UTC parts
 * returns the intended day, while reading local parts would land on the
 * previous day for any user west of UTC. A "friendlier" local-parts helper
 * here would be a trap.
 */
