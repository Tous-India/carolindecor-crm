import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { getLists } from "@/lib/settings.server";
import { AuditLog } from "@/models/AuditLog";
import { Payment } from "@/models/Payment";
import { User } from "@/models/User";
import { getSessionUser, requireRecordOwnership } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { recordProjectEvent } from "@/lib/audit";
import { findScopedProject, projectLabel, withLockedProject } from "@/lib/projectAccess";
import { overpaymentBy, parsePayment, samePayment, summarisePayments } from "@/lib/payments";
import { formatCurrency } from "@/lib/format";
import { formatDateUTC } from "@/lib/formatDate";

type Params = { params: Promise<{ id: string }> };

/** Everything the payments section shows. The totals are worked out here, never by the browser. */
export async function GET(_request: NextRequest, { params }: Params) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "payments.view");
  if (denied) return denied;

  const { id } = await params;
  await connectDB();
  const found = await findScopedProject(id, user!);
  if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const [payments, events] = await Promise.all([
    Payment.find({ project: found.project._id }, "-idempotencyKey")
      .sort({ receivedOn: 1, createdAt: 1 })
      .lean(),
    AuditLog.find({ recordKind: "project", recordId: found.project._id }, "action actor actorEmail detail createdAt")
      .sort({ createdAt: -1 })
      .lean(),
  ]);
  const people = await User.find({ _id: { $in: events.map((e) => e.actor) } }, "name").lean();
  const names = new Map(people.map((p) => [String(p._id), p.name]));

  return NextResponse.json({
    summary: summarisePayments(found.project, payments),
    payments,
    history: events.map((e) => ({
      _id: String(e._id),
      detail: e.detail,
      by: names.get(String(e.actor)) ?? e.actorEmail,
      at: e.createdAt,
    })),
  });
}

export async function POST(request: NextRequest, { params }: Params) {
  const user = await getSessionUser();
  // View too: the reply shows the balance.
  const denied =
    (await requirePermission(user, "payments.manage")) ?? (await requirePermission(user, "payments.view"));
  if (denied) return denied;

  const { id } = await params;
  await connectDB();
  const found = await findScopedProject(id, user!);
  if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const notMine = await requireRecordOwnership(user!, found.ownerId, "customers.edit_any");
  if (notMine) return notMine;

  const body = await request.json().catch(() => ({}));
  const parsed = parsePayment(body, await getLists());
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const input = parsed.value;
  const key = typeof body.idempotencyKey === "string" ? body.idempotencyKey : "";
  if (!/^[\w-]{16,64}$/.test(key)) {
    return NextResponse.json({ error: "Reload the page and enter the payment again." }, { status: 400 });
  }

  /**
   * A repeat of a payment already saved. Looked for BEFORE the balance check:
   * that payment has already moved the balance, so a retry would otherwise be
   * told it is an overpayment.
   */
  const replay = async () => {
    const saved = await Payment.findOne({ idempotencyKey: key }).lean();
    if (!saved) return null;
    if (String(saved.project) !== id || !samePayment(saved, input)) {
      return NextResponse.json(
        { error: "This form was already used for a different payment. Close it and start again." },
        { status: 409 }
      );
    }
    return NextResponse.json({ payment: { ...saved, idempotencyKey: undefined }, repeated: true });
  };
  const repeated = await replay();
  if (repeated) return repeated;

  try {
    const result = await withLockedProject(id, async (project, session) => {
      const existing = await Payment.find({ project: project._id }, "stage amount cancelledAt")
        .session(session)
        .lean();
      const { balance } = summarisePayments(project, existing);
      const over = overpaymentBy(balance, input.amount);
      if (over > 0 && body.confirmOverpayment !== true) return { over, balance };

      const [payment] = await Payment.create(
        [
          {
            ...input,
            project: project._id,
            enteredBy: user!.id,
            enteredByName: user!.name || user!.email || "(unknown)",
            idempotencyKey: key,
          },
        ],
        { session }
      );
      await recordProjectEvent(
        {
          action: "payment_recorded",
          actor: user!,
          project: project._id,
          label: projectLabel(project, found.customer),
          detail:
            `Payment of ${formatCurrency(input.amount)} recorded for ${input.stage}, received ${formatDateUTC(input.receivedOn)} by ${input.mode}.` +
            (over > 0 ? ` Accepted although it is ${formatCurrency(over)} above the balance.` : ""),
        },
        session
      );
      return { payment };
    });

    if (!result) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!("payment" in result) || !result.payment) {
      return NextResponse.json(
        {
          code: "OVERPAYMENT",
          balance: result.balance,
          error: `This is ${formatCurrency(result.over!)} more than the balance of ${formatCurrency(Math.max(0, result.balance!))}.`,
        },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { payment: { ...result.payment.toObject(), idempotencyKey: undefined } },
      { status: 201 }
    );
  } catch (err) {
    // The same form sent twice at once: the unique key let one through.
    if ((err as { code?: number }).code === 11000) {
      const saved = await replay();
      if (saved) return saved;
    }
    throw err;
  }
}
