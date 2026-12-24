import { config } from "dotenv";

// Honour an already-exported MONGODB_URI instead of letting .env.local win.
config({ path: ".env.local", override: false });

import { connectAndAnnounce, printErrorSafely } from "./announceDb";

/**
 * Writes the role marker (lib/dbRole) into the database in MONGODB_URI.
 *
 *   npx tsx scripts/write-db-marker.ts --role=production  --confirm-db=carolcrm          (dry run)
 *   npx tsx scripts/write-db-marker.ts --role=production  --confirm-db=carolcrm --apply
 *   npx tsx scripts/write-db-marker.ts --role=development --confirm-db=carolcrm_dev --apply
 *
 * - Dry run unless --apply.
 * - --confirm-db must name the database the URI actually opened.
 * - Writes a marker once and never changes one: a database already marked
 *   either way is refused (changing a role is a decision made by hand).
 * - development only for names ending _dev / _test; production never for
 *   those names.
 * - One document, inserted (not upserted): if another run got there first,
 *   the insert fails rather than overwriting.
 *
 * How a NEW development database gets its marker: create it (restore,
 * seed), then run this with --role=development --confirm-db=<name> --apply.
 * Until then every write script refuses it, which is the point — nothing
 * becomes "safe to write" without someone saying so.
 */
async function main() {
  const argv = process.argv.slice(2);
  const arg = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? null;
  const role = arg("role");
  const confirmDb = arg("confirm-db");
  const apply = argv.includes("--apply");

  const { DB_ROLES, META_COLLECTION, MARKER_ID, parseMarker, decideMarkerWrite } = await import("@/lib/dbRole");
  if (!role || !(DB_ROLES as readonly string[]).includes(role)) {
    console.error(`--role must be one of: ${DB_ROLES.join(", ")}. Nothing written.`);
    process.exit(2);
  }

  // "read": connecting must work on an unmarked database, which is the only
  // kind this script writes to. The write below has its own rule.
  const { conn, mongoose } = await connectAndAnnounce(
    `write role marker "${role}" ${apply ? "(APPLY)" : "(DRY RUN — nothing written)"}`,
    { access: "read" }
  );

  const meta = conn.db!.collection(META_COLLECTION);
  const existing = parseMarker(await meta.findOne({ _id: MARKER_ID } as never));
  const decision = decideMarkerWrite({
    dbName: conn.name,
    existing,
    role: role as (typeof DB_ROLES)[number],
    confirmDb,
  });

  console.log(`current marker: ${existing ? existing.role : "none"}`);
  if (!decision.ok) {
    console.error(`Refusing: ${decision.reason}`);
    await mongoose.disconnect();
    process.exit(2);
  }

  if (!apply) {
    console.log(`Would write { _id: "${MARKER_ID}", role: "${role}" } to ${conn.name}.${META_COLLECTION}. Dry run — nothing written.`);
    await mongoose.disconnect();
    return;
  }

  await meta.insertOne({
    _id: MARKER_ID,
    role,
    setAt: new Date(),
    setBy: "scripts/write-db-marker.ts",
  } as never);
  const check = parseMarker(await meta.findOne({ _id: MARKER_ID } as never));
  console.log(`written. marker now reads: ${check?.role ?? "MISSING"}`);
  await mongoose.disconnect();
  if (check?.role !== role) process.exit(1);
}

main().catch((err) => {
  printErrorSafely(err);
  process.exit(1);
});
