import { config } from "dotenv";
// Honour an already-exported MONGODB_URI (how this is run against a
// non-local database) instead of letting .env.local overwrite it.
config({ path: ".env.local", override: false });
import { connectAndAnnounce } from "./announceDb";

/**
 * Writes the default permission matrix for any role that doesn't have a row
 * yet. Safe to re-run: existing rows are never overwritten, so an admin's
 * customisations survive a redeploy.
 */
async function main() {
  const { mongoose } = await connectAndAnnounce("seed role permissions");
  const { seedRolePermissions } = await import("@/lib/seedRolePermissions");
  const { RolePermission } = await import("@/models/RolePermission");

  const created = await seedRolePermissions();

  if (created.length) {
    console.log(`Seeded defaults for: ${created.join(", ")}`);
  } else {
    console.log("All roles already have a permission row — nothing to seed.");
  }

  const rows = await RolePermission.find({}, "role permissions").sort({ role: 1 }).lean();
  for (const row of rows) {
    console.log(`  ${row.role.padEnd(16)} ${row.permissions.length} permissions`);
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
