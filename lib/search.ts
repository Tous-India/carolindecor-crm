import { normalisePhone } from "@/lib/phone";

/**
 * Server-side search by name, mobile and email, as a Mongo filter fragment.
 *
 * Pure and isomorphic so it can be unit-tested. The routes AND it with their
 * scope and filters, never replace them — search narrows what a user can
 * already see, it doesn't widen it.
 */

/** Longest query honoured. Anything past this is not a name or a number. */
export const MAX_SEARCH_LENGTH = 100;

export function escapeRegex(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Trimmed and capped, or "" for nothing worth searching. */
export function cleanSearch(q: string | null | undefined): string {
  return (q ?? "").trim().slice(0, MAX_SEARCH_LENGTH);
}

/**
 * The digits to look for in a phone number, or "" when the query isn't one.
 *
 * Only queries made of digits and phone punctuation count, so "Flat 302"
 * doesn't go hunting for 302 in every number. A partial "+91 98765" or
 * "098765" has its prefix removed the same way a full number does, so it
 * still matches a stored 9876543210. Fewer than three digits is too short to
 * mean anything and would match nearly every record.
 */
export function phoneSearchDigits(q: string): string {
  if (!/^[\d\s+()-]+$/.test(q)) return "";
  const digits = q.replace(/\D/g, "");
  if (digits.length < 3) return "";
  if (digits.length >= 10) return normalisePhone(digits);
  // Partial input: drop what a full number's prefix would have been.
  if (q.trim().startsWith("+91")) return digits.slice(2).replace(/^0+/, "");
  return digits.replace(/^0+/, "");
}

/**
 * `{ $or: [...] }` matching name or email (case-insensitive, substring) or
 * phone. Phone is matched on the normalised field and, for records the
 * backfill hasn't reached yet, on the stored number with any spaces or dashes
 * between the digits.
 *
 * Returns null for an empty query, so the caller adds nothing.
 */
export function buildSearchFilter(q: string | null | undefined): Record<string, unknown> | null {
  const query = cleanSearch(q);
  if (!query) return null;

  const text = { $regex: escapeRegex(query), $options: "i" };
  const or: Record<string, unknown>[] = [{ name: text }, { email: text }];

  const digits = phoneSearchDigits(query);
  if (digits) {
    or.push({ phoneNormalized: { $regex: digits } });
    or.push({ phone: { $regex: digits.split("").join("[\\s-]*") } });
  }

  return { $or: or };
}
