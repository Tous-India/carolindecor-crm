import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Project } from "@/models/Project";
import { Customer } from "@/models/Customer";
import {
  getSessionUser,
  customerScopeFilter,
  requireRecordOwnership,
  type SessionUser,
} from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { recordDeletions } from "@/lib/audit";

/**
 * Projects inherit both scope and ownership from their Customer, so the
 * parent customer is returned alongside — mutations need its owner to apply
 * the customers.edit_any check.
 */
async function findScopedProject(id: string, user: SessionUser) {
  const project = await Project.findById(id);
  if (!project) return null;

  const customer = await Customer.findOne(
    { _id: project.customer, ...(await customerScopeFilter(user)) },
    "_id owner name"
  );
  if (!customer) return null;

  return { project, customer };
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await requirePermission(user, "projects.manage");
  if (denied) return denied;

  const { id } = await params;
  await connectDB();

  const found = await findScopedProject(id, user);
  if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { project, customer } = found;

  const notMine = await requireRecordOwnership(user, customer.owner, "customers.edit_any");
  if (notMine) return notMine;

  const body = await request.json();

  const allowedFields = ["type", "material", "amount", "status", "projectDate", "notes"] as const;
  for (const field of allowedFields) {
    if (field in body) {
      // @ts-expect-error dynamic field assignment across a known-safe allowlist
      project[field] = body[field];
    }
  }

  // completedDate is derived, never accepted from the client — it is not in
  // the allowlist above. Stamped on the way into "Completed" and cleared on
  // the way out, so a project reopened after a snag doesn't keep claiming a
  // completion date that is no longer true. Mirrors Lead.lostAt.
  if (project.status === "Completed" && !project.completedDate) {
    project.completedDate = new Date();
  } else if (project.status !== "Completed" && project.completedDate) {
    project.completedDate = null;
  }

  await project.save();

  // Populated to match exactly what GET /api/projects returns.
  //
  // Without this the response carried `customer` as a bare ObjectId, and the
  // table merges the response over the row it already had — so a status
  // change replaced the populated customer with an id, and the Customer and
  // Owner cells both fell back to "-". Any endpoint whose result is merged
  // into a list has to return that list's shape.
  await project.populate({
    path: "customer",
    select: "name owner",
    populate: { path: "owner", select: "name email" },
  });

  return NextResponse.json({ project });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await requirePermission(user, "projects.manage");
  if (denied) return denied;

  const { id } = await params;
  await connectDB();

  const found = await findScopedProject(id, user);
  if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const notMine = await requireRecordOwnership(user, found.customer.owner, "customers.edit_any");
  if (notMine) return notMine;

  const p = found.project;
  await recordDeletions({
    kind: "project",
    actor: { id: user.id, email: user.email },
    records: [
      {
        id: p._id,
        label: `${p.type} for ${found.customer.name ?? "customer"}`,
        detail: `Amount: ${p.amount}`,
      },
    ],
  });
  await found.project.deleteOne();

  return NextResponse.json({ ok: true });
}
