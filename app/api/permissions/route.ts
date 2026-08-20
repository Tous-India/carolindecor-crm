import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { RolePermission } from "@/models/RolePermission";
import { getSessionUser } from "@/lib/session";
import { requirePermission, loadRolePermissions } from "@/lib/permissions.server";
import { ROLES, type Role } from "@/lib/constants";
import {
  ADMIN_LOCKED_PERMISSIONS,
  normalizePermissions,
  PERMISSION_KEYS,
} from "@/lib/permissions";

/** The current matrix, one entry per role. */
export async function GET() {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "permissions.manage");
  if (denied) return denied;

  const all = await loadRolePermissions();

  return NextResponse.json({
    matrix: ROLES.map((role) => ({ role, permissions: [...all[role]] })),
    keys: PERMISSION_KEYS,
    lockedForAdmin: ADMIN_LOCKED_PERMISSIONS,
  });
}

/**
 * Replaces one role's permission set.
 *
 * The Admin row can't be edited here at all. Two separate reasons: the UI
 * renders that column read-only, and losing permissions.manage would leave
 * nobody able to undo it. normalizePermissions would force the locked keys
 * back on anyway, but refusing outright gives a clearer error than silently
 * ignoring part of the payload.
 */
export async function PUT(request: NextRequest) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "permissions.manage");
  if (denied) return denied;

  const body = await request.json().catch(() => ({}));
  const role = body.role as Role;

  if (!ROLES.includes(role)) {
    return NextResponse.json({ error: "A valid role is required" }, { status: 400 });
  }
  if (role === "admin") {
    return NextResponse.json(
      { error: "Admin permissions cannot be changed." },
      { status: 400 }
    );
  }
  if (!Array.isArray(body.permissions)) {
    return NextResponse.json({ error: "permissions must be an array" }, { status: 400 });
  }

  // Drops anything that isn't a known key, so a crafted payload can't write
  // arbitrary strings into the array.
  const permissions = normalizePermissions(role, body.permissions);

  await connectDB();
  const updated = await RolePermission.findOneAndUpdate(
    { role },
    { $set: { permissions, updatedBy: user!.id } },
    { new: true, upsert: true }
  ).lean();

  return NextResponse.json({
    role,
    permissions: updated?.permissions ?? permissions,
  });
}
