import { NAME_NOT_RECORDED, STAGES } from "@/lib/constants";

/** A lead nobody has touched for longer than this is stuck. */
export const STUCK_AFTER_DAYS = 7;

const stuckBefore = (now: Date) => new Date(now.getTime() - STUCK_AFTER_DAYS * 86_400_000);

/**
 * Leads still being worked: not Won, not Lost. On Hold counts. Callers add
 * the scope, spam and converted exclusions, as every lead list does.
 */
export const OPEN_STAGE_FILTER = { stage: { $nin: ["Won", "Lost"] satisfies (typeof STAGES)[number][] } };

/**
 * Open, and neither contacted nor updated for more than seven days.
 *
 * Any saved change moves `updatedAt`. Opening a WhatsApp chat doesn't (see
 * lib/whatsappLog): the CRM can't know whether a message was sent.
 */
export function stuckFilter(now = new Date()) {
  const before = stuckBefore(now);
  return {
    ...OPEN_STAGE_FILTER,
    updatedAt: { $lt: before },
    // Matches a missing or empty date too, unlike a plain $lt.
    lastContactedAt: { $not: { $gte: before } },
  };
}

/** Missing its source, name or mobile. */
export const NEEDS_DETAILS_FILTER = {
  $or: [{ source: { $in: [null, ""] } }, { name: { $in: [null, "", NAME_NOT_RECORDED] } }, { phone: { $in: [null, ""] } }],
};

/** Open leads with nothing planned. */
export const NO_FOLLOW_UP_FILTER = { ...OPEN_STAGE_FILTER, nextFollowUpDate: null };
