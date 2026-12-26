import mongoose from "mongoose";
import { META_COLLECTION, MARKER_ID, parseMarker, decideAppConnection } from "@/lib/dbRole";

const MONGODB_URI = process.env.MONGODB_URI;

type MongooseCache = {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
};

declare global {
  var _mongooseCache: MongooseCache | undefined;
}

const cache: MongooseCache = global._mongooseCache ?? { conn: null, promise: null };
global._mongooseCache = cache;

/**
 * Mongoose creates collections and builds indexes the moment a connection
 * opens — both are writes. Where a role check has to come first, connect
 * with these off, then call enableAutoIndexes() once the check has passed.
 */
export const GATED_CONNECT_OPTIONS = { autoIndex: false, autoCreate: false } as const;

/** Builds indexes for every model registered so far, and lets later ones build their own. */
export async function enableAutoIndexes(m: typeof mongoose) {
  m.connection.config.autoIndex = true;
  m.connection.config.autoCreate = true;
  await Promise.all(m.modelNames().map((name) => m.model(name).createIndexes()));
}

/**
 * Checks the database's role marker once per connection (lib/dbRole).
 *
 * Only inside the Next server (NEXT_RUNTIME is set there): scripts connect
 * through scripts/announceDb, which applies the stricter script rule, and
 * must not be stopped by this one.
 *
 * - `next dev` refuses any database not marked development, so a laptop can
 *   never run against the live data again by an .env.local slip.
 * - The production app logs an error on a mismatch and keeps serving.
 * - A Vercel Preview (VERCEL_ENV=preview) expects the development marker
 *   instead, and logs an error for anything else, including no marker.
 */
async function checkRole(m: typeof mongoose) {
  if (!process.env.NEXT_RUNTIME) return;
  const db = m.connection.db;
  if (!db) return;
  const marker = parseMarker(
    await db.collection(META_COLLECTION).findOne({ _id: MARKER_ID } as never)
  );
  const decision = decideAppConnection({
    dbName: m.connection.name,
    marker,
    nodeEnv: process.env.NODE_ENV,
    vercelEnv: process.env.VERCEL_ENV,
  });
  if (decision.action === "log-error") console.error(`[db] ${decision.message}`);
  if (decision.action === "refuse") {
    await m.disconnect().catch(() => {});
    throw new Error(decision.message);
  }
  if (gated()) await enableAutoIndexes(m);
}

/** The dev server connects gated; production keeps Mongoose's defaults. */
function gated() {
  return !!process.env.NEXT_RUNTIME && process.env.NODE_ENV !== "production";
}

export async function connectDB() {
  if (cache.conn) return cache.conn;
  if (!MONGODB_URI) {
    throw new Error("MONGODB_URI environment variable is not set");
  }
  if (!cache.promise) {
    cache.promise = mongoose.connect(MONGODB_URI, gated() ? GATED_CONNECT_OPTIONS : {}).then(async (m) => {
      await checkRole(m);
      return m;
    });
  }
  try {
    cache.conn = await cache.promise;
  } catch (err) {
    // Not cached: a refused or failed connection is retried (and re-checked)
    // on the next request instead of being remembered forever.
    cache.promise = null;
    throw err;
  }
  return cache.conn;
}
