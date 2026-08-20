import { config } from "dotenv";

// Honour an already-exported MONGODB_URI instead of letting .env.local win.
config({ path: ".env.local", override: false });

import { connectAndAnnounce } from "./announceDb";

/**
 * Moves permissions from roles onto individual users.
 *
 * The rule is that nobody's access changes at the moment of migration, so
 * each user receives their CURRENT ROLE ROW verbatim — not
 * DEFAULT_ROLE_PERMISSIONS. Those differ whenever an admin has customised a
 * template, and seeding from code defaults would silently hand people
 * permissions they didn't have (or take away ones they did).
 *
 * A role with no row at all falls back to the code defaults, matching what
 * loadRolePermissions() already does at runtime, and is reported as such.
 *
 * Idempotent: a user who already has a non-empty permissions array is left
 * alone unless --force is passed.
 *
 *   npx tsx scripts/migrate-user-permissions.ts --dry-run
 *   npx tsx scripts/migrate-user-permissions.ts
 */

const NEW_KEYS_SINCE_ROLE_MODEL = ["team.reset_password"] as const;

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const force = process.argv.includes("--force");

  const { mongoose } = await connectAndAnnounce(
    `migrate user permissions ${dryRun ? "(DRY RUN — no writes)" : "(APPLY)"}`
  );

  const { User } = await import("@/models/User");
  const { RolePermission } = await import("@/models/RolePermission");
  const { ROLES } = await import("@/lib/constants");
  const { DEFAULT_ROLE_PERMISSIONS, PERMISSION_KEYS, normalizePermissions } =
    await import("@/lib/permissions");

  // --- resolve the templates exactly as the runtime did -------------------
  const rows = await RolePermission.find({}, "role permissions").lean();
  const byRole = new Map(rows.map((r) => [String(r.role), r.permissions as string[]]));

  const template: Record<string, string[]> = {};
  const roleSource: Record<string, string> = {};
  for (const role of ROLES) {
    const raw = byRole.get(role);
    roleSource[role] = raw ? "database row" : "code defaults (no row)";
    template[role] = normalizePermissions(role, raw ?? DEFAULT_ROLE_PERMISSIONS[role]);
  }

  console.log("\n--- role templates being copied from ---");
  for (const role of ROLES) {
    console.log(`  ${role.padEnd(16)} ${String(template[role].length).padStart(2)} keys   (${roleSource[role]})`);
  }

  // Keys that exist in code but could not appear in any pre-existing row.
  const brandNew = NEW_KEYS_SINCE_ROLE_MODEL.filter((k) =>
    (PERMISSION_KEYS as readonly string[]).includes(k)
  );

  // --- plan ---------------------------------------------------------------
  const users = await User.find({}, "name email role status permissions").lean();
  console.log(`\n--- ${users.length} users ---`);

  type Plan = {
    id: string;
    email: string;
    role: string;
    before: string[];
    after: string[];
    skipped: boolean;
  };
  const plans: Plan[] = [];

  for (const u of users) {
    const before = ((u.permissions ?? []) as string[]).slice().sort();
    const alreadyMigrated = before.length > 0;

    const base = template[String(u.role)] ?? [];
    // Brand-new keys can't be in any old row. Admins get them so the feature
    // they gate is reachable at all; everyone else starts without.
    const extra = u.role === "admin" ? brandNew : [];
    const after = [...new Set([...base, ...extra])].sort();

    const skipped = alreadyMigrated && !force;
    plans.push({ id: String(u._id), email: String(u.email), role: String(u.role), before, after, skipped });

    const added = after.filter((k) => !before.includes(k));
    const removed = before.filter((k) => !after.includes(k));
    console.log(
      `  ${String(u.email).padEnd(34)} ${String(u.role).padEnd(16)} ${String(u.status ?? "-").padEnd(12)}` +
        `${before.length} -> ${skipped ? before.length + "  (already migrated, skipped)" : after.length}`
    );
    if (!skipped && (added.length || removed.length)) {
      if (added.length) console.log(`      + ${added.join(", ")}`);
      if (removed.length) console.log(`      - ${removed.join(", ")}`);
    }
  }

  if (brandNew.length) {
    console.log(
      `\n  note: ${brandNew.join(", ")} did not exist under the role model, so no` +
        `\n        existing row could contain it. Granted to admins only; grant it to` +
        `\n        anyone else deliberately.`
    );
  }

  if (dryRun) {
    console.log("\nDRY RUN — no writes performed.");
    await mongoose.disconnect();
    return;
  }

  // --- apply --------------------------------------------------------------
  let written = 0;
  for (const p of plans) {
    if (p.skipped) continue;
    await User.updateOne({ _id: p.id }, { $set: { permissions: p.after } });
    written++;
  }
  console.log(`\nApplied: ${written} users updated, ${plans.length - written} skipped.`);

  // --- prove access is unchanged -----------------------------------------
  // Compares only the keys that existed under the role model; the brand-new
  // ones have no "before" to be equal to.
  const comparable = (PERMISSION_KEYS as readonly string[]).filter(
    (k) => !brandNew.includes(k as (typeof brandNew)[number])
  );

  const after = await User.find({}, "email role permissions").lean();
  let drift = 0;
  console.log("\n--- verification: old role-based access vs new per-user access ---");
  for (const u of after) {
    const roleAccess = new Set(template[String(u.role)] ?? []);
    const userAccess = new Set((u.permissions ?? []) as string[]);
    const mismatched = comparable.filter((k) => roleAccess.has(k) !== userAccess.has(k));
    if (mismatched.length) {
      drift++;
      console.log(`  ${String(u.email).padEnd(34)} MISMATCH: ${mismatched.join(", ")}`);
    } else {
      console.log(`  ${String(u.email).padEnd(34)} identical (${comparable.filter((k) => userAccess.has(k)).length}/${comparable.length} keys)`);
    }
  }

  // --- the invariant the new model depends on -----------------------------
  const holders = await User.countDocuments({
    status: "active",
    permissions: "permissions.manage",
  });
  console.log(`\nactive users holding permissions.manage: ${holders}`);
  if (holders === 0) {
    console.log("** WARNING: nobody can manage permissions. Grant it before relying on this. **");
  }

  console.log(drift === 0 ? "\nNo access drift. Migration complete." : `\n** ${drift} users drifted — investigate. **`);

  await mongoose.disconnect();
  process.exit(drift === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
