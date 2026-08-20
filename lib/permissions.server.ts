import "server-only";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { RolePermission } from "@/models/RolePermission";
import { ROLES, type Role } from "@/lib/constants";
import {
  DEFAULT_ROLE_PERMISSIONS,
  normalizePermissions,
  sanitizePermissionKeys,
  type PermissionKey,
} from "@/lib/permissions";

type SessionUser = { id: string; role: string; permissions?: readonly string[] };

/**
 * Reads the role TEMPLATES — the starting permission set an invite gets and
 * what "reset to defaults" restores. These no longer decide live access;
 * a user's own `permissions` array does.
 */
export async function loadRolePermissions(): Promise<Record<Role, Set<PermissionKey>>> {
  await connectDB();
  const rows = await RolePermission.find({}, "role permissions").lean();

  const byRole = new Map(rows.map((r) => [r.role as Role, r.permissions]));

  const result = {} as Record<Role, Set<PermissionKey>>;
  for (const role of ROLES) {
    // A role with no row yet falls back to its defaults rather than to
    // "no access", so an unseeded database degrades to the intended
    // baseline instead of locking everyone out.
    const raw = byRole.get(role) ?? DEFAULT_ROLE_PERMISSIONS[role];
    // normalize on read as well as write, so a hand-edited row can't strip
    // an Admin's locked permissions.
    result[role] = new Set(normalizePermissions(role, raw));
  }
  return result;
}

/**
 * The permissions a user actually holds.
 *
 * Permissions live on the user document now, and the NextAuth jwt callback
 * already re-reads that document on every request — so they arrive on the
 * session and this needs no query at all. That re-read is also what makes a
 * revoked permission bite on the very next request with no re-login: nothing
 * is cached across requests, and the value can't be forged because the JWT
 * is signed.
 *
 * The WeakMap request-memo that used to live here is gone with the query it
 * existed to dedupe.
 */
export function getUserPermissions(user: SessionUser): Set<PermissionKey> {
  return new Set(sanitizePermissionKeys(user.permissions));
}

/** Does this user currently hold `key`? */
export async function hasPermission(
  user: SessionUser | null | undefined,
  key: PermissionKey
): Promise<boolean> {
  if (!user) return false;
  return getUserPermissions(user).has(key);
}

/** True when the user holds at least one of the given keys. */
export async function hasAnyPermission(
  user: SessionUser | null | undefined,
  keys: PermissionKey[]
): Promise<boolean> {
  if (!user) return false;
  const permissions = getUserPermissions(user);
  return keys.some((k) => permissions.has(k));
}

/**
 * Guard for route handlers. Returns a response to return early, or null when
 * the user is allowed:
 *
 *   const denied = await requirePermission(user, "leads.delete");
 *   if (denied) return denied;
 *
 * Keeping 401-vs-403 in one place means an unauthenticated caller never gets
 * a 403 that implies the route exists for them.
 */
export async function requirePermission(
  user: SessionUser | null | undefined,
  key: PermissionKey
): Promise<NextResponse | null> {
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (await hasPermission(user, key)) return null;
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

/** requirePermission, satisfied by any one of the keys. */
export async function requireAnyPermission(
  user: SessionUser | null | undefined,
  keys: PermissionKey[]
): Promise<NextResponse | null> {
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (await hasAnyPermission(user, keys)) return null;
  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}

// seedRolePermissions lives in lib/seedRolePermissions.ts rather than here:
// this module imports `server-only`, which Next aliases at compile time and
// which therefore cannot resolve from a plain `tsx` script. Keeping the seed
// in a script-importable module avoids duplicating the logic.
export { seedRolePermissions } from "@/lib/seedRolePermissions";
