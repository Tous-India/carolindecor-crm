import { config } from "dotenv";

// Honour an already-exported MONGODB_URI instead of letting .env.local win.
config({ path: ".env.local", override: false });

import { connectAndAnnounce, printErrorSafely } from "./announceDb";
import type { Role } from "@/lib/constants";

/**
 * Grants permission keys that were added after users already existed.
 *
 * Permissions live on each user (and on each role TEMPLATE that invites copy
 * from). A key added in code reaches neither by itself: seedRolePermissions()
 * only creates missing template rows, and nothing touches existing users. So
 * without this, not even the Admin would see a feature gated on a new key.
 *
 * Grants by role, per the table below:
 *   - every user whose role is listed gets the key (added, never replaced —
 *     other permissions, including per-person customisations, are untouched);
 *   - the RolePermission template row for each listed role gets it too, so
 *     members invited later start with it.
 *
 * Idempotent: anyone who already holds a key is skipped.
 *
 *   npx tsx scripts/grant-new-permissions.ts --dry-run
 *   npx tsx scripts/grant-new-permissions.ts
 *   npx tsx scripts/grant-new-permissions.ts --keys=reports.view --dry-run
 *
 * Payments go to Admin only until the owner decides about other roles.
 */
const GRANTS: Record<string, Role[]> = {
  "reports.view": ["admin", "manager"],
  "payments.view": ["admin"],
  "payments.manage": ["admin"],
};

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const keysArg = process.argv.find((a) => a.startsWith("--keys="));
  const onlyKeys = keysArg ? keysArg.slice("--keys=".length).split(",").filter(Boolean) : null;

  const { mongoose } = await connectAndAnnounce(
    `grant new permissions ${dryRun ? "(DRY RUN — no writes)" : "(APPLY)"}`,
    // Read access when not writing: "write" lets Mongoose build indexes,
    // which would make a dry run change the database.
    { access: dryRun ? "read" : "write" }
  );

  const { User } = await import("@/models/User");
  const { RolePermission } = await import("@/models/RolePermission");
  const { PERMISSION_KEYS } = await import("@/lib/permissions");

  const grants = Object.entries(GRANTS).filter(([key]) => !onlyKeys || onlyKeys.includes(key));
  for (const [key] of grants) {
    if (!(PERMISSION_KEYS as readonly string[]).includes(key)) {
      throw new Error(`"${key}" is not a permission key in lib/permissions.ts — refusing to write it.`);
    }
  }
  if (grants.length === 0) {
    console.log("No matching keys to grant.");
    await mongoose.disconnect();
    return;
  }

  let userWrites = 0;
  let templateWrites = 0;

  for (const [key, roles] of grants) {
    console.log(`\n=== ${key}  →  roles: ${roles.join(", ")} ===`);

    // --- users -------------------------------------------------------------
    const users = await User.find({ role: { $in: roles } }, "email role status permissions")
      .sort({ role: 1, email: 1 })
      .lean();
    const missing = users.filter((u) => !((u.permissions ?? []) as string[]).includes(key));

    console.log(`  users with these roles: ${users.length}   already have it: ${users.length - missing.length}   to grant: ${missing.length}`);
    for (const u of missing) {
      console.log(`    + ${String(u.email).padEnd(36)} ${String(u.role).padEnd(16)} ${u.status ?? "-"}`);
    }

    // --- role templates ----------------------------------------------------
    const rows = await RolePermission.find({ role: { $in: roles } }, "role permissions").lean();
    const rowRoles = new Set(rows.map((r) => String(r.role)));
    const templatesMissing = rows.filter((r) => !((r.permissions ?? []) as string[]).includes(key));
    const noRow = roles.filter((r) => !rowRoles.has(r));

    console.log(`  role templates to update: ${templatesMissing.map((r) => r.role).join(", ") || "none"}`);
    if (noRow.length) {
      console.log(
        `  roles with no template row (they fall back to code defaults, which already include it): ${noRow.join(", ")}`
      );
    }

    if (dryRun) continue;

    if (missing.length) {
      const res = await User.updateMany(
        { _id: { $in: missing.map((u) => u._id) } },
        { $addToSet: { permissions: key } }
      );
      userWrites += res.modifiedCount;
    }
    if (templatesMissing.length) {
      const res = await RolePermission.updateMany(
        { _id: { $in: templatesMissing.map((r) => r._id) } },
        { $addToSet: { permissions: key } }
      );
      templateWrites += res.modifiedCount;
    }
  }

  if (dryRun) {
    console.log("\nDRY RUN — no writes performed.");
  } else {
    console.log(`\nApplied: ${userWrites} user updates, ${templateWrites} template updates.`);
    // Verify from the database rather than trusting the counts.
    for (const [key, roles] of grants) {
      const stillMissing = await User.countDocuments({ role: { $in: roles }, permissions: { $ne: key } });
      console.log(`  ${key}: users in [${roles.join(", ")}] still without it: ${stillMissing}`);
    }
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  printErrorSafely(err);
  process.exit(1);
});
