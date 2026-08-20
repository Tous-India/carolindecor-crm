import { config } from "dotenv";

// Honour an already-exported MONGODB_URI instead of letting .env.local win.
config({ path: ".env.local", override: false });

import { connectAndAnnounce } from "./announceDb";

/**
 * Renames the lead stage "Converted" to "Won".
 *
 * The stage is stored per lead, so changing STAGES only affects new writes —
 * existing leads keep the old value, which is no longer in the enum and would
 * fail validation on the next save of that document.
 *
 * Label change only. Nothing else about the lead is touched, and in
 * particular the Customer records created by past conversions are left
 * exactly as they are: they link back via `convertedFromLead`, which this
 * doesn't read or write. A lead that was genuinely converted keeps its
 * linked customer and still shows the "view linked customer" action.
 *
 *   npx tsx scripts/migrate-converted-to-won.ts --dry-run
 *   npx tsx scripts/migrate-converted-to-won.ts
 */

const FROM = "Converted";
const TO = "Won";

async function main() {
  const dryRun = process.argv.includes("--dry-run");

  const { conn, mongoose } = await connectAndAnnounce(
    `rename lead stage ${FROM} -> ${TO} ${dryRun ? "(DRY RUN — no writes)" : "(APPLY)"}`
  );

  const { Lead } = await import("@/models/Lead");
  const leads = conn.collection(Lead.collection.name);
  const customers = conn.collection("customers");

  const before = await leads.countDocuments({ stage: FROM });
  const alreadyWon = await leads.countDocuments({ stage: TO });
  console.log(`\n--- before ---`);
  console.log(`  leads at "${FROM}" : ${before}`);
  console.log(`  leads at "${TO}"       : ${alreadyWon}`);

  const affected = await leads.find({ stage: FROM }, { projection: { name: 1 } }).toArray();
  if (affected.length) {
    console.log(`\n--- leads to rename ---`);
    for (const l of affected) {
      const linked = await customers.countDocuments({ convertedFromLead: l._id });
      console.log(
        `  ${String(l.name ?? "(unnamed)").padEnd(30)} ${FROM} -> ${TO}` +
          `${linked ? `   (has ${linked} linked customer — left untouched)` : ""}`
      );
    }
  } else {
    console.log(`\nNothing to rename.`);
  }

  if (dryRun) {
    console.log("\nDRY RUN — no writes performed.");
    await mongoose.disconnect();
    return;
  }

  const res = await leads.updateMany({ stage: FROM }, { $set: { stage: TO } });
  console.log(`\nApplied: ${res.modifiedCount} leads renamed.`);

  const leftover = await leads.countDocuments({ stage: FROM });
  const now = await leads.countDocuments({ stage: TO });
  console.log(`\n--- after ---`);
  console.log(`  leads at "${FROM}" : ${leftover}`);
  console.log(`  leads at "${TO}"       : ${now}`);

  // The linked customers must be exactly as they were.
  const stillLinked = await customers.countDocuments({ convertedFromLead: { $ne: null } });
  console.log(`  customers still linked to a lead: ${stillLinked}`);

  console.log(leftover === 0 ? "\nRename complete." : `\n** ${leftover} leads still at "${FROM}". **`);
  await mongoose.disconnect();
  process.exit(leftover === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
