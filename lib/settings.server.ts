import "server-only";
import type { ClientSession } from "mongoose";
import { connectDB } from "@/lib/db";
import { Setting } from "@/models/Setting";
import { DEFAULT_LISTS, readSavedLists, type Lists } from "@/lib/lists";
import { DEFAULT_BUSINESS, readSavedBusiness, type BusinessSettings } from "@/lib/businessSettings";
import type { ClientSettings } from "@/lib/clientSettings";

export type AppSettings = { lists: Lists; business: BusinessSettings };

/**
 * The lists and business settings in force now. Read on every request and
 * never kept in memory: on Vercel, each copy of the app would remember its own.
 *
 * If they can't be read, the starting values are used and the app carries on.
 * That is only for reading. An edit must start from what is really saved, so
 * it uses readSetting below, which fails instead.
 */
export async function getSettings(): Promise<AppSettings> {
  try {
    await connectDB();
    const rows = (await Setting.find({}, "key value").lean()) as { key: string; value?: unknown }[];
    return {
      lists: readSavedLists(rows),
      business: readSavedBusiness(rows.find((r) => r.key === "business")?.value),
    };
  } catch (err) {
    console.error("[settings] could not load; using the starting values:", err instanceof Error ? err.name : "error");
    return { lists: DEFAULT_LISTS, business: DEFAULT_BUSINESS };
  }
}

export const getLists = async () => (await getSettings()).lists;
export const getBusinessSettings = async () => (await getSettings()).business;

/** What every signed-in user's browser gets. The forecast belongs to Reports. */
export async function getClientSettings(): Promise<ClientSettings> {
  const { lists, business } = await getSettings();
  return {
    lists,
    stagePercents: business.stagePercents,
    stuckDays: business.stuckDays,
    company: business.company,
  };
}

/** One saved setting, for editing. Throws if the database can't be read. */
export async function readSetting(key: string, session?: ClientSession) {
  const row = await Setting.findOne({ key }, "value version").session(session ?? null).lean();
  return { id: row?._id ?? null, value: row?.value as unknown, version: row?.version ?? 0 };
}

/** Someone else saved first. */
export class StaleSetting extends Error {}

/**
 * Saves a setting, provided it is still at `version` (0 when never saved).
 * Returns its id.
 */
export async function writeSetting(
  input: { key: string; value: unknown; version: number; userId: string },
  session: ClientSession
) {
  const next = { value: input.value, version: input.version + 1, updatedBy: input.userId };
  if (input.version === 0) {
    const [row] = await Setting.create([{ key: input.key, ...next }], { session });
    return row._id;
  }
  const row = await Setting.findOneAndUpdate(
    { key: input.key, version: input.version },
    { $set: next },
    { session, returnDocument: "after" }
  );
  if (!row) throw new StaleSetting();
  return row._id;
}

/** True for "someone else saved first", however the database reported it. */
export const isStale = (err: unknown) =>
  err instanceof StaleSetting || (err as { code?: number })?.code === 11000;
