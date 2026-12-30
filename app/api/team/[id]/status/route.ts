import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { getSessionUser } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { assertAdminRoleSurvives, assertPermissionsManageSurvives, withAdminLock } from "@/lib/teamGuards";
import { recordAudit } from "@/lib/audit";

/**
 * Deactivate or reactivate a member.
 *
 * Deactivation is not deletion: they keep owning every record. What it takes
 * away is sign-in (rejected in authorize(), and any live session is emptied
 * by the jwt callback on its next request) and eligibility to receive new
 * work (they drop out of owner and reassign lists).
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  // Deactivating is as consequential as removing, so it takes the same key.
  const denied = await requirePermission(user, "team.remove");
  if (denied) return denied;

  const { id } = await params;
  await connectDB();

  const body = await request.json();
  const status = body.status;
  if (status !== "active" && status !== "deactivated") {
    return NextResponse.json({ error: "status must be active or deactivated" }, { status: 400 });
  }

  if (id === user!.id && status === "deactivated") {
    return NextResponse.json({ error: "You can't deactivate yourself." }, { status: 400 });
  }

  const target = await User.findById(id, "email role status permissions");
  if (!target) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (status === "deactivated") {
    const guard = await withAdminLock(async (session) => {
      const refused =
        (await assertPermissionsManageSurvives({
          targetUserId: id,
          actingUserId: user!.id,
          // A deactivated holder doesn't count — they can't sign in to use it.
          targetWillHoldManage: false,
          action: "deactivate",
          session,
        })) ?? (await assertAdminRoleSurvives(target, "deactivate", session));
      if (!refused) await User.updateOne({ _id: id }, { $set: { status } }, { session });
      return refused;
    });
    if (guard) return NextResponse.json({ error: guard.error }, { status: guard.status });
  } else {
    await User.updateOne({ _id: id }, { $set: { status } });
  }

  await recordAudit({
    action: status === "deactivated" ? "user_deactivated" : "user_reactivated",
    actor: { id: user!.id, email: user!.email ?? "" },
    target: { id, email: String(target.email) },
  });

  const member = await User.findById(id, "name email role status permissions").lean();
  return NextResponse.json({ member });
}
