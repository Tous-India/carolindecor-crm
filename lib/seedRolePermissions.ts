import { connectDB } from "@/lib/db";
import { RolePermission } from "@/models/RolePermission";
import { ROLES, type Role } from "@/lib/constants";
import { DEFAULT_ROLE_PERMISSIONS, normalizePermissions } from "@/lib/permissions";

/**
 * Writes the default matrix for any role that has no row yet. Idempotent —
 * existing rows are left alone, so re-running never overwrites an admin's
 * customisations.
 *
 * Deliberately does NOT import `server-only`: that specifier is aliased by
 * Next at compile time and can't resolve from `tsx scripts/...`, and this
 * needs to run from the seed script.
 */
export async function seedRolePermissions(): Promise<Role[]> {
  await connectDB();
  const existing = await RolePermission.find({}, "role").lean();
  const have = new Set(existing.map((r) => r.role));

  const created: Role[] = [];
  for (const role of ROLES) {
    if (have.has(role)) continue;
    await RolePermission.create({
      role,
      permissions: normalizePermissions(role, DEFAULT_ROLE_PERMISSIONS[role]),
    });
    created.push(role);
  }
  return created;
}
