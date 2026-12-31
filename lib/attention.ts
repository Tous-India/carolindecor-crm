import { NAME_NOT_RECORDED, STAGES } from "@/lib/constants";

/**
 * Leads still being worked: not Won, not Lost. On Hold counts. Callers add
 * the scope, spam and converted exclusions, as every lead list does.
 */
export const OPEN_STAGE_FILTER = { stage: { $nin: ["Won", "Lost"] satisfies (typeof STAGES)[number][] } };

/**
 * Open, and neither contacted nor updated for more than `days` days
 * (Settings → Business; 7 unless changed).
 *
 * Any saved change moves `updatedAt`. Opening a WhatsApp chat doesn't (see
 * lib/whatsappLog): the CRM can't know whether a message was sent.
 */
export function stuckFilter(days: number, now = new Date()) {
  const before = new Date(now.getTime() - days * 86_400_000);
  return {
    ...OPEN_STAGE_FILTER,
    updatedAt: { $lt: before },
    // Matches a missing or empty date too, unlike a plain $lt.
    lastContactedAt: { $not: { $gte: before } },
  };
}

/**
 * Whole days since the lead was last contacted or changed, whichever is
 * later: the same two dates and the same clock as stuckFilter, so a stuck
 * lead always shows at least the number of days that makes it stuck.
 */
export function daysSinceUpdate(
  lead: { updatedAt?: Date | string | null; lastContactedAt?: Date | string | null },
  now = new Date()
): number | null {
  const last = lastTouched(lead);
  return last === null ? null : Math.max(0, Math.floor((now.getTime() - last) / 86_400_000));
}

/** When that was, in milliseconds. */
export function lastTouched(lead: { updatedAt?: Date | string | null; lastContactedAt?: Date | string | null }) {
  const times = [lead.updatedAt, lead.lastContactedAt]
    .map((d) => (d ? new Date(d).getTime() : NaN))
    .filter((t) => !Number.isNaN(t));
  return times.length ? Math.max(...times) : null;
}

/** Missing its source, name or mobile. */
export const NEEDS_DETAILS_FILTER = {
  $or: [{ source: { $in: [null, ""] } }, { name: { $in: [null, "", NAME_NOT_RECORDED] } }, { phone: { $in: [null, ""] } }],
};

/** Open leads with nothing planned. */
export const NO_FOLLOW_UP_FILTER = { ...OPEN_STAGE_FILTER, nextFollowUpDate: null };
