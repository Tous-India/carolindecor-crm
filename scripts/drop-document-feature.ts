import { config } from "dotenv";
// Honour an already-exported MONGODB_URI (how this is run against a
// non-local database) instead of letting .env.local overwrite it.
config({ path: ".env.local", override: false });
import { connectAndAnnounce } from "./announceDb";

/**
 * Removes what the document feature left behind in the database.
 *
 * Three things outlive the code:
 *   - `documentChecklist` on every lead and customer. Mongoose stops writing
 *     it the moment the schema field goes, but stops reading it too, so the
 *     arrays sit there invisible and permanent.
 *   - `documents.upload` / `documents.delete` in users' permission arrays.
 *     sanitizePermissionKeys() filters unknown keys on read, so they are
 *     already inert — but they would reappear in an export and read as
 *     though the feature still existed.
 *   - The RolePermission role templates, same two keys.
 *
 * --dry-run reports the counts and writes nothing.
 *
 *   npx tsx scripts/drop-document-feature.ts --dry-run
 *   npx tsx scripts/drop-document-feature.ts
 */

const DRY_RUN = process.argv.includes("--dry-run");
const DEAD_KEYS = ["documents.upload", "documents.delete"];

async function main() {
  const { conn, mongoose } = await connectAndAnnounce(
    DRY_RUN ? "drop document feature (dry run)" : "drop document feature"
  );

  const leads = conn.collection("leads");
  const customers = conn.collection("customers");
  const users = conn.collection("users");
  const roles = conn.collection("rolepermissions");

  const hasField = { documentChecklist: { $exists: true } };
  const hasKeys = { permissions: { $in: DEAD_KEYS } };

  const counts = {
    leads: await leads.countDocuments(hasField),
    customers: await customers.countDocuments(hasField),
    users: await users.countDocuments(hasKeys),
    roleTemplates: await roles.countDocuments(hasKeys),
  };

  console.log("\nto clean:");
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k.padEnd(16)} ${v}`);

  if (DRY_RUN) {
    console.log("\n--dry-run: nothing written.");
    await mongoose.disconnect();
    return;
  }

  const r1 = await leads.updateMany(hasField, { $unset: { documentChecklist: "" } });
  const r2 = await customers.updateMany(hasField, { $unset: { documentChecklist: "" } });
  const r3 = await users.updateMany(hasKeys, // The driver's PullOperator type doesn't model `$in` against a string[]
// field, though the server handles it fine — this is the documented way to
// pull several values at once.
{ $pull: { permissions: { $in: DEAD_KEYS } } as never });
  const r4 = await roles.updateMany(hasKeys, // The driver's PullOperator type doesn't model `$in` against a string[]
// field, though the server handles it fine — this is the documented way to
// pull several values at once.
{ $pull: { permissions: { $in: DEAD_KEYS } } as never });

  console.log("\nmodified:");
  console.log(`  leads            ${r1.modifiedCount}/${counts.leads}`);
  console.log(`  customers        ${r2.modifiedCount}/${counts.customers}`);
  console.log(`  users            ${r3.modifiedCount}/${counts.users}`);
  console.log(`  roleTemplates    ${r4.modifiedCount}/${counts.roleTemplates}`);

  const left =
    (await leads.countDocuments(hasField)) +
    (await customers.countDocuments(hasField)) +
    (await users.countDocuments(hasKeys)) +
    (await roles.countDocuments(hasKeys));
  console.log(left === 0 ? "\nClean — nothing left." : `\n** ${left} documents still match — investigate. **`);

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
