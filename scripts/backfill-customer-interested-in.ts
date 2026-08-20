/**
 * One-time backfill: copy `interestedIn` from a lead onto the customer it was
 * converted into.
 *
 * Customer.interestedIn is new. Conversion copies it going forward, but every
 * customer converted before that has an empty array while its linked lead
 * still holds the values — so the field looks blank on exactly the records
 * where the answer is known.
 *
 * Only touches customers that have `convertedFromLead` set AND an empty own
 * value. A customer whose field was filled in by hand is never overwritten,
 * and a customer created directly (no lead) has nothing to copy.
 *
 * Dry run by default, per AGENTS.md — pass --confirm to write. Every id it
 * updates is collected and reported so the change can be traced.
 *
 *   npx tsx scripts/backfill-customer-interested-in.ts            # plan only
 *   npx tsx scripts/backfill-customer-interested-in.ts --confirm  # apply
 */
import { config } from "dotenv";
import { connectAndAnnounce } from "./announceDb";

config({ path: ".env.local", override: false });

type Doc = Record<string, unknown>;

const CONFIRM = process.argv.includes("--confirm");

async function main() {
  const { conn } = await connectAndAnnounce("backfill customer.interestedIn", {
    role: CONFIRM ? "WRITE (backfill)" : "READ-ONLY (dry run)",
  });

  const customers = conn.collection("customers") as unknown as {
    find: (q: object) => { toArray: () => Promise<Doc[]> };
    updateOne: (q: object, u: object) => Promise<{ modifiedCount?: number }>;
  };
  const leads = conn.collection("leads") as unknown as {
    find: (q: object) => { toArray: () => Promise<Doc[]> };
  };

  // Candidates: converted from a lead, and currently empty. `$in [null, []]`
  // covers both the missing field on old documents and the schema default.
  const candidates = await customers
    .find({
      convertedFromLead: { $ne: null },
      $or: [{ interestedIn: { $exists: false } }, { interestedIn: { $size: 0 } }],
    })
    .toArray();

  console.log(`\n  customers converted from a lead with an empty value: ${candidates.length}`);

  if (candidates.length === 0) {
    console.log("  nothing to do.");
    process.exit(0);
  }

  // One query for every source lead rather than a lookup per customer.
  const leadIds = candidates.map((c) => c.convertedFromLead);
  const sourceLeads = await leads.find({ _id: { $in: leadIds } }).toArray();
  const interestByLead = new Map(
    sourceLeads.map((l) => [String(l._id), (l.interestedIn as string[]) ?? []])
  );

  const toCopy: { id: string; name: string; values: string[] }[] = [];
  const nothingToCopy: { name: string; why: string }[] = [];

  for (const c of candidates) {
    const values = interestByLead.get(String(c.convertedFromLead));
    if (values === undefined) {
      nothingToCopy.push({ name: String(c.name), why: "linked lead no longer exists" });
    } else if (values.length === 0) {
      nothingToCopy.push({ name: String(c.name), why: "lead's own value is empty" });
    } else {
      toCopy.push({ id: String(c._id), name: String(c.name), values });
    }
  }

  console.log(`\n  would backfill : ${toCopy.length}`);
  for (const r of toCopy) console.log(`    ${r.name.padEnd(24)} <- ${r.values.join("; ")}`);
  console.log(`\n  nothing to copy: ${nothingToCopy.length}`);
  for (const r of nothingToCopy) console.log(`    ${r.name.padEnd(24)} (${r.why})`);

  if (!CONFIRM) {
    console.log("\n  No --confirm flag — nothing was written. Re-run with:");
    console.log("    npx tsx scripts/backfill-customer-interested-in.ts --confirm");
    process.exit(0);
  }

  let updated = 0;
  const updatedIds: string[] = [];
  for (const r of toCopy) {
    // Updated by exact _id, one at a time, so the reported count is the
    // number of documents actually changed rather than a matched count.
    const res = await customers.updateOne(
      { _id: (candidates.find((c) => String(c._id) === r.id) as Doc)._id },
      { $set: { interestedIn: r.values } }
    );
    if (res.modifiedCount) {
      updated++;
      updatedIds.push(r.id);
    }
  }

  console.log(`\n  backfilled ${updated}/${toCopy.length}`);
  console.log(`  ids: ${updatedIds.join(", ")}`);
  if (updated !== toCopy.length) {
    console.log("  WARNING: fewer documents changed than planned — re-run the dry run.");
  }
  process.exit(0);
}

main().catch((e) => {
  console.error("ERROR:", e.message);
  process.exit(1);
});
