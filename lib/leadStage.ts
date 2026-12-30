import { LOST_REASON_OTHER, STAGES, type Stage } from "@/lib/constants";
import { parseListChoice, type Lists } from "@/lib/lists";
import { parseMoney } from "@/lib/recordFields";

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

export type StageCheck =
  | {
      ok: true;
      /** Fields to write along with the stage. Empty when nothing changes. */
      set: { lostReason?: string; lostNote?: string; finalDealValue?: number };
    }
  | { ok: false; error: string; needs?: "lost" | "won" };

/**
 * The one rule for what Won and Lost require.
 *
 *  - entering Lost needs a reason, given now. A reason left over from an
 *    earlier loss is not reused: the lead may have been lost for something
 *    else this time. "Other" needs a note.
 *  - entering Won needs a final deal value, given now or already recorded.
 *  - while a lead stays Won or Lost, what was recorded can be corrected but
 *    not blanked out.
 *
 * It bites on ENTRY. A lead that was Won or Lost before these fields existed
 * has neither, and must still accept a new phone number or follow-up date.
 *
 * Used by the edit route, the bulk route, conversion and the importer.
 */
export function checkStageChange(input: {
  previous: string | null | undefined;
  next: unknown;
  /** The request body: only keys that are present are considered. */
  given: Record<string, unknown>;
  stored?: { lostReason?: string | null; finalDealValue?: number | null };
  /** A converted lead counts as Won whatever its stage says. */
  isConverted?: boolean;
  lists: Lists;
  /** For an import, which may bring back a reason since hidden. */
  allowHidden?: boolean;
}): StageCheck {
  const { previous, next, given, stored = {}, isConverted = false, lists, allowHidden } = input;
  if (typeof next !== "string" || !(STAGES as readonly string[]).includes(next)) {
    return { ok: false, error: `Stage must be one of: ${STAGES.join(", ")}.` };
  }
  const entering = previous !== next;
  const set: { lostReason?: string; lostNote?: string; finalDealValue?: number } = {};

  if (next === "Lost") {
    const touched = "lostReason" in given || "lostNote" in given;
    if (entering || touched) {
      const raw = "lostReason" in given || entering ? given.lostReason : stored.lostReason;
      const reason = parseListChoice(raw, lists, "lostReason", "Lost reason", {
        stored: entering ? null : stored.lostReason,
        allowHidden,
      });
      if (!reason.ok) return { ...reason, needs: "lost" };
      if (!reason.value) {
        // An old Lost lead with no reason, saved from a form that sends the
        // blank along with everything else, is not trying to clear anything.
        if (entering || stored.lostReason) {
          return { ok: false, error: "Choose why this lead was lost.", needs: "lost" };
        }
      } else {
        const note = typeof given.lostNote === "string" ? given.lostNote.trim() : "";
        if (note.length > 500) {
          return { ok: false, error: "The lost note is too long (500 characters at most).", needs: "lost" };
        }
        if (reason.value === LOST_REASON_OTHER && !note) {
          return { ok: false, error: "Add a note saying why this lead was lost.", needs: "lost" };
        }
        set.lostReason = reason.value;
        set.lostNote = note;
      }
    }
  }

  if (next === "Won" || isConverted) {
    if ("finalDealValue" in given) {
      const value = parseMoney(given.finalDealValue, "Final deal value");
      if (!value.ok) return { ...value, needs: "won" };
      if (value.value !== null) set.finalDealValue = value.value;
      else if ((next === "Won" && entering) || stored.finalDealValue) {
        return { ok: false, error: "Enter the final deal value to mark this lead as Won.", needs: "won" };
      }
    } else if (next === "Won" && entering && !stored.finalDealValue) {
      return { ok: false, error: "Enter the final deal value to mark this lead as Won.", needs: "won" };
    }
  }

  return { ok: true, set };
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
