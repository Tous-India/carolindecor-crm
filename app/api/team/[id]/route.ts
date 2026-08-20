import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import { getSessionUser } from "@/lib/session";
import { ROLES, UNASSIGNED_OWNER } from "@/lib/constants";
import { requirePermission } from "@/lib/permissions.server";
import { loadRolePermissions } from "@/lib/permissions.server";
import { assertPermissionsManageSurvives, MANAGE_KEY } from "@/lib/teamGuards";
import { recordAudit } from "@/lib/audit";
import { adminIds, createNotifications } from "@/lib/notifications";

/**
 * Edit a member's name and/or role.
 *
 * Roles are templates now, so changing one does NOT change access on its own.
 * The caller may pass `resetPermissions: true` to also apply the new role's
 * template — that is the only thing that touches their permissions, and it
 * still has to clear the lockout guard.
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

  const target = await User.findById(id, "name role status permissions email");
  if (!target) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const update: Record<string, unknown> = {};

  if (typeof body.name === "string") {
    const name = body.name.trim();
    if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });
    update.name = name;
  }

  if (body.role) update.role = body.role;

  // Only an explicit opt-in rewrites permissions. A role change on its own is
  // a label change — the whole point of templates.
  if (body.resetPermissions && body.role) {
    const templates = await loadRolePermissions();
    const next = [...(templates[body.role as keyof typeof templates] ?? [])];

    const guard = await assertPermissionsManageSurvives({
      targetUserId: id,
      actingUserId: user!.id,
      targetWillHoldManage: next.includes(MANAGE_KEY),
      action: "remove",
    });
    if (guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

    update.permissions = next;
  }

  const member = await User.findByIdAndUpdate(id, update, {
    new: true,
    projection: "name email role status permissions",
  });

  return NextResponse.json({ member });
}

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
  const guard = await assertPermissionsManageSurvives({
    targetUserId: id,
    actingUserId: user.id,
    targetWillHoldManage: false,
    action: "remove",
  });
  if (guard) return NextResponse.json({ error: guard.error }, { status: guard.status });

  // Owning records no longer blocks removal. The records are unassigned and
  // left for an admin to pick up: refusing to remove a departed member until
  // someone hand-reassigns their whole book meant the account stayed live,
  // which is the worse outcome for something usually done because access
  // needs revoking.
  //
  // One updateMany per collection, not a loop — the count of owned records is
  // unbounded and per-record writes would make removal slower the longer
  // someone worked here.
  const [leadResult, customerResult] = await Promise.all([
    Lead.updateMany({ owner: id }, { $set: { owner: null } }),
    Customer.updateMany({ owner: id }, { $set: { owner: null } }),
  ]);
  const unassignedLeads = leadResult.modifiedCount ?? 0;
  const unassignedCustomers = customerResult.modifiedCount ?? 0;

  await User.deleteOne({ _id: id });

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
