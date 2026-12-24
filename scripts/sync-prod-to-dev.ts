import { config } from "dotenv";

// Honour an already-exported MONGODB_URI instead of letting .env.local win.
config({ path: ".env.local", override: false });

import { connectAndAnnounce, readOnly } from "./announceDb";

/**
 * One-way snapshot: production (carolcrm) -> development (carolcrm_dev).
 *
 * Direction is enforced structurally, not by care:
 *   - the source connection is wrapped by readOnly(), so any write method
 *     throws before it reaches the server;
 *   - the target database name must be exactly WRITE_TARGET or the script
 *     aborts before opening anything;
 *   - source and target must differ, and the source must not be the dev
 *     database, so a swapped pair can't quietly sync dev over production.
 *
 * Bare run prints the plan and exits. --confirm is required to write.
 *
 *   npm run sync:dev              # plan only
 *   npm run sync:dev -- --confirm # actually copy
 *   npm run sync:dev -- --confirm --keep-files
 */

/** The only database this script is ever allowed to write to. */
const WRITE_TARGET = "carolcrm_dev";
/** The database read from. Never written to. */
const READ_SOURCE = "carolcrm";

/**
 * Notifications are deliberately absent: they're per-user noise that
 * regenerates from ordinary activity, and stale ones would show unread
 * badges for events that never happened locally.
 */
const COLLECTIONS = [
  "users",
  "rolepermissions",
  "leads",
  "customers",
  "projects",
  "servicerequests",
] as const;

type Doc = Record<string, unknown>;

function databaseOf(uri: string) {
  return uri.match(/mongodb(?:\+srv)?:\/\/[^/]*\/([^?]+)/)?.[1] ?? "";
}

function withDatabase(uri: string, name: string) {
  // "carolcrm" also appears in appName=carolcrm-cluster, so this is anchored
  // to the path segment between the host and the query string.
  return uri.replace(/(mongodb(?:\+srv)?:\/\/[^/]*\/)[^?]+(\?)/, `$1${name}$2`);
}

/**
 * Strips anything that shouldn't cross into a development database.
 * Returns the document to insert plus a note for the summary.
 */
function transform(collection: string, doc: Doc, keepFiles: boolean): Doc {
  if (collection === "users") {
    return {
      ...doc,
      // 2FA is cleared rather than copied. Copying the secret would make dev
      // logins demand a live TOTP code, and a secret that only exists in an
      // authenticator app is exactly the thing that locks you out of a
      // throwaway database. passwordHash still comes across, so dev logins
      // use production passwords.
      twoFactorSecret: null,
      twoFactorEnabled: false,
      twoFactorBackupCodes: [],
      // Stale password-reset tokens shouldn't be redeemable anywhere.
      resetToken: null,
      resetTokenExpiry: null,
    };
  }

  if (!keepFiles && (collection === "leads" || collection === "customers")) {
    const checklist = doc.documentChecklist;
    if (Array.isArray(checklist)) {
      return {
        ...doc,
        documentChecklist: checklist.map((item: Doc) => ({
          ...item,
          // Cloudinary ids are cleared so a delete in dev can't destroy the
          // real file. Status follows the file, as it does everywhere else.
          status: "pending",
          fileUrl: null,
          filePublicId: null,
          fileName: null,
          fileSize: null,
          uploadedAt: null,
          uploadedBy: null,
        })),
      };
    }
  }

  return doc;
}

async function main() {
  const confirm = process.argv.includes("--confirm");
  const keepFiles = process.argv.includes("--keep-files");

  const envUri = process.env.MONGODB_URI;
  if (!envUri) throw new Error("MONGODB_URI is not set");

  const sourceUri = withDatabase(envUri, READ_SOURCE);
  const targetUri = withDatabase(envUri, WRITE_TARGET);

  // ---- guards, before a single connection is opened ----------------------
  const sourceName = databaseOf(sourceUri);
  const targetName = databaseOf(targetUri);

  if (targetName !== WRITE_TARGET) {
    throw new Error(
      `ABORT: write target resolved to "${targetName}", not "${WRITE_TARGET}". Refusing to run.`
    );
  }
  if (sourceName === targetName) {
    throw new Error(`ABORT: source and target are the same database ("${sourceName}").`);
  }
  if (sourceName === WRITE_TARGET) {
    throw new Error(`ABORT: source resolved to the dev database. This script only runs prod -> dev.`);
  }

  const source = readOnly((await connectAndAnnounce("sync prod -> dev", {
    uri: sourceUri,
    role: "READ-ONLY source (writes are blocked at the connection)",
    access: "read",
  })).conn);

  const { conn: target } = await connectAndAnnounce("sync prod -> dev", {
    uri: targetUri,
    role: "WRITE target (wiped and replaced)",
  });

  // Belt and braces: the live connection must agree with the name we guarded.
  if (target.name !== WRITE_TARGET) {
    throw new Error(`ABORT: connected target is "${target.name}", expected "${WRITE_TARGET}".`);
  }

  // ---- the plan ----------------------------------------------------------
  const before: Record<string, { source: number; target: number }> = {};
  for (const name of COLLECTIONS) {
    before[name] = {
      source: await source.collection(name).countDocuments(),
      target: await target.collection(name).countDocuments(),
    };
  }

  console.log(`\nplan: copy ${sourceName} -> ${targetName}\n`);
  console.log(`  ${"collection".padEnd(18)} ${"source".padStart(8)} ${"dev now".padStart(9)}   dev after`);
  for (const name of COLLECTIONS) {
    const b = before[name];
    console.log(
      `  ${name.padEnd(18)} ${String(b.source).padStart(8)} ${String(b.target).padStart(9)}   -> ${b.source}`
    );
  }
  console.log(`\n  notifications      skipped (regenerate naturally)`);
  console.log(`  _id values         preserved, so owner / convertedFromLead / customer refs stay intact`);

  console.log(`\n--- things worth knowing ---`);
  console.log(
    `  PASSWORDS : users are copied with their real passwordHash, so logging into\n` +
      `              dev uses PRODUCTION passwords. Anyone with a dev copy of the\n` +
      `              database has the same hashes production has.`
  );
  console.log(
    `  2FA       : twoFactorSecret / twoFactorEnabled / backup codes are CLEARED in\n` +
      `              dev. Dev logins are password-only and cannot lock you out.\n` +
      `              Production 2FA is untouched.`
  );
  if (keepFiles) {
    console.log(
      `  DOCUMENTS : --keep-files is set, so Cloudinary URLs and publicIds are copied\n` +
        `              as-is. Dev points at the REAL production files. Deleting a\n` +
        `              document in dev DELETES THE LIVE FILE, permanently.`
    );
  } else {
    console.log(
      `  DOCUMENTS : checklist file fields are cleared, so dev checklists show as\n` +
        `              pending and no dev action can touch a production file.\n` +
        `              Pass --keep-files to copy the live URLs instead.`
    );
  }

  if (!confirm) {
    console.log(`\nNo --confirm flag — nothing was written. Re-run with:`);
    console.log(`  npm run sync:dev -- --confirm\n`);
    await source.close();
    await target.close();
    return;
  }

  // ---- copy --------------------------------------------------------------
  console.log(`\n--- copying ---`);
  const copied: Record<string, number> = {};

  for (const name of COLLECTIONS) {
    const docs = (await source.collection(name).find({}).toArray()) as Doc[];

    // Wipe first so repeated runs replace rather than accumulate.
    await target.collection(name).deleteMany({});

    if (docs.length) {
      const payload = docs.map((d) => transform(name, d, keepFiles));
      await target.collection(name).insertMany(payload, { ordered: false });
    }

    copied[name] = await target.collection(name).countDocuments();
    const ok = copied[name] === docs.length;
    console.log(
      `  ${name.padEnd(18)} ${String(copied[name]).padStart(6)}/${String(docs.length).padEnd(6)}${ok ? "" : "  WARNING: count mismatch"}`
    );
  }

  // ---- prove production was not touched ----------------------------------
  console.log(`\n--- production counts, re-read after the copy ---`);
  let drift = false;
  for (const name of COLLECTIONS) {
    const after = await source.collection(name).countDocuments();
    const same = after === before[name].source;
    if (!same) drift = true;
    console.log(
      `  ${name.padEnd(18)} ${String(before[name].source).padStart(6)} -> ${String(after).padStart(6)}  ${same ? "unchanged" : "** CHANGED **"}`
    );
  }
  console.log(
    drift
      ? `\n** PRODUCTION CHANGED — investigate before running this again. **`
      : `\nProduction unchanged. Snapshot complete.`
  );

  await source.close();
  await target.close();
  process.exit(drift ? 1 : 0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
