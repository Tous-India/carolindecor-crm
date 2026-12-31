import { NAME_NOT_RECORDED, STAGES } from "@/lib/constants";
import { addDays, isOverdue, startOfToday } from "@/lib/followupDates";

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

type LabelledLead = {
  stage?: string | null;
  isSpam?: boolean | null;
  convertedCustomerId?: string | null;
  nextFollowUpDate?: Date | string | null;
  updatedAt?: Date | string | null;
  lastContactedAt?: Date | string | null;
};
const isClosed = (stage?: string | null) => stage === "Won" || stage === "Lost";
/** The Follow-ups page lists neither spam nor leads that became customers. */
const isListed = (lead: LabelledLead) => !lead.isSpam && !lead.convertedCustomerId;

/** Whether the Stuck tab lists this lead: stuckFilter, for one lead already loaded. */
export function isStuck(lead: LabelledLead, days: number, now = new Date()): boolean {
  const last = lastTouched(lead);
  return isListed(lead) && !isClosed(lead.stage) && last !== null && last < now.getTime() - days * 86_400_000;
}

export type FollowUpStatus = "Overdue" | "Today" | "Upcoming" | "No date";

/**
 * Where a lead's follow-up stands, by the rules of the Follow-ups page, or
 * null for a lead that page doesn't list: Lost, spam, or already a customer.
 * Only an open lead is missing a date.
 */
export function followUpStatus(lead: LabelledLead): FollowUpStatus | null {
  if (!isListed(lead) || lead.stage === "Lost") return null;
  if (!lead.nextFollowUpDate) return isClosed(lead.stage) ? null : "No date";
  if (isOverdue(lead.nextFollowUpDate)) return "Overdue";
  return new Date(lead.nextFollowUpDate) < addDays(startOfToday(), 1) ? "Today" : "Upcoming";
}

/** Missing its source, name or mobile. */
export const NEEDS_DETAILS_FILTER = {
  $or: [{ source: { $in: [null, ""] } }, { name: { $in: [null, "", NAME_NOT_RECORDED] } }, { phone: { $in: [null, ""] } }],
};

/**
 * Nobody owes a Lost lead a call, so its date counts nowhere. The date stays
 * on the lead and counts again if the lead is reopened. Won leads still count.
 */
export const NOT_LOST_FILTER = { stage: { $ne: "Lost" as const } };

/** Open leads with nothing planned. */
export const NO_FOLLOW_UP_FILTER = { ...OPEN_STAGE_FILTER, nextFollowUpDate: null };
