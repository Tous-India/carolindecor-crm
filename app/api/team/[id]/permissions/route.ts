import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { getSessionUser } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { sanitizePermissionKeys } from "@/lib/permissions";
import { assertAdminRoleSurvives, assertPermissionsManageSurvives, MANAGE_KEY, withAdminLock } from "@/lib/teamGuards";
import { recordAudit } from "@/lib/audit";

/**
 * Replace one member's permission set.
 *
 * Writes the array wholesale rather than patching individual keys: the UI
 * sends the complete post-edit state, so a concurrent edit loses cleanly
 * instead of interleaving into a set nobody chose.
 *
 * Takes effect on the caller's next request — the NextAuth jwt callback
 * re-reads the user document every time, so no re-login is needed.
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "permissions.manage");
  if (denied) return denied;

  const { id } = await params;
  await connectDB();

  const target = await User.findById(id, "email role permissions status");
  if (!target) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const body = await request.json();
  const next = sanitizePermissionKeys(body.permissions);
  const before = sanitizePermissionKeys(target.permissions);

  const guard = await withAdminLock(async (session) => {
    const refused =
      (await assertPermissionsManageSurvives({
        targetUserId: id,
        actingUserId: user!.id,
        targetWillHoldManage: next.includes(MANAGE_KEY) && target.status === "active",
        action: "revoke",
        session,
      })) ??
      (next.includes(MANAGE_KEY)
        ? null
        : await assertAdminRoleSurvives(target, "take the permission to manage permissions from", session));
    if (!refused) await User.updateOne({ _id: id }, { $set: { permissions: next } }, { session });
    return refused;
  });
  if (guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const added = next.filter((k) => !before.includes(k));
  const removed = before.filter((k) => !next.includes(k));
  if (added.length || removed.length) {
    await recordAudit({
      action: "permissions_changed",
      actor: { id: user!.id, email: user!.email ?? "" },
      target: { id, email: String(target.email) },
      detail: [
        added.length ? `+${added.join(", ")}` : "",
        removed.length ? `-${removed.join(", ")}` : "",
      ]
        .filter(Boolean)
        .join("  "),
    });
  }

  const member = await User.findById(id, "name email role status permissions").lean();
  return NextResponse.json({ member });
}
