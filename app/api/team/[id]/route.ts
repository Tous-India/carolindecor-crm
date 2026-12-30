import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import mongoose, { type ClientSession } from "mongoose";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import { getSessionUser } from "@/lib/session";
import { ROLES, UNASSIGNED_OWNER } from "@/lib/constants";
import { requirePermission } from "@/lib/permissions.server";
import { loadRolePermissions } from "@/lib/permissions.server";
import {
  assertAdminRoleSurvives,
  assertPermissionsManageSurvives,
  MANAGE_KEY,
  withAdminLock,
  type GuardFailure,
} from "@/lib/teamGuards";
import { recordAudit } from "@/lib/audit";
import { adminIds, createNotifications } from "@/lib/notifications";

/**
 * Edit a member's name, role and/or sign-in email.
 *
 * Roles are templates now, so changing one does NOT change access on its own.
 * The caller may pass `resetPermissions: true` to also apply the new role's
 * template — that is the only thing that touches their permissions, and it
 * still has to clear the lockout guard.
 *
 * The email needs permissions.manage on top: whoever sets it can then reset
 * the password by email, and so sign in as that person. Changing it ends the
 * member's sessions and any reset link already sent. Changing your own also
 * needs your password, because a mistake would lock you out.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "team.edit_role");
  if (denied) return denied;

  const { id } = await params;
  await connectDB();

  const body = await request.json();
  if (body.role && !ROLES.includes(body.role)) {
    return NextResponse.json({ error: "Invalid role" }, { status: 400 });
  }

  const target = await User.findById(id, "name role status permissions email passwordHash");
  if (!target) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const update: Record<string, unknown> = {};

  if (typeof body.name === "string") {
    const name = body.name.trim();
    if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });
    update.name = name;
  }

  if (body.role && body.role !== target.role) {
    if (id === user!.id) {
      return NextResponse.json({ error: "You can't change your own role. Ask another Admin." }, { status: 400 });
    }
    update.role = body.role;
  }

  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : target.email;
  const emailChanged = email !== target.email;
  if (emailChanged) {
    const notAllowed = await requirePermission(user, MANAGE_KEY);
    if (notAllowed) return notAllowed;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }
    if (await User.exists({ email, _id: { $ne: id } })) return emailTaken();
    if (id === user!.id) {
      const password = typeof body.currentPassword === "string" ? body.currentPassword : "";
      if (!password || !(await bcrypt.compare(password, target.passwordHash))) {
        return NextResponse.json({ error: "Enter your current password to change your own email." }, { status: 400 });
      }
    }
    update.email = email;
    update.$inc = { sessionVersion: 1 };
    update.$unset = { resetToken: 1, resetTokenExpiry: 1 };
  }

  // Only an explicit opt-in rewrites permissions. A role change on its own is
  // a label change — the whole point of templates.
  if (body.resetPermissions && body.role) {
    const templates = await loadRolePermissions();
    update.permissions = [...(templates[body.role as keyof typeof templates] ?? [])];
  }

  const nextPermissions = update.permissions as string[] | undefined;
  const lockoutGuard = async (session: ClientSession): Promise<GuardFailure | null> =>
    (update.role ? await assertAdminRoleSurvives(target, "change the role of", session) : null) ??
    (nextPermissions
      ? await assertPermissionsManageSurvives({
          targetUserId: id,
          actingUserId: user!.id,
          targetWillHoldManage: nextPermissions.includes(MANAGE_KEY),
          action: "remove",
          session,
        })
      : null);

  let member;
  try {
    const guarded = !!update.role || !!nextPermissions;
    const save = async (session: ClientSession) => {
      const guard = guarded ? await lockoutGuard(session) : null;
      if (guard) return guard;
      const saved = await User.findOneAndUpdate(
        // The email as it was read, so two changes at once can't both win.
        { _id: id, email: target.email },
        update,
        { session, returnDocument: "after", projection: "name email role status permissions" }
      );
      if (saved && emailChanged) {
        await recordAudit(
          {
            action: "member_email_changed",
            actor: { id: user!.id, email: user!.email ?? "" },
            target: { id, email },
            detail: `Sign-in email of ${target.name} changed from ${target.email} to ${email}.`,
          },
          session
        );
      }
      return saved;
    };
    const result = await (guarded ? withAdminLock(save) : mongoose.connection.transaction(save));
    if (result && "error" in result) {
      return NextResponse.json({ error: result.error }, { status: (result as GuardFailure).status });
    }
    member = result;
  } catch (err) {
    // Someone took the address between the check above and the save.
    if ((err as { code?: number }).code === 11000) return emailTaken();
    throw err;
  }
  if (!member) {
    return NextResponse.json({ error: "Someone else just changed this member. Reload and try again." }, { status: 409 });
  }

  return NextResponse.json({ member });
}

const emailTaken = () =>
  NextResponse.json({ error: "Another member already uses this email." }, { status: 409 });

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await requirePermission(user, "team.remove");
  if (denied) return denied;

  const { id } = await params;
  if (id === user.id) {
    return NextResponse.json({ error: "Cannot remove yourself" }, { status: 400 });
  }

  await connectDB();

  const target = await User.findById(id, "name email role permissions status");
  if (!target) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Removing a user removes whatever they hold. The old guard counted admins
  // by role, which no longer says anything about who can manage permissions.
  //
  // This one still BLOCKS — unlike the ownership guard below it, losing the
  // last permissions.manage holder can't be undone by an admin afterwards,
  // because there would be no admin able to.
  // Owning records no longer blocks removal. The records are unassigned and
  // left for an admin to pick up: refusing to remove a departed member until
  // someone hand-reassigns their whole book meant the account stayed live,
  // which is the worse outcome for something usually done because access
  // needs revoking.
  //
  // One updateMany per collection, not a loop — the count of owned records is
  // unbounded and per-record writes would make removal slower the longer
  // someone worked here.
  const outcome = await withAdminLock(async (session) => {
    const guard =
      (await assertPermissionsManageSurvives({
        targetUserId: id,
        actingUserId: user.id,
        targetWillHoldManage: false,
        action: "remove",
        session,
      })) ?? (await assertAdminRoleSurvives(target, "remove", session));
    if (guard) return { guard };
    // One after another: a transaction can't run two at once.
    const leads = await Lead.updateMany({ owner: id }, { $set: { owner: null } }, { session });
    const customers = await Customer.updateMany({ owner: id }, { $set: { owner: null } }, { session });
    await User.deleteOne({ _id: id }, { session });
    return { leads: leads.modifiedCount ?? 0, customers: customers.modifiedCount ?? 0 };
  });
  if (outcome.guard) return NextResponse.json({ error: outcome.guard.error }, { status: outcome.guard.status });
  const { leads: unassignedLeads, customers: unassignedCustomers } = outcome;

  // Only the non-zero halves. Printing both gave "0 leads and 3 customers",
  // which announces a zero nobody needs and reads as a bug.
  const summaryParts: string[] = [];
  if (unassignedLeads) {
    summaryParts.push(`${unassignedLeads} lead${unassignedLeads === 1 ? "" : "s"}`);
  }
  if (unassignedCustomers) {
    summaryParts.push(`${unassignedCustomers} customer${unassignedCustomers === 1 ? "" : "s"}`);
  }
  const summary = summaryParts.join(" and ");

  // The audit row keeps the full, explicit figures — a log should record the
  // zero rather than leave you wondering whether it was checked.
  const auditSummary = `${unassignedLeads} lead${unassignedLeads === 1 ? "" : "s"} and ${unassignedCustomers} customer${unassignedCustomers === 1 ? "" : "s"}`;

  // Recorded before notifying: the audit row is the durable trace, and it
  // should exist even if the notification fan-out fails.
  await recordAudit({
    action: "user_removed",
    actor: { id: user.id, email: (user as { email?: string }).email ?? "" },
    target: { id, email: String(target.email) },
    detail: `Removed ${target.name}. Unassigned ${auditSummary}.`,
  });

  // Unassigned records match no Sales Executive's scope filter, so without
  // this they would simply vanish from every working list until someone
  // happened to look. Admins are the only people who can see them.
  if (unassignedLeads > 0 || unassignedCustomers > 0) {
    await createNotifications(await adminIds(), {
      type: "records_unassigned",
      title: "Records need reassigning",
      body: `${summary} ${unassignedLeads + unassignedCustomers === 1 ? "is" : "are"} unassigned after removing ${target.name}.`,
      // Whichever list actually has records — a fixed /leads link landed on
      // an empty page whenever only customers were orphaned.
      link: `/${unassignedLeads ? "leads" : "customers"}?owner=${UNASSIGNED_OWNER}`,
      createdBy: user.id,
    });
  }

  return NextResponse.json({
    ok: true,
    unassigned: { leads: unassignedLeads, customers: unassignedCustomers },
  });
}
