/**
 * Date-range windows shared by the Projects and Customers filters.
 *
 * This logic used to live inline in the Projects page. It moved here
 * unchanged when Customers needed the same windows — the maths on this page
 * has caused two bugs already (see the comment on `rangeFor`), and a second
 * copy is how the fixed one and the broken one end up side by side.
 */

export type RangeKey = "today" | "week" | "month" | "year" | "all" | "custom";

export const RANGE_LABELS: Record<RangeKey, string> = {
  today: "Today",
  week: "This Week",
  month: "This Month",
  year: "This Year",
  all: "All Time",
  custom: "Custom",
};

export const RANGE_KEYS = Object.keys(RANGE_LABELS) as RangeKey[];

/**
 * Project dates are stored as UTC-midnight date-only values, so range
 * bounds are built in UTC to avoid the local-vs-UTC off-by-one that would
 * otherwise drop today's records in timezones ahead of UTC.
 */
export function utcDay(d: Date) {
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

export function toISODate(d: Date) {
  return d.toISOString().slice(0, 10);
}

/**
 * Each window runs to the END of its period, not to today.
 *
 * They used to end at today, which silently hid any project dated later
 * in the current period — "This Month" on the 7th excluded one dated the
 * 18th, so the page opened on an empty list even though the record existed.
 * Projects are routinely post-dated, so the upper bound has to be the
 * period end.
 *
 * Returns ISO date strings (YYYY-MM-DD), not instants. What a bound means is
 * the reader's business: Projects compares them against a date-only field,
 * Customers widens `to` to the end of that day because `createdAt` carries a
 * time — see the customers route.
 */
export function rangeFor(
  key: RangeKey,
  /** "Today" as a UTC-midnight day. The device's own day unless given. */
  today = utcDay(new Date())
): { from?: string; to?: string } {
  const [year, month] = [today.getUTCFullYear(), today.getUTCMonth()];

  switch (key) {
    case "today":
      return { from: toISODate(today), to: toISODate(today) };
    case "week": {
      // Week starts Monday, ends Sunday.
      const dayOfWeek = (today.getUTCDay() + 6) % 7;
      const start = new Date(today);
      start.setUTCDate(start.getUTCDate() - dayOfWeek);
      const end = new Date(start);
      end.setUTCDate(end.getUTCDate() + 6);
      return { from: toISODate(start), to: toISODate(end) };
    }
    case "month": {
      const start = new Date(Date.UTC(year, month, 1));
      // Day 0 of the next month is the last day of this one.
      const end = new Date(Date.UTC(year, month + 1, 0));
      return { from: toISODate(start), to: toISODate(end) };
    }
    case "year": {
      const start = new Date(Date.UTC(year, 0, 1));
      const end = new Date(Date.UTC(year, 11, 31));
      return { from: toISODate(start), to: toISODate(end) };
    }
    default:
      // "all" and "custom" both mean "no computed bounds" — custom's bounds
      // come from the user.
      return {};
  }
}

/**
 * The query string for a range, ready to merge into a page's filter params.
 * `custom` passes the user's own bounds straight through, including when only
 * one end is filled in.
 */
export function rangeParams(
  key: RangeKey,
  customFrom?: string,
  customTo?: string,
  today?: Date
): { from?: string; to?: string } {
  if (key === "custom") {
    return { from: customFrom || undefined, to: customTo || undefined };
  }
  return rangeFor(key, today);
}

/**
 * Instants covering the Indian days `from` to `to`, both included, as a Mongo
 * range; null when neither is a usable date. Works for a full timestamp and
 * for a date-only value, which is UTC midnight: 05:30 the same day in India.
 */
export function indiaDayRange(
  from?: string | null,
  to?: string | null
): { $gte?: Date; $lt?: Date } | null {
  const start = (day?: string | null) => {
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    const at = new Date(`${day}T00:00:00+05:30`);
    return Number.isNaN(at.getTime()) ? null : at;
  };
  const [first, last] = [start(from), start(to)];
  if (!first && !last) return null;
  return {
    ...(first ? { $gte: first } : {}),
    ...(last ? { $lt: new Date(last.getTime() + 86_400_000) } : {}),
  };
}
