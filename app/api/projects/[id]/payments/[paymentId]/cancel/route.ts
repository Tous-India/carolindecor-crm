import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { Payment } from "@/models/Payment";
import { getSessionUser, requireRecordOwnership } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { recordProjectEvent } from "@/lib/audit";
import { findScopedProject, projectLabel, withLockedProject } from "@/lib/projectAccess";
import { formatCurrency } from "@/lib/format";
import { formatDateUTC } from "@/lib/formatDate";

/**
 * The only way to take a payment out of the totals. The record stays, marked
 * with who cancelled it, when and why, and can no longer be edited; there is
 * no delete route.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; paymentId: string }> }
) {
  const user = await getSessionUser();
  const denied =
    (await requirePermission(user, "payments.manage")) ?? (await requirePermission(user, "payments.view"));
  if (denied) return denied;

  const { id, paymentId } = await params;
  await connectDB();
  const found = await findScopedProject(id, user!);
  if (!found || !mongoose.isValidObjectId(paymentId)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const notMine = await requireRecordOwnership(user!, found.ownerId, "customers.edit_any");
  if (notMine) return notMine;

  const body = await request.json().catch(() => ({}));
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!reason) return NextResponse.json({ error: "Give a reason for cancelling this payment." }, { status: 400 });
  if (reason.length > 500) {
    return NextResponse.json({ error: "Reason is too long (500 characters at most)." }, { status: 400 });
  }

  const result = await withLockedProject(id, async (project, session) => {
    const payment = await Payment.findOneAndUpdate(
      { _id: paymentId, project: project._id, cancelledAt: null },
      {
        $set: {
          cancelledAt: new Date(),
          cancelledBy: user!.id,
          cancelledByName: user!.name || user!.email || "(unknown)",
          cancelReason: reason,
        },
      },
      { session, returnDocument: "after" }
    );
    if (!payment) {
      return (await Payment.exists({ _id: paymentId, project: project._id }).session(session)) ? "already" : null;
    }
    await recordProjectEvent(
      {
        action: "payment_cancelled",
        actor: user!,
        project: project._id,
        label: projectLabel(project, found.customer),
        detail: `Payment of ${formatCurrency(payment.amount)} for ${payment.stage}, received ${formatDateUTC(payment.receivedOn)}, cancelled. Reason: ${reason}`,
      },
      session
    );
    return "cancelled";
  });

  if (!result) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (result === "already") {
    return NextResponse.json({ error: "This payment is already cancelled." }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
}
