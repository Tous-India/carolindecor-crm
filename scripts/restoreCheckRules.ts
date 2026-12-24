/**
 * Which databases scripts/restore-check.ts may pair, as pure rules so they
 * are unit-tested (tests/restoreCheckRules.test.ts).
 *
 *  - compare / drop: the copy must be a temporary *_restoretest_YYYYMMDD
 *    database, never a real one, never the source.
 *  - move: the one-off live move. The source must be exactly carolcrm_dev
 *    (where the live CRM ran until the move) and the copy exactly carolcrm.
 *    Read only, and nothing else can be named.
 */
export const TEMP_NAME = /^[a-z0-9_]+_restoretest_\d{8}$/;
export const PROTECTED = new Set(["carolcrm", "carolcrm_dev", "admin", "local", "config"]);
export const MOVE_SOURCE = "carolcrm_dev";
export const MOVE_TARGET = "carolcrm";

export type Mode = "compare" | "drop" | "move";

export type TargetCheck = { ok: true; target: string } | { ok: false; reason: string };

/** Before connecting: the mode and the --target argument. */
export function checkTarget(mode: string, targetArg: string): TargetCheck {
  if (mode === "move") {
    if (targetArg && targetArg !== MOVE_TARGET) {
      return { ok: false, reason: `move always compares with "${MOVE_TARGET}"; leave out --target.` };
    }
    return { ok: true, target: MOVE_TARGET };
  }
  if (mode !== "compare" && mode !== "drop") {
    return { ok: false, reason: "usage: restore-check.ts compare|drop --target=<name>_restoretest_YYYYMMDD [--apply] | move" };
  }
  if (!TEMP_NAME.test(targetArg) || PROTECTED.has(targetArg)) {
    return { ok: false, reason: `"${targetArg}" is not a temporary restore database (must end in _restoretest_YYYYMMDD).` };
  }
  return { ok: true, target: targetArg };
}

/** After connecting: the source database the URI actually opened. */
export function checkSource(mode: Mode, sourceName: string, target: string): { ok: true } | { ok: false; reason: string } {
  if (sourceName === target) return { ok: false, reason: "the copy is the source database." };
  if (mode === "move" && sourceName !== MOVE_SOURCE) {
    return { ok: false, reason: `move reads from "${MOVE_SOURCE}" only; the URI opened "${sourceName}".` };
  }
  return { ok: true };
}

/** Collections left out of every comparison: the role marker differs by design. */
export const IGNORED_COLLECTIONS = new Set(["_meta"]);
