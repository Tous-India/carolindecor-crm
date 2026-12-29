import { config } from "dotenv";

// Honour an already-exported MONGODB_URI instead of letting .env.local win.
config({ path: ".env.local", override: false });

import { connectAndAnnounce, printErrorSafely } from "./announceDb";

/**
 * Proposes and writes wonAt for leads that were won before it existed.
 *
 * A lead counts as won when its stage is Won OR it has been converted (see
 * lib/leadMetrics). For each such lead with no wonAt, the date comes from,
 * in order:
 *   1. its timeline — the last "Stage changed … to Won/Converted" entry;
 *   2. its linked customer's creation date, if converted.
 * A lead with neither is NOT guessed at: it is listed for a person to decide,
 * and left without a date.
 *
 * Raw collection writes, so updatedAt is untouched. Idempotent: leads that
 * already have wonAt are skipped. Names are printed, phone numbers are not.
 *
 *   npx tsx scripts/backfill-won-at.ts --dry-run
 *   npx tsx scripts/backfill-won-at.ts
 */
async function main() {
  const dryRun = process.argv.includes("--dry-run");

  const { mongoose } = await connectAndAnnounce(
    `backfill wonAt ${dryRun ? "(DRY RUN — no writes)" : "(APPLY)"}`,
    // Read access when not writing: "write" lets Mongoose build indexes,
    // which would make a dry run change the database.
    { access: dryRun ? "read" : "write" }
  );

  const { Lead } = await import("@/models/Lead");
  const { Customer } = await import("@/models/Customer");
  const { lastWonEntryDate } = await import("@/lib/leadStage");

  const customers = await Customer.collection
    .find({ convertedFromLead: { $ne: null } }, { projection: { convertedFromLead: 1, createdAt: 1 } })
    .toArray();
  const customerByLead = new Map(customers.map((c) => [String(c.convertedFromLead), c]));

  const leads = await Lead.collection
    .find(
      {
        $and: [
          { $or: [{ wonAt: null }, { wonAt: { $exists: false } }] },
          {
            $or: [
              { stage: "Won" },
              { _id: { $in: customers.map((c) => c.convertedFromLead) } },
            ],
          },
        ],
      },
      { projection: { name: 1, stage: 1, activityLog: 1, createdAt: 1 } }
    )
    .toArray();

  const fromTimeline: { _id: unknown; name: string; date: Date }[] = [];
  const fromCustomer: { _id: unknown; name: string; date: Date }[] = [];
  const undecided: { _id: unknown; name: string; stage: string }[] = [];

  for (const lead of leads) {
    const timeline = lastWonEntryDate(lead.activityLog);
    const customer = customerByLead.get(String(lead._id));
    if (timeline) fromTimeline.push({ _id: lead._id, name: lead.name, date: timeline });
    else if (customer?.createdAt) fromCustomer.push({ _id: lead._id, name: lead.name, date: customer.createdAt });
    else undecided.push({ _id: lead._id, name: lead.name, stage: lead.stage });
  }

  const fmt = (d: Date) => new Date(d).toISOString().slice(0, 10);
  console.log(`\nwon leads missing wonAt: ${leads.length}`);
  console.log(`  from timeline:          ${fromTimeline.length}`);
  for (const r of fromTimeline) console.log(`    ${String(r._id)}  ${fmt(r.date)}  ${r.name}`);
  console.log(`  from customer created:  ${fromCustomer.length}`);
  for (const r of fromCustomer) console.log(`    ${String(r._id)}  ${fmt(r.date)}  ${r.name}`);
  console.log(`  NO DATE FOUND — for you to decide: ${undecided.length}`);
  for (const r of undecided) console.log(`    ${String(r._id)}  stage=${r.stage}  ${r.name}`);

  if (dryRun) {
    console.log("\nDRY RUN — no writes performed.");
    await mongoose.disconnect();
    return;
  }

  const writes = [...fromTimeline, ...fromCustomer];
  if (writes.length) {
    const res = await Lead.collection.bulkWrite(
      writes.map((w) => ({
        updateOne: {
          // Re-checks the field is still empty, so a lead won in the app
          // between the dry run and now keeps its real date.
          filter: { _id: w._id as never, $or: [{ wonAt: null }, { wonAt: { $exists: false } }] },
          update: { $set: { wonAt: w.date } },
        },
      }))
    );
    console.log(`\nwritten: ${res.modifiedCount}/${writes.length}`);
  } else {
    console.log("\nNothing to write.");
  }
  console.log(`left without a date (listed above): ${undecided.length}`);

  await mongoose.disconnect();
}

main().catch((err) => {
  printErrorSafely(err);
  process.exit(1);
});
