/**
 * Phone numbers, reduced to one comparable form.
 *
 * The same Indian mobile arrives as "+91 90341 88816", "090341-88816",
 * "0091 9034188816" or "9034188816" depending on who typed it. Duplicate
 * checks, search and the WhatsApp link all need the bare ten digits, so this
 * is the one place that knows how to get there.
 *
 * Plain, isomorphic code: the add/edit forms, the routes, the importer, the
 * website intake and the backfill script all import it.
 */

/**
 * Digits only, with the country code and trunk prefix removed.
 *
 * Only strips a prefix when what is left is exactly ten digits, so a number
 * that is already ten digits and happens to start with 91 is never cut down.
 * Anything that isn't a recognisable Indian number comes back as its bare
 * digits — still comparable with itself, just not with anything else.
 *
 * Returns "" when there are no digits at all ("NA", "-", "pending"). Callers
 * must treat "" as "no number" and never query on it, or every junk entry
 * would match every other junk entry.
 */
export function normalisePhone(raw: unknown): string {
  if (typeof raw !== "string" && typeof raw !== "number") return "";
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length === 10) return digits;
  // 0091 9876543210
  if (digits.length === 14 && digits.startsWith("0091")) return digits.slice(4);
  // +91 0 9876543210 — country code and trunk zero together.
  if (digits.length === 13 && digits.startsWith("910")) return digits.slice(3);
  // +91 9876543210
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  // 09876543210
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  return digits;
}

/** Indian mobile numbers are ten digits starting 6, 7, 8 or 9. */
export function isValidIndianMobile(normalised: string): boolean {
  return /^[6-9]\d{9}$/.test(normalised);
}

/** Masks all but the last four digits — for script and log output. */
export function maskPhone(raw: unknown): string {
  const n = normalisePhone(raw);
  if (!n) return "(none)";
  return n.length <= 4 ? "****" : `${"*".repeat(n.length - 4)}${n.slice(-4)}`;
}
