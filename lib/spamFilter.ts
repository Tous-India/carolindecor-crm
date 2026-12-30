import { SPAM_REASON_LABELS, type SpamReason } from "@/lib/constants";

/**
 * Query fragments for the spam flag.
 *
 * `$ne: true`, never `false`: leads saved before the flag existed have no
 * field at all, and `{ isSpam: false }` would silently drop every one of them.
 */
export const NOT_SPAM = { isSpam: { $ne: true } } as const;
export const ONLY_SPAM = { isSpam: true } as const;

export const MARKED_SPAM_TEXT = "Marked as spam";

/** The timeline entry for "Not spam", naming the flags it cleared. */
export function notSpamText(reasons: readonly string[] | null | undefined) {
  const cleared = (reasons ?? []).map((r) => SPAM_REASON_LABELS[r as SpamReason] ?? r).join(", ");
  return cleared ? `Marked as not spam (was flagged: ${cleared})` : "Marked as not spam";
}
