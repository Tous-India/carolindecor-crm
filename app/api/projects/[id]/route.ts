import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { getLists } from "@/lib/settings.server";
import { Project } from "@/models/Project";
import { Payment } from "@/models/Payment";
import { getSessionUser, requireRecordOwnership } from "@/lib/session";
import { hasPermission, requirePermission } from "@/lib/permissions.server";
import { recordDeletions, recordProjectEvent } from "@/lib/audit";
import { findScopedProject, projectLabel, withLockedProject } from "@/lib/projectAccess";
import { parseProjectFields } from "@/lib/projectFields";
import { describePlan, todayInIndia } from "@/lib/payments";
import { formatCurrency } from "@/lib/format";
import { formatDateUTC } from "@/lib/formatDate";

type Params = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Params) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  await connectDB();
  const found = await findScopedProject(id, user);
  if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const c = found.customer;
  return NextResponse.json({
    project: {
      ...found.project.toObject(),
      customer: {
        _id: c._id,
        name: c.name,
        phone: c.phone,
        address: c.address,
        sector: c.sector,
        sectorOther: c.sectorOther,
        city: c.city,
        cityOther: c.cityOther,
        owner: c.owner,
      },
    },
  });
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await requirePermission(user, "projects.manage");
  if (denied) return denied;

  const { id } = await params;
  await connectDB();

  const found = await findScopedProject(id, user);
  if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { customer } = found;

  const notMine = await requireRecordOwnership(user, found.ownerId, "customers.edit_any");
  if (notMine) return notMine;

  const body = await request.json().catch(() => ({}));
  const parsed = parseProjectFields(body, await getLists(), found.project);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { completedDate, ...fields } = parsed.value;
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  const mayManagePayments = await hasPermission(user, "payments.manage");

  const result = await withLockedProject(id, async (project, session) => {
    // Compared, not merely present: the edit form sends every field back.
    const amountChanged = fields.amount !== undefined && fields.amount !== project.amount;
    const before = { amount: project.amount, plan: describePlan(project.stagePlan) };
    const planChanged = !!fields.stagePlan && describePlan(fields.stagePlan) !== before.plan;

    if (amountChanged || planChanged) {
      const paid = await Payment.exists({ project: project._id }).session(session);
      if (paid && !mayManagePayments) {
        return {
          status: 403,
          error:
            "This project already has payments. Only someone who can record payments may change its contract value or payment schedule.",
        };
      }
      if (paid && !reason) {
        return {
          status: 400,
          code: "REASON_REQUIRED",
          error: "This project already has payments. Give a reason for the change.",
        };
      }
      const changes = [
        amountChanged &&
          `Contract value changed from ${formatCurrency(before.amount)} to ${formatCurrency(fields.amount!)}`,
        planChanged && `Payment schedule changed from ${before.plan} to ${describePlan(fields.stagePlan)}`,
      ].filter(Boolean);
      await recordProjectEvent(
        {
          action: "contract_changed",
          actor: user,
          project: project._id,
          label: projectLabel(project, customer),
          detail: `${changes.join(". ")}.${reason ? ` Reason: ${reason}` : ""}`,
        },
        session
      );
    }

    project.set(fields);

    // The handover date means something only on a completed project: stamped
    // with today unless one is given, and cleared on the way out so a project
    // reopened after a snag doesn't keep claiming it. A typed date would be
    // lost that way, so the old one goes on record.
    if (project.status === "Completed") {
      if (completedDate) project.completedDate = completedDate;
      else if (!project.completedDate) project.completedDate = todayInIndia();
    } else if (project.completedDate) {
      await recordProjectEvent(
        {
          action: "handover_date_cleared",
          actor: user,
          project: project._id,
          label: projectLabel(project, customer),
          detail: `Moved back to ${project.status}. Handover date was ${formatDateUTC(project.completedDate)}.`,
        },
        session
      );
      project.completedDate = null;
    }

    await project.save({ session });
    return { status: 200, saved: true };
  });

  if (!result) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!("saved" in result)) {
    return NextResponse.json({ error: result.error, code: result.code }, { status: result.status });
  }

  // Populated to match exactly what GET /api/projects returns.
  //
  // Without this the response carried `customer` as a bare ObjectId, and the
  // table merges the response over the row it already had — so a status
  // change replaced the populated customer with an id, and the Customer and
  // Owner cells both fell back to "-". Any endpoint whose result is merged
  // into a list has to return that list's shape.
  const project = await Project.findById(id)
    .populate({
      path: "customer",
      select: "name owner",
      populate: { path: "owner", select: "name email" },
    })
    .lean();

  return NextResponse.json({ project });
}

export async function DELETE(_request: NextRequest, { params }: Params) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await requirePermission(user, "projects.manage");
  if (denied) return denied;

  const { id } = await params;
  await connectDB();

  const found = await findScopedProject(id, user);
  if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const notMine = await requireRecordOwnership(user, found.ownerId, "customers.edit_any");
  if (notMine) return notMine;

  const deleted = await withLockedProject(id, async (project, session) => {
    // Cancelled payments count too: their history hangs off this project.
    if (await Payment.exists({ project: project._id }).session(session)) return "has-payments";
    await recordDeletions(
      {
        kind: "project",
        actor: { id: user.id, email: user.email },
        records: [
          { id: project._id, label: projectLabel(project, found.customer), detail: `Amount: ${project.amount}` },
        ],
      },
      session
    );
    await project.deleteOne({ session });
    return "deleted";
  });

  if (deleted === null) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (deleted === "has-payments") {
    return NextResponse.json(
      { error: "This project has payment records, so it can't be deleted." },
      { status: 409 }
    );
  }
  return NextResponse.json({ ok: true });
}
