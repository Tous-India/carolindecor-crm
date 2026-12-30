import { normalisePhone } from "@/lib/phone";

type PhoneRecord = { _id: unknown; phone?: string | null; phoneNormalized?: string | null };

/**
 * The records whose mobile appears on at least one other record in the list.
 * "+91 98765 43210" and "9876543210" are the same mobile. A record without
 * one never counts: two blanks are not a match.
 */
export function sharingMobile<T extends PhoneRecord>(records: T[]): T[] {
  const key = (r: T) => normalisePhone(r.phoneNormalized || r.phone);
  const seen = new Map<string, number>();
  for (const r of records) {
    const k = key(r);
    if (k) seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  return records.filter((r) => (seen.get(key(r)) ?? 0) > 1);
}
