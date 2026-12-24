import type { Stage } from "@/lib/constants";

/**
 * What changing a lead's stage does besides changing the stage.
 *
 * Every path that sets a stage — the edit form, the inline dropdown, the bulk
 * bar, conversion — goes through here, so the timeline entry and the two
 * timestamps can't be written one way in one place and another way elsewhere.
 *
 *  - lostAt: set on entering Lost, cleared on leaving it.
 *  - wonAt:  set on entering Won, cleared on leaving it — EXCEPT for a
 *    converted lead. A converted lead counts as Won whatever its stage says
 *    (see lib/leadMetrics), so its win date must survive a later stage edit.
 *
 * Pure: it returns the fields to write and the activity text, and the caller
 * applies them to a document or an update.
 */

export type StageTimestamps = { lostAt: Date | null; wonAt: Date | null };

export function stageTimestamps(input: {
  previous: Stage | string | null | undefined;
  next: Stage | string;
  current: { lostAt?: Date | null; wonAt?: Date | null };
  isConverted: boolean;
  now?: Date;
}): StageTimestamps {
  const now = input.now ?? new Date();
  const { previous, next, current, isConverted } = input;
  const changed = previous !== next;

  let lostAt = current.lostAt ?? null;
  if (next === "Lost") {
    // Entering Lost starts the clock; a Lost lead missing the date (saved
    // before it was tracked) gets one now rather than never.
    lostAt = changed ? now : (lostAt ?? now);
  } else {
    lostAt = null;
  }

  let wonAt = current.wonAt ?? null;
  if (next === "Won") {
    // Unlike lostAt, a missing win date is NOT invented on an unrelated
    // edit: a lead won months ago would get today's date and land in the
    // wrong month. scripts/backfill-won-at.ts derives the real one.
    wonAt = changed ? now : wonAt;
  } else if (!isConverted) {
    wonAt = null;
  }

  return { lostAt, wonAt };
}

export function stageChangeText(previous: string | null | undefined, next: string) {
  return `Stage changed from ${previous || "New"} to ${next}`;
}

/**
 * When a lead last moved into Won, read from its timeline. Used to recover a
 * win date for leads marked Won before wonAt existed — by the backfill, and
 * by conversion of a lead that was already Won.
 *
 * Matches the text this module writes ("… to Won", with or without a
 * trailing "(bulk update)") and "… to Converted", the stage's name before it
 * was renamed to Won.
 */
export function lastWonEntryDate(
  activityLog: readonly { type?: string | null; text?: string | null; date?: Date | string | null }[] | null | undefined
): Date | null {
  let latest: Date | null = null;
  for (const entry of activityLog ?? []) {
    if (entry.type !== "stage_change" || !entry.date) continue;
    if (!/\bto (Won|Converted)\b/.test(entry.text ?? "")) continue;
    const date = new Date(entry.date);
    if (!latest || date > latest) latest = date;
  }
  return latest;
}
