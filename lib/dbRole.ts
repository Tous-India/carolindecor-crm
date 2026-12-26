/**
 * Which database is which — decided by a marker document inside the
 * database, not by its name.
 *
 * Until December 2026 the live CRM ran on a database called carolcrm_dev,
 * and every safety check keyed on the name ("_dev means safe") protected the
 * wrong one. A name is a label anyone can get wrong; the marker travels with
 * the data. Each database holds one document:
 *
 *   _meta  { _id: "role", role: "production" | "development", setAt, setBy }
 *
 * Rules (all decided here, in pure functions, so they are unit-tested):
 *
 *  - Scripts that WRITE run only on a database marked development, or on
 *    one marked production when the command says --production AND names the
 *    database with --confirm-db=<name>.
 *  - Scripts that only READ also need --production --confirm-db on
 *    production; on an unmarked database they run with a loud warning (the
 *    move itself has to read the unmarked live database).
 *  - No marker on a write: refused. A new dev database gets its marker from
 *    scripts/write-db-marker.ts (or the seed script that builds it), never
 *    automatically.
 *  - The dev server (NODE_ENV=development) refuses any database that is not
 *    marked development.
 *  - The production app logs an error if its database is not marked
 *    production, and keeps running — taking the live site down over a
 *    marker would be worse than the mistake it reports.
 *  - A Vercel Preview (VERCEL_ENV=preview) logs an error unless its database
 *    is marked development.
 *
 * The strongest layer is not here: separate Atlas users, so the dev
 * credentials in .env.local cannot open the live database at all.
 */

export const META_COLLECTION = "_meta";
export const MARKER_ID = "role";

export const DB_ROLES = ["production", "development"] as const;
export type DbRole = (typeof DB_ROLES)[number];

export type Marker = { role: DbRole } | null;

/** Reads a raw _meta document; anything malformed counts as no marker. */
export function parseMarker(doc: unknown): Marker {
  const role = (doc as { role?: unknown } | null)?.role;
  return typeof role === "string" && (DB_ROLES as readonly string[]).includes(role)
    ? { role: role as DbRole }
    : null;
}

export type Decision = { ok: true; warning?: string } | { ok: false; reason: string };

export type ScriptFlags = { production: boolean; confirmDb: string | null };

/** Reads --production and --confirm-db=<name> from a script's argv. */
export function parseScriptFlags(argv: readonly string[]): ScriptFlags {
  const confirm = argv.find((a) => a.startsWith("--confirm-db="));
  return {
    production: argv.includes("--production"),
    confirmDb: confirm ? confirm.slice("--confirm-db=".length) : null,
  };
}

export function decideScriptAccess(input: {
  dbName: string;
  marker: Marker;
  access: "read" | "write";
  flags: ScriptFlags;
}): Decision {
  const { dbName, marker, access, flags } = input;
  const confirmed = flags.production && flags.confirmDb === dbName;

  if (marker?.role === "development") {
    if (flags.production) {
      return { ok: false, reason: `--production was given, but "${dbName}" is marked development. Check which database you meant.` };
    }
    return { ok: true };
  }

  if (marker?.role === "production") {
    if (confirmed) return { ok: true, warning: `PRODUCTION database "${dbName}" — confirmed with --production --confirm-db.` };
    return {
      ok: false,
      reason:
        `"${dbName}" is marked PRODUCTION. To run against it on purpose, add ` +
        `--production --confirm-db=${dbName} to the command.`,
    };
  }

  // No marker.
  if (access === "read") {
    return {
      ok: true,
      warning: `"${dbName}" has NO role marker. Reading only. Treat it as live until it is marked.`,
    };
  }
  return {
    ok: false,
    reason:
      `"${dbName}" has no role marker, so this script won't write to it. If this really is a ` +
      `development database, mark it first: npx tsx scripts/write-db-marker.ts --role=development --confirm-db=${dbName}`,
  };
}

/**
 * What the app does on connecting, by mode. Never throws for a production
 * build.
 *
 * Vercel Preview deployments are production builds (NODE_ENV=production), so
 * NODE_ENV alone cannot tell them from the live CRM. VERCEL_ENV can: a
 * preview must be on the development database, and anything else (the live
 * database, or one with no marker) is logged loudly. It is not refused, for
 * the same reason production isn't: the log is the alarm.
 */
export function decideAppConnection(input: {
  dbName: string;
  marker: Marker;
  nodeEnv: string | undefined;
  vercelEnv?: string | undefined;
}): { action: "ok" | "log-error" | "refuse"; message?: string } {
  const { dbName, marker, nodeEnv, vercelEnv } = input;
  if (nodeEnv === "production" && vercelEnv === "preview") {
    if (marker?.role === "development") return { action: "ok" };
    return {
      action: "log-error",
      message:
        `PREVIEW DATABASE ROLE MISMATCH: this preview deployment is connected to "${dbName}", which is ` +
        `${marker ? `marked ${marker.role}` : "not marked"}. A preview must use the development database. ` +
        `Check the Preview MONGODB_URI in Vercel.`,
    };
  }
  if (nodeEnv === "production") {
    if (marker?.role === "production") return { action: "ok" };
    return {
      action: "log-error",
      message:
        `DATABASE ROLE MISMATCH: the production app is connected to "${dbName}", which is ` +
        `${marker ? `marked ${marker.role}` : "not marked"}. Check MONGODB_URI in Vercel.`,
    };
  }
  if (marker?.role === "development") return { action: "ok" };
  return {
    action: "refuse",
    message:
      `Refusing to start the dev server on "${dbName}": it is ` +
      `${marker ? `marked ${marker.role}` : "not marked development"}. ` +
      `Point .env.local at the development database (marked development).`,
  };
}

/**
 * Whether scripts/write-db-marker.ts may write `role` into `dbName`.
 * A marker is written once and never flipped by this script: changing a
 * database's role is a decision for a person, made by hand in Atlas.
 */
export function decideMarkerWrite(input: {
  dbName: string;
  existing: Marker;
  role: DbRole;
  confirmDb: string | null;
}): Decision {
  const { dbName, existing, role, confirmDb } = input;
  if (confirmDb !== dbName) {
    return { ok: false, reason: `Name the database to confirm: --confirm-db=${dbName}` };
  }
  if (existing?.role === role) return { ok: false, reason: `"${dbName}" is already marked ${role}. Nothing to do.` };
  if (existing) {
    return { ok: false, reason: `"${dbName}" is marked ${existing.role}. This script never changes a role; do that by hand if it is really wrong.` };
  }
  if (role === "development" && !/_(dev|test)$/.test(dbName)) {
    return { ok: false, reason: `A development database's name must end in _dev or _test; "${dbName}" doesn't.` };
  }
  if (role === "production" && /_(dev|test)$/.test(dbName)) {
    return { ok: false, reason: `"${dbName}" is named like a development database; refusing to mark it production.` };
  }
  return { ok: true };
}
