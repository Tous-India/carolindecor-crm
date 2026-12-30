import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { Payment } from "@/models/Payment";
import { getSessionUser, requireRecordOwnership } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { recordProjectEvent } from "@/lib/audit";
import { findScopedProject, projectLabel, withLockedProject } from "@/lib/projectAccess";
import { overpaymentBy, parsePayment, paymentChanges, summarisePayments } from "@/lib/payments";
import { getLists } from "@/lib/settings.server";
import { formatCurrency } from "@/lib/format";

type Refusal = { status: 400 | 404 | 409; error: string; code?: string; balance?: number };

/**
 * Corrects a payment. Same people as recording or cancelling one, and always
 * with a reason. What changed, from what to what, goes in the project's
 * history in the same transaction.
 */
export async function PATCH(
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
  if (!reason) return NextResponse.json({ error: "Give a reason for changing this payment." }, { status: 400 });
  if (reason.length > 500) {
    return NextResponse.json({ error: "Reason is too long (500 characters at most)." }, { status: 400 });
  }
  const lists = await getLists();

  const result = await withLockedProject(id, async (project, session): Promise<Refusal | "saved"> => {
    const payment = await Payment.findOne({ _id: paymentId, project: project._id }).session(session);
    if (!payment) return { status: 404, error: "Not found" };
    if (payment.cancelledAt) return { status: 409, error: "This payment is cancelled, so it can't be changed." };
    if (body.revision !== (payment.revision ?? 0)) {
      return {
        status: 409,
        code: "STALE",
        error: "Someone else changed this payment while you had it open. Close this and check it again.",
      };
    }

    const parsed = parsePayment(body, lists, payment);
    if (!parsed.ok) return { status: 400, error: parsed.error };
    const input = parsed.value;
    const changes = paymentChanges(payment, input);
    if (!changes.length) return { status: 400, error: "Nothing was changed." };

    // The balance as it would be without this payment, which the new amount
    // then has to fit in.
    const others = await Payment.find({ project: project._id, _id: { $ne: payment._id } }, "stage amount cancelledAt")
      .session(session)
      .lean();
    const { balance } = summarisePayments(project, others);
    const over = input.amount === payment.amount ? 0 : overpaymentBy(balance, input.amount);
    if (over > 0 && body.confirmOverpayment !== true) {
      return {
        status: 409,
        code: "OVERPAYMENT",
        balance,
        error: `This is ${formatCurrency(over)} more than the balance of ${formatCurrency(Math.max(0, balance))} without this payment.`,
      };
    }

    const label = `Payment of ${formatCurrency(payment.amount)} for ${payment.stage}`;
    payment.set({
      ...input,
      revision: (payment.revision ?? 0) + 1,
      editedAt: new Date(),
      editedBy: user!.id,
      editedByName: user!.name || user!.email || "(unknown)",
    });
    await payment.save({ session });
    await recordProjectEvent(
      {
        action: "payment_edited",
        actor: user!,
        project: project._id,
        label: projectLabel(project, found.customer),
        detail:
          `${label} edited. ${changes.join(". ")}.` +
          (over > 0 ? ` Accepted although it is ${formatCurrency(over)} above the balance.` : "") +
          ` Reason: ${reason}`,
      },
      session
    );
    return "saved";
  });

  if (!result) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (result !== "saved") {
    const { status, ...rest } = result;
    return NextResponse.json(rest, { status });
  }
  return NextResponse.json({ ok: true });
}
