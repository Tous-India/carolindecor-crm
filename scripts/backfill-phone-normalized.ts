import { config } from "dotenv";

// Honour an already-exported MONGODB_URI instead of letting .env.local win.
config({ path: ".env.local", override: false });

import { connectAndAnnounce, printErrorSafely } from "./announceDb";

/**
 * Fills phoneNormalized on leads and customers saved before it existed.
 *
 * Until this runs, those records are invisible to the duplicate check and to
 * mobile search (search has a fallback for plain stored numbers, the
 * duplicate check only for exact ten-digit ones). New and edited records get
 * the field from the model hook; this is for the rest.
 *
 * - Writes ONLY phoneNormalized. `phone` keeps what the user typed.
 * - Goes through the raw collection so updatedAt is not touched — a backfill
 *   should not make every record look freshly edited.
 * - Idempotent: records whose field is already correct are skipped.
 * - Prints masked numbers only.
 *
 *   npx tsx scripts/backfill-phone-normalized.ts --dry-run
 *   npx tsx scripts/backfill-phone-normalized.ts
 */
async function main() {
  const dryRun = process.argv.includes("--dry-run");

  const { mongoose } = await connectAndAnnounce(
    `backfill phoneNormalized ${dryRun ? "(DRY RUN — no writes)" : "(APPLY)"}`,
    // Read access when not writing: "write" lets Mongoose build indexes,
    // which would make a dry run change the database.
    { access: dryRun ? "read" : "write" }
  );

  const { Lead } = await import("@/models/Lead");
  const { Customer } = await import("@/models/Customer");
  const { normalisePhone, isValidIndianMobile, maskPhone } = await import("@/lib/phone");

  let failed = false;

  for (const [label, model] of [
    ["leads", Lead],
    ["customers", Customer],
  ] as const) {
    const docs = await model.collection
      .find({}, { projection: { phone: 1, phoneNormalized: 1 } })
      .toArray();

    const updates: { _id: unknown; value: string }[] = [];
    let empty = 0;
    let notMobile = 0;
    for (const d of docs) {
      // A lead from the tracking sheet with no mobile: both stay unset.
      if (!d.phone) {
        empty += 1;
        continue;
      }
      const value = normalisePhone(d.phone);
      if (!value) empty += 1;
      else if (!isValidIndianMobile(value)) notMobile += 1;
      if (d.phoneNormalized !== value) updates.push({ _id: d._id, value });
    }

    console.log(`\n=== ${label} ===`);
    console.log(`  total: ${docs.length}   already correct: ${docs.length - updates.length}   to write: ${updates.length}`);
    console.log(`  no digits at all: ${empty}   not a valid Indian mobile: ${notMobile}  (written anyway, as their digits)`);
    for (const u of updates.slice(0, 5)) {
      console.log(`    e.g. ${String(u._id)}  →  ${maskPhone(u.value)}`);
    }

    if (dryRun || updates.length === 0) continue;

    const res = await model.collection.bulkWrite(
      updates.map((u) => ({
        updateOne: {
          filter: { _id: u._id as never },
          update: { $set: { phoneNormalized: u.value } },
        },
      }))
    );
    console.log(`  written: ${res.modifiedCount}/${updates.length}`);

    // Verify from the database.
    const remaining = await model.collection.countDocuments({ phone: { $nin: [null, ""] }, phoneNormalized: { $exists: false } });
    console.log(`  still missing the field: ${remaining}`);
    if (remaining > 0) failed = true;
  }

  console.log(dryRun ? "\nDRY RUN — no writes performed." : "\nDone.");
  await mongoose.disconnect();
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  printErrorSafely(err);
  process.exit(1);
});
