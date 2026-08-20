import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { getSessionUser } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { recordAudit } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";

/**
 * Set another member's password.
 *
 * This is the most dangerous action in the app: whoever uses it can then sign
 * in as that person. Three things make it accountable rather than silent —
 *
 *  - the acting admin re-enters THEIR OWN password, so a walked-away session
 *    can't be used to take over an account;
 *  - an audit row is written, and a failure to write it fails the request
 *    (an unobservable reset is worse than a failed one);
 *  - the affected user is notified in-app that it happened.
 *
 * `requireChange` (default on) sets mustChangePassword, making the admin's
 * chosen password a one-time handover rather than a credential they keep
 * knowing.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "team.reset_password");
  if (denied) return denied;

  const { id } = await params;

  // Settings owns changing your own password, and it asks for the current
  // one. Allowing it here would let this route bypass that check.
  if (id === user!.id) {
    return NextResponse.json(
      { error: "Use Settings to change your own password." },
      { status: 400 }
    );
  }

  await connectDB();

  const body = await request.json();
  const newPassword = String(body.newPassword ?? "");
  const currentPassword = String(body.currentPassword ?? "");
  const requireChange = body.requireChange !== false;

  if (newPassword.length < 8) {
    return NextResponse.json(
      { error: "New password must be at least 8 characters." },
      { status: 400 }
    );
  }

  // Re-authenticate the actor, not the target.
  const actor = await User.findById(user!.id, "passwordHash email");
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const ok = await bcrypt.compare(currentPassword, actor.passwordHash);
  if (!ok) {
    return NextResponse.json({ error: "Your password is incorrect." }, { status: 403 });
  }

  const target = await User.findById(id, "email name");
  if (!target) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const passwordHash = await bcrypt.hash(newPassword, 10);

  // Audited BEFORE the change lands: if the log write fails, the password is
  // never altered, so there can be no unrecorded reset.
  await recordAudit({
    action: "password_reset_by_admin",
    actor: { id: user!.id, email: String(actor.email) },
    target: { id, email: String(target.email) },
    detail: requireChange
      ? "must change password on next login"
      : "password set without forced change",
  });

  await User.updateOne(
    { _id: id },
    {
      $set: {
        passwordHash,
        mustChangePassword: requireChange,
        // A pending invite that gets a password set is now a usable account.
        ...(requireChange ? {} : {}),
        // Any outstanding self-service reset link must stop working.
        resetToken: null,
        resetTokenExpiry: null,
      },
    }
  );

  await createNotification({
    recipient: id,
    type: "password_reset_by_admin",
    title: "Your password was changed",
    body: `${user!.name ?? actor.email} set a new password for your account.${
      requireChange ? " You'll be asked to choose a new one when you sign in." : ""
    }`,
    link: "/settings?tab=password",
    // Deliberately not passed as createdBy: that field suppresses
    // self-notifications, and this must reach the target no matter what.
  });

  return NextResponse.json({ ok: true });
}
