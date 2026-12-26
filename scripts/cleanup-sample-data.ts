import { config } from "dotenv";

// Honour an already-exported MONGODB_URI instead of letting .env.local win.
config({ path: ".env.local", override: false });

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { connectAndAnnounce, printErrorSafely } from "./announceDb";
import {
  CLEANABLE,
  PROTECTED,
  countProblems,
  dependencyProblems,
  formatList,
  formatRow,
  linkedRecordId,
  parseList,
  type Cleanable,
} from "./cleanupRules";

/**
 * One-time removal of sample data before real customers go in.
 *
 * LIST (the default; the database is only read):
 *   npx tsx scripts/cleanup-sample-data.ts --production --confirm-db=carolcrm
 *   Prints every lead, customer, project and service request, plus the
 *   notifications and deletion audit rows about them, and saves the list to
 *   private/ (gitignored) for a person to review and approve.
 *
 * DELETE exactly the ids left in an approved list:
 *   npx tsx scripts/cleanup-sample-data.ts --apply --production \
 *     --confirm-db=carolcrm --list=<file> --backup=<folder>
 *
 * There is no way to ask for "everything": ids come only from the file.
 * The whole run stops, with nothing deleted, if
 *  - the list is not approved, or was made for another database;
 *  - a listed lead, customer, project or service request changed since it
 *    was listed. A repeat website enquiry is added to an existing lead, so a
 *    changed lead may now hold a real enquiry;
 *  - counts changed in a way new website enquiries do not explain;
 *  - a record not on the list would be left pointing at a deleted one;
 *  - any listed record is missing from the backup.
 * The deletes share one transaction: all of them happen, or none.
 *
 * No models are imported, so Mongoose has no indexes to build.
 */
type Doc = Record<string, unknown> & { _id: unknown };

const DELETION_ACTIONS = new Set(["lead_deleted", "customer_deleted", "project_deleted", "service_request_deleted"]);

class Stop extends Error {}

async function main() {
  const argv = process.argv.slice(2);
  const arg = (name: string) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? "";
  const apply = argv.includes("--apply");
  const known = /^--(apply|production|confirm-db=.+|list=.+|backup=.+)$/;
  const unknown = argv.filter((a) => !known.test(a));
  if (unknown.length) throw new Stop(`unknown option: ${unknown.join(" ")}`);
  if (!apply && (arg("list") || arg("backup"))) throw new Stop("--list and --backup are only used with --apply.");
  if (apply && !(arg("list") && arg("backup") && arg("confirm-db"))) {
    throw new Stop("--apply needs --confirm-db=<name>, --list=<file> and --backup=<folder>.");
  }

  const { conn, mongoose } = await connectAndAnnounce(
    `cleanup of sample data ${apply ? "(APPLY — deletes the approved ids)" : "(LIST ONLY — the database is only read)"}`,
    { access: apply ? "write" : "read" }
  );
  try {
    const db = conn.db!;
    const { EJSON, deserialize } = mongoose.mongo.BSON;
    const print = (d: unknown) => createHash("sha256").update(EJSON.stringify(d as object, { relaxed: false })).digest("hex").slice(0, 16);
    const all = (name: string) => db.collection(name).find({}).sort({ _id: 1 }).toArray() as Promise<Doc[]>;

    if (apply && arg("confirm-db") !== conn.name) throw new Stop(`--confirm-db does not name the open database, "${conn.name}".`);

    /**
     * Notifications and audit rows are read BEFORE the records they are
     * about. The other way round, a lead arriving in between would look like
     * a notification about a lead that no longer exists.
     */
    const read = async () => {
      const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => !n.startsWith("system.")).sort();
      const docs: Record<string, Doc[]> = {};
      for (const name of [...names].sort((a, b) => rank(a) - rank(b))) docs[name] = await all(name);
      for (const name of CLEANABLE) docs[name] ??= [];
      return { docs, counts: Object.fromEntries(names.map((n) => [n, docs[n].length])) };
    };
    const rank = (n: string) => (n === "notifications" || n === "auditlogs" ? 0 : 1);
    const protectedPrints = async () => Object.fromEntries(await Promise.all(PROTECTED.map(async (n) => [n, print(await all(n))] as const)));

    const { docs, counts } = await read();
    const idsOf = (name: string) => new Set(docs[name].map((d) => String(d._id)));
    const existing = new Set([...idsOf("leads"), ...idsOf("customers"), ...idsOf("projects"), ...idsOf("servicerequests")]);
    /** The record a notification or audit row is about; null = not about one. */
    const subject = (name: Cleanable, d: Doc): string | null =>
      name === "notifications" ? linkedRecordId(d.link) : DELETION_ACTIONS.has(String(d.action)) && d.recordId ? String(d.recordId) : null;
    const isSide = (name: string) => name === "notifications" || name === "auditlogs";

    if (!apply) {
      const customerName = new Map(docs.customers.map((c) => [String(c._id), String(c.name)]));
      const about = (name: Cleanable, d: Doc) =>
        name === "leads" ? `${d.name} [${d.source}, ${d.stage}${d.isSpam ? ", spam" : ""}]`
        : name === "customers" ? String(d.name)
        : name === "projects" || name === "servicerequests" ? `${d.type}, for ${customerName.get(String(d.customer)) ?? "a customer no longer there"}`
        : `${name === "notifications" ? d.title : `${d.action}: ${d.recordLabel}`} (${existing.has(subject(name, d)!) ? "record is listed" : "record already deleted"})`;
      const listedAt = new Date();
      const rows: string[] = [];
      const summary: string[] = [];
      for (const name of [...CLEANABLE].reverse()) {
        const mine = docs[name].filter((d) => !isSide(name) || subject(name, d));
        summary.push(`  ${name.padEnd(18)} ${String(docs[name].length).padStart(5)}   listed ${String(mine.length).padStart(5)}   not listed ${docs[name].length - mine.length}`);
        console.log(`\n=== ${name}: ${mine.length} ===`);
        for (const d of mine) {
          const created = d.createdAt instanceof Date ? d.createdAt.toISOString().slice(0, 16) + "Z" : "no date";
          rows.push(formatRow({ collection: name, id: String(d._id), fingerprint: print(d), created, about: about(name, d) }));
          console.log(`  ${String(d._id)}  ${created.padEnd(17)}  ${about(name, d).replace(/\s+/g, " ").slice(0, 90)}`);
        }
      }
      console.log("\ncounts:");
      summary.forEach((s) => console.log(s));
      for (const name of PROTECTED) console.log(`  ${name.padEnd(18)} ${String(counts[name] ?? 0).padStart(5)}   never touched`);

      mkdirSync("private", { recursive: true });
      const file = join("private", `cleanup-${conn.name}-${listedAt.toISOString().replace(/[-:]/g, "").slice(0, 15)}.txt`);
      writeFileSync(file, formatList({ database: conn.name, listedAt, counts, rows }), { flag: "wx" });
      console.log(`\nLIST ONLY — nothing was deleted or changed.\nList saved, not approved: ${file}`);
      return;
    }

    // --- checks before deleting ----------------------------------------------
    const list = parseList(readFileSync(arg("list"), "utf8"));
    if (!list.approved) throw new Stop("the list is not approved (its approved line does not say YES).");
    if (list.database !== conn.name) throw new Stop(`the list was made for "${list.database}", not "${conn.name}".`);
    if (!list.rows.length) throw new Stop("the list has no records in it.");

    const countIssues = countProblems(list.counts, counts);
    if (countIssues.length) throw new Stop(`counts changed since the list was made:\n  ${countIssues.join("\n  ")}`);

    const listed = Object.fromEntries(CLEANABLE.map((n) => [n, new Set(list.rows.filter((r) => r.collection === n).map((r) => r.id))])) as Record<Cleanable, Set<string>>;
    const now = new Map(CLEANABLE.flatMap((n) => docs[n].map((d) => [`${n}/${String(d._id)}`, d] as const)));
    const removing = new Set([...listed.leads, ...listed.customers, ...listed.projects, ...listed.servicerequests]);

    const problems: string[] = [];
    const targets = Object.fromEntries(CLEANABLE.map((n) => [n, [] as Doc[]])) as Record<Cleanable, Doc[]>;
    let keptSide = 0;
    for (const r of list.rows) {
      const d = now.get(`${r.collection}/${r.id}`);
      if (!d) problems.push(`${r.collection} ${r.id} is no longer there`);
      else if (d.createdAt instanceof Date && d.createdAt > list.listedAt) problems.push(`${r.collection} ${r.id} is newer than the list`);
      else if (isSide(r.collection)) {
        // Reading a notification changes it, so what matters is its subject.
        const about = subject(r.collection, d);
        if (!about) problems.push(`${r.collection} ${r.id} is not about a lead, customer, project or service request`);
        else if (removing.has(about) || !existing.has(about)) targets[r.collection].push(d);
        else keptSide += 1;
      } else if (print(d) !== r.fingerprint) problems.push(`${r.collection} ${r.id} changed after it was listed`);
      else targets[r.collection].push(d);
    }
    problems.push(
      ...dependencyProblems({
        leads: listed.leads,
        customers: listed.customers,
        projects: listed.projects,
        servicerequests: listed.servicerequests,
        allCustomers: docs.customers.map((c) => ({ id: String(c._id), convertedFromLead: c.convertedFromLead ? String(c.convertedFromLead) : null })),
        allProjects: docs.projects.map((p) => ({ id: String(p._id), customer: String(p.customer) })),
        allServiceRequests: docs.servicerequests.map((s) => ({ id: String(s._id), customer: String(s.customer) })),
      })
    );
    if (problems.length) throw new Stop(`the list no longer fits the database:\n  ${problems.join("\n  ")}`);

    // The backup must hold every record about to go.
    const dir = join(arg("backup"), conn.name);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Stop(`no backup of "${conn.name}" in ${arg("backup")}.`);
    const saved: Record<string, Set<string>> = {};
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".bson.gz"))) {
      const bytes = gunzipSync(readFileSync(join(dir, f)));
      const ids = new Set<string>();
      for (let at = 0; at < bytes.length; ) {
        const size = bytes.readInt32LE(at);
        ids.add(String(deserialize(bytes.subarray(at, at + size))._id));
        at += size;
      }
      saved[basename(f, ".bson.gz")] = ids;
    }
    const lacking = [...CLEANABLE, ...PROTECTED].filter((n) => counts[n] !== undefined && !saved[n]);
    if (lacking.length) throw new Stop(`the backup has no ${lacking.join(", ")}.`);
    const notSaved = CLEANABLE.flatMap((n) => targets[n].filter((d) => !saved[n]?.has(String(d._id))).map((d) => `${n} ${String(d._id)}`));
    if (notSaved.length) throw new Stop(`not in the backup, so take a fresh one first:\n  ${notSaved.join("\n  ")}`);

    const total = CLEANABLE.reduce((n, c) => n + targets[c].length, 0);
    console.log(`checks passed. Records to delete: ${total}, all of them in the backup.`);
    if (keptSide) console.log(`keeping ${keptSide} notification(s) or audit row(s) about records you kept.`);

    // --- delete, all or nothing ------------------------------------------------
    const guard = await protectedPrints();
    const session = conn.getClient().startSession();
    try {
      await session.withTransaction(async () => {
        for (const name of CLEANABLE) {
          if (!targets[name].length) continue;
          const res = await db.collection(name).bulkWrite(
            targets[name].map((d) => ({
              deleteOne: {
                // Id AND unchanged since the check a moment ago.
                filter: (name === "notifications" ? { _id: d._id, link: d.link }
                  : name === "auditlogs" ? { _id: d._id, recordId: d.recordId }
                  : { _id: d._id, updatedAt: d.updatedAt ?? null }) as never,
              },
            })),
            { session }
          );
          if (res.deletedCount !== targets[name].length) {
            throw new Stop(`${name}: a listed record changed during the run. Everything was put back; nothing was deleted.`);
          }
        }
      });
    } finally {
      await session.endSession();
    }

    // --- proof -----------------------------------------------------------------
    const after = await read();
    const guardAfter = await protectedPrints();
    let ok = true;
    const say = (label: string, value: boolean) => {
      ok &&= value;
      console.log(`${label}: ${value}`);
    };
    console.log("\ncollection          before  deleted   after   new since");
    let gone = true;
    let keptAll = true;
    for (const name of Object.keys(after.counts)) {
      const cut = new Set((targets[name as Cleanable] ?? []).map((d) => String(d._id)));
      const left = new Set(after.docs[name].map((d) => String(d._id)));
      const were = idsOf(name);
      for (const id of were) {
        if (cut.has(id) && left.has(id)) gone = false;
        if (!cut.has(id) && !left.has(id)) keptAll = false;
      }
      const fresh = [...left].filter((id) => !were.has(id)).length;
      console.log(`  ${name.padEnd(18)} ${String(were.size).padStart(5)}   ${String(cut.size).padStart(5)}   ${String(left.size).padStart(5)}   ${String(fresh).padStart(5)}`);
    }
    console.log("");
    say("every approved record is gone", gone);
    say("every other record is still there", keptAll);
    for (const name of PROTECTED) say(`${name} unchanged`, guard[name] === guardAfter[name]);
    console.log(ok ? "\nCLEANUP VERIFIED: true" : "\nCLEANUP VERIFIED: false — stop and check before doing anything else");
    if (!ok) process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  if (err instanceof Stop) console.error(`STOPPED, nothing was deleted: ${err.message}`);
  else printErrorSafely(err);
  process.exitCode = 2;
});
