import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import { getSessionUser } from "@/lib/session";
import { ROLES } from "@/lib/constants";
import {
  hasPermission,
  loadRolePermissions,
  requireAnyPermission,
  requirePermission,
} from "@/lib/permissions.server";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  // Readable by anyone holding a team-management permission — the owner
  // filter and reassign dropdowns need the roster.
  const denied = await requireAnyPermission(user, [
    "team.invite",
    "team.edit_role",
    "team.remove",
    "team.reassign",
  ]);
  if (denied) return denied;

  await connectDB();

  // ?assignable=1 is what the owner filters and reassign dropdowns ask for:
  // a deactivated member keeps the records they already own, but must not be
  // offered as a destination for new work. The Team page omits the flag so
  // it can still list and reactivate them.
  const assignableOnly = request.nextUrl.searchParams.get("assignable") === "1";
  const filter = assignableOnly ? { status: { $ne: "deactivated" as const } } : {};

  const members = await User.find(filter, "name email role status permissions createdAt").sort({
    createdAt: -1,
  });

  // How many records each member owns, so the remove dialog can warn what
  // removing them would orphan.
  //
  // Two aggregations for the whole roster rather than two countDocuments per
  // member — the roster is the loop, and per-member counting makes the Team
  // page cost grow with headcount for a number that is only ever read once.
  //
  // Only computed for callers who can actually remove someone; for everyone
  // else (the reassign dropdowns fetching ?assignable=1) it is dead weight.
  const canRemove = await hasPermission(user, "team.remove");
  if (!canRemove) return NextResponse.json({ members });

  const [leadCounts, customerCounts] = await Promise.all([
    Lead.aggregate([{ $group: { _id: "$owner", n: { $sum: 1 } } }]),
    Customer.aggregate([{ $group: { _id: "$owner", n: { $sum: 1 } } }]),
  ]);
  const byOwner = (rows: { _id: unknown; n: number }[]) =>
    new Map(rows.filter((r) => r._id).map((r) => [String(r._id), r.n]));
  const leadsBy = byOwner(leadCounts);
  const customersBy = byOwner(customerCounts);

  return NextResponse.json({
    members: members.map((m) => ({
      ...m.toObject(),
      ownedLeads: leadsBy.get(String(m._id)) ?? 0,
      ownedCustomers: customersBy.get(String(m._id)) ?? 0,
    })),
  });
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "team.invite");
  if (denied) return denied;

  await connectDB();

  const body = await request.json();
  const email = (body.email ?? "").toLowerCase().trim();
  const role = body.role;
  const name = body.name || email.split("@")[0];

  if (!email || !ROLES.includes(role)) {
    return NextResponse.json({ error: "email and a valid role are required" }, { status: 400 });
  }

  // Inviting is not a way around team.edit_role: choosing the new member's
  // role is a role assignment, so anything other than the lowest-privilege
  // default needs that permission too. Without this, team.invite alone would
  // let someone mint an Admin account.
  if (role !== "sales_executive" && !(await hasPermission(user, "team.edit_role"))) {
    return NextResponse.json(
      { error: "You do not have permission to invite members with that role" },
      { status: 403 }
    );
  }

  const existing = await User.findOne({ email });
  if (existing) {
    return NextResponse.json({ error: "A user with this email already exists" }, { status: 409 });
  }

  const tempPassword = crypto.randomBytes(9).toString("base64url");
  const passwordHash = await bcrypt.hash(tempPassword, 10);

  // The role is a template: it seeds the new member's own permission array
  // here and then stops mattering. Editing the template later doesn't
  // retroactively change anyone.
  const templates = await loadRolePermissions();
  const permissions = [...(templates[role as keyof typeof templates] ?? [])];

  const member = await User.create({
    name,
    email,
    passwordHash,
    role,
    permissions,
    mustChangePassword: true,
    status: "pending",
  });

  return NextResponse.json(
    {
      member: { id: member._id, name: member.name, email: member.email, role: member.role },
      tempPassword,
    },
    { status: 201 }
  );
}
