import "server-only";
import { randomUUID } from "node:crypto";
import mongoose, { type ClientSession, type Model } from "mongoose";
import { Customer } from "@/models/Customer";
import { Lead } from "@/models/Lead";
import { Payment } from "@/models/Payment";
import { Project } from "@/models/Project";
import { Setting } from "@/models/Setting";
import { recordSettingsChange } from "@/lib/audit";
import {
  changeList,
  DEFAULT_LISTS,
  readSavedList,
  type ListAction,
  type ListKey,
  type ListOption,
} from "@/lib/lists";
import { isStale, readSetting, StaleSetting, writeSetting } from "@/lib/settings.server";

/**
 * Where each list's values are stored. Everything is included: spam, won,
 * converted and cancelled records keep their values too.
 *
 *  - one:   the field holds one value
 *  - many:  the field is an array of values
 *  - parts: the field is on each row of an array ("specs.option")
 */
type Place = { what: string; model: Model<never>; field: string; shape: "one" | "many" | "parts" };
const place = (what: string, model: unknown, field: string, shape: Place["shape"] = "one"): Place => ({
  what,
  model: model as Model<never>,
  field,
  shape,
});

const PLACES: Record<ListKey, Place[]> = {
  sector: [place("lead", Lead, "sector"), place("customer", Customer, "sector")],
  city: [place("lead", Lead, "city"), place("customer", Customer, "city")],
  source: [place("lead", Lead, "source")],
  lostReason: [place("lead", Lead, "lostReason")],
  interestedIn: [
    place("lead", Lead, "interestedIn", "many"),
    place("customer", Customer, "interestedIn", "many"),
  ],
  projectType: [place("project", Project, "type")],
  kitchenMaterial: [place("project", Project, "specs.option", "parts")],
  steelGrade: [place("project", Project, "material")],
  paymentMode: [place("payment", Payment, "mode")],
};

export type Usage = { total: number; text: string };

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** How many records have this value now. */
export async function countUsage(key: ListKey, value: string, session?: ClientSession): Promise<Usage> {
  const parts: string[] = [];
  let total = 0;
  // One after another: a transaction can't run two reads at once.
  for (const p of PLACES[key]) {
    const n = await p.model.collection.countDocuments({ [p.field]: value }, { session });
    total += n;
    if (n) parts.push(plural(n, p.what));
  }
  return { total, text: parts.join(" and ") || "no records" };
}

/** Records per value, for the whole list at once. */
async function usageOf(key: ListKey): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  await Promise.all(
    PLACES[key].map(async (p) => {
      const array = p.field.split(".")[0];
      const rows = await p.model.collection
        .aggregate<{ _id: string; n: number }>([
          ...(p.shape === "one" ? [] : [{ $unwind: `$${array}` }]),
          // Once per record, however many of its parts share the value.
          { $group: { _id: { record: "$_id", value: `$${p.field}` } } },
          { $group: { _id: "$_id.value", n: { $sum: 1 } } },
        ])
        .toArray();
      for (const r of rows) out.set(r._id, (out.get(r._id) ?? 0) + r.n);
    })
  );
  return out;
}

/**
 * Writes the new name over the old one. Straight to the collection, so
 * updatedAt does not move: renaming a city must not take every lead in it off
 * the Stuck list. Timeline and audit texts are history and stay as they were.
 */
async function renameInRecords(key: ListKey, from: string, to: string, session?: ClientSession) {
  let changed = 0;
  for (const p of PLACES[key]) {
    const [array, inner] = p.field.split(".");
    const update =
      p.shape === "one"
        ? { set: { [p.field]: to }, options: {} }
        : p.shape === "many"
          ? { set: { [`${p.field}.$[x]`]: to }, options: { arrayFilters: [{ x: from }] } }
          : { set: { [`${array}.$[x].${inner}`]: to }, options: { arrayFilters: [{ [`x.${inner}`]: from }] } };
    const res = await p.model.collection.updateMany(
      { [p.field]: from },
      { $set: update.set },
      { ...update.options, session }
    );
    changed += res.modifiedCount;
  }
  return changed;
}

export type ListForEditing = { version: number; options: (ListOption & { used: number })[] };

/** Throws rather than showing the starting list as if it were the saved one. */
async function savedOptions(key: ListKey, session?: ClientSession) {
  const saved = await readSetting(`list:${key}`, session);
  const options = saved.version === 0 ? DEFAULT_LISTS[key] : readSavedList(key, saved.value);
  if (!options) throw new Error(`The saved ${key} list can't be read.`);
  return { ...saved, options };
}

export async function listForEditing(key: ListKey): Promise<ListForEditing> {
  const [saved, used] = await Promise.all([savedOptions(key), usageOf(key)]);
  return { version: saved.version, options: saved.options.map((o) => ({ ...o, used: used.get(o.value) ?? 0 })) };
}

export type EditListResult =
  | { status: 200; message: string }
  | { status: 400 | 409; error: string; code?: "STALE" | "CONFIRM_RENAME"; count?: number };

const STALE: EditListResult = {
  status: 409,
  code: "STALE",
  error: "Someone else changed this list. It has been reloaded: check it and try again.",
};

/**
 * One edit to one list: the list, the records a rename touches and the audit
 * row are saved together or not at all.
 */
export async function editList(input: {
  key: ListKey;
  version: number;
  action: ListAction;
  /** The person has seen how many records a rename changes. */
  confirmed: boolean;
  actor: { id: string; email?: string | null };
}): Promise<EditListResult> {
  const { key, action, actor } = input;
  // The unique index is what stops two first edits; it can't be built inside
  // a transaction.
  await Setting.init();
  const newId = randomUUID();
  let renamed: { from: string; to: string } | undefined;

  try {
    const result = (await mongoose.connection.transaction(async (session): Promise<EditListResult> => {
      const saved = await savedOptions(key, session);
      if (saved.version !== input.version) throw new StaleSetting();
      const change = changeList(key, saved.options, action, newId);
      if (!change.ok) return { status: 400, error: change.error };
      const { options, detail, rename, removed } = change.value;

      if (removed) {
        const usage = await countUsage(key, removed, session);
        if (usage.total) {
          return { status: 409, error: `"${removed}" is used by ${usage.text}, so it can't be deleted. Hide it instead.` };
        }
      }
      let changed = 0;
      if (rename) {
        const usage = await countUsage(key, rename.from, session);
        if (usage.total && !input.confirmed) {
          return {
            status: 409,
            code: "CONFIRM_RENAME",
            count: usage.total,
            error: `This also changes ${usage.text} from "${rename.from}" to "${rename.to}".`,
          };
        }
        changed = await renameInRecords(key, rename.from, rename.to, session);
      }

      const id = await writeSetting({ key: `list:${key}`, value: options, version: saved.version, userId: actor.id }, session);
      await recordSettingsChange(
        { action: "list_changed", actor, setting: id, detail: rename ? `${detail} ${plural(changed, "record")} updated.` : detail },
        session
      );
      renamed = rename;
      return { status: 200, message: rename ? `Renamed. ${plural(changed, "record")} updated.` : "Saved." };
    })) as EditListResult;

    // A form being saved at that very moment was checked against the old
    // list, and may have written the old name just after the rename.
    if (result.status === 200 && renamed) await renameInRecords(key, renamed.from, renamed.to);
    return result;
  } catch (err) {
    if (isStale(err)) return STALE;
    throw err;
  }
}
