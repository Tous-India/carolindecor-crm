import { config } from "dotenv";

// Honour an already-exported MONGODB_URI instead of letting .env.local win.
config({ path: ".env.local", override: false });

import { connectAndAnnounce, printErrorSafely } from "./announceDb";

/**
 * Proves a mongodump can actually be restored, by comparing the database in
 * MONGODB_URI (the source) with a copy restored into a temporary database on
 * the same cluster.
 *
 *   npx tsx scripts/restore-check.ts compare --target=<temp db>
 *   npx tsx scripts/restore-check.ts drop    --target=<temp db>            (dry run)
 *   npx tsx scripts/restore-check.ts drop    --target=<temp db> --apply
 *   npx tsx scripts/restore-check.ts move                                 (read only)
 *
 * compare  Read only. For every collection on either side: document count
 *          and index count. Exit code 1 on any difference.
 * drop     Removes the temporary database. Dry run unless --apply.
 * move     The one-off live move: compares carolcrm_dev (the URI's database,
 *          which must be exactly that) with carolcrm. Read only.
 *
 * The temporary database's name must end in "_restoretest_YYYYMMDD", and may
 * never be the source, carolcrm or carolcrm_dev — so neither mode can be
 * pointed at a real database by a typo. Prints names and counts only; no
 * documents, no URI.
 */

import { checkTarget, checkSource, IGNORED_COLLECTIONS, type Mode } from "./restoreCheckRules";

async function main() {
  const mode = (process.argv[2] ?? "") as Mode;
  const targetArg = process.argv.find((a) => a.startsWith("--target="))?.slice("--target=".length) ?? "";
  const apply = process.argv.includes("--apply");

  const t = checkTarget(mode, targetArg);
  if (!t.ok) {
    console.error(`Refusing: ${t.reason}`);
    process.exit(2);
  }
  const target = t.target;

  const { conn, mongoose } = await connectAndAnnounce(
    `restore check: ${mode}${mode === "drop" ? (apply ? " (APPLY)" : " (DRY RUN — nothing dropped)") : " (read only)"}`,
    // "read": this connection's own database is only ever read. The one
    // write, drop, is to the temporary copy, guarded by its name above.
    { role: `source = database above, copy = ${target}`, access: "read" }
  );
  const s = checkSource(mode, conn.name, target);
  if (!s.ok) {
    console.error(`Refusing: ${s.reason}`);
    await mongoose.disconnect();
    process.exit(2);
  }

  const client = conn.getClient();
  const source = client.db(conn.name);
  const copy = client.db(target);

  if (mode === "drop") {
    const cols = await copy.listCollections({}, { nameOnly: true }).toArray();
    console.log(`\n${target}: ${cols.length} collection(s)`);
    if (!apply) {
      console.log("Dry run — nothing dropped. Re-run with --apply to drop it.");
    } else {
      await copy.dropDatabase();
      const left = await copy.listCollections({}, { nameOnly: true }).toArray();
      console.log(`dropped. collections left in ${target}: ${left.length}`);
    }
    await mongoose.disconnect();
    return;
  }

  const names = async (db: typeof source) =>
    (await db.listCollections({ type: "collection" }, { nameOnly: true }).toArray())
      .map((c) => c.name)
      .filter((n) => !n.startsWith("system.") && !IGNORED_COLLECTIONS.has(n));
  const [srcNames, copyNames] = await Promise.all([names(source), names(copy)]);
  const all = [...new Set([...srcNames, ...copyNames])].sort();

  if (copyNames.length === 0) {
    console.error(`\n${target} has no collections — nothing was restored there.`);
    await mongoose.disconnect();
    process.exit(1);
  }

  let differences = 0;
  let srcTotal = 0;
  let copyTotal = 0;
  console.log(`\n  ${"collection".padEnd(24)} ${conn.name.padStart(14)} ${"copy".padStart(10)}   indexes`);
  for (const name of all) {
    const inSrc = srcNames.includes(name);
    const inCopy = copyNames.includes(name);
    const [a, b, ia, ib] = await Promise.all([
      inSrc ? source.collection(name).countDocuments() : Promise.resolve(-1),
      inCopy ? copy.collection(name).countDocuments() : Promise.resolve(-1),
      inSrc ? source.collection(name).indexes().then((i) => i.length) : Promise.resolve(-1),
      inCopy ? copy.collection(name).indexes().then((i) => i.length) : Promise.resolve(-1),
    ]);
    const same = a === b && ia === ib;
    if (!same) differences += 1;
    srcTotal += Math.max(a, 0);
    copyTotal += Math.max(b, 0);
    const show = (n: number) => (n < 0 ? "MISSING" : String(n));
    console.log(
      `  ${name.padEnd(24)} ${show(a).padStart(14)} ${show(b).padStart(10)}   ${show(ia)}/${show(ib)}  ${same ? "ok" : "<< DIFFERENT"}`
    );
  }
  console.log(`  ${"TOTAL".padEnd(24)} ${String(srcTotal).padStart(14)} ${String(copyTotal).padStart(10)}`);
  console.log(
    differences === 0
      ? `\nMATCH: ${all.length} collections, ${srcTotal} documents, same counts and indexes.`
      : `\n${differences} collection(s) DIFFER. If the source was written to after the dump, re-dump and re-check.`
  );
  await mongoose.disconnect();
  process.exit(differences === 0 ? 0 : 1);
}

main().catch((err) => {
  printErrorSafely(err);
  process.exit(1);
});
