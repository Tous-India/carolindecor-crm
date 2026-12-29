/**
 * Date-boundary helpers for follow-up due logic.
 *
 * nextFollowUpDate is a date-only value: an <input type="date"> string like
 * "2026-08-03" is parsed as UTC midnight when cast to a Date, both on save
 * (Mongoose) and on read. "Today" must be normalized the same way — UTC
 * midnight of the current *local* calendar date — otherwise, in any timezone
 * ahead of UTC, local midnight is earlier than that UTC instant and today's
 * follow-ups get excluded by the <= comparison.
 *
 * Shared by the Follow-ups page and the dashboard API so the two can't drift
 * (this is plain, isomorphic code — safe on both client and server).
 */
export function startOfToday() {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

/** Whole days between two instants (a - b). */
export function daysBetween(a: Date, b: Date) {
  return Math.round((a.getTime() - b.getTime()) / 86_400_000);
}

/** A follow-up is "due" when its date is today or earlier. */
export function isDue(nextFollowUpDate?: string | Date | null) {
  if (!nextFollowUpDate) return false;
  return new Date(nextFollowUpDate) <= startOfToday();
}

/** Strictly before today — i.e. missed, not merely due today. */
export function isOverdue(nextFollowUpDate?: string | Date | null) {
  if (!nextFollowUpDate) return false;
  return new Date(nextFollowUpDate) < startOfToday();
}

/** Same-day arithmetic on the UTC-midnight instants above. */
export function addDays(base: Date, days: number) {
  return new Date(base.getTime() + days * 86_400_000);
}

/**
 * Display order for the tab strip, and the order the counts are returned in.
 *
 * Reads forward in time — Today, Tomorrow, Next 7 days — then the two
 * cross-cutting filters. "hot" is not a date range at all: it's the hot-flag
 * filter sharing the same tab row, and followUpRange() returns an unbounded
 * range for it (any lead with a follow-up date qualifies; the flag does the
 * filtering). "overdue" sits last because it looks backwards while the rest
 * look forwards.
 *
 * The default selection is "today", not the first entry — see the page and
 * the route, which must agree on it.
 */
export const FOLLOW_UP_WINDOWS = [
  "today",
  "tomorrow",
  "next7",
  "hot",
  "overdue",
  // Not date ranges either: open leads with no date, and open leads nobody
  // has touched. Their rules live in lib/attention.
  "nodate",
  "stuck",
] as const;
export type FollowUpWindow = (typeof FOLLOW_UP_WINDOWS)[number];

export const FOLLOW_UP_WINDOW_LABELS: Record<FollowUpWindow, string> = {
  overdue: "Overdue",
  today: "Today",
  tomorrow: "Tomorrow",
  next7: "Next 7 days",
  hot: "Hot",
  nodate: "No date",
  stuck: "Stuck",
};

/**
 * Half-open [gte, lt) bounds for a follow-up window, built from the same
 * startOfToday() boundary the rest of the app uses — the UTC-vs-local
 * mismatch this file exists to prevent has already caused two bugs here.
 *
 * "overdue" is the default. There used to be a "due now" window (overdue
 * plus today) which was the default; it was removed, so nothing here
 * combines two date windows any more.
 */
export function followUpRange(window: Exclude<FollowUpWindow, "nodate" | "stuck">): { gte?: Date; lt?: Date } {
  const today = startOfToday();
  switch (window) {
    case "today":
      return { gte: today, lt: addDays(today, 1) };
    case "tomorrow":
      return { gte: addDays(today, 1), lt: addDays(today, 2) };
    case "next7":
      // Today through six days out — a rolling week including today.
      return { gte: today, lt: addDays(today, 7) };
    case "hot":
      // Unbounded: any pending follow-up on a hot lead, regardless of when.
      return {};
    case "overdue":
    default:
      return { lt: today };
  }
}
