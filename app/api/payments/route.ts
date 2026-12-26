import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { getSessionUser, ownedCustomerFilter } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { projectsWithPayments } from "@/lib/paymentList.server";

/** Every project in reach with its payment position. The page filters what it is given. */
export async function GET() {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "payments.view");
  if (denied) return denied;

  await connectDB();
  const rows = await projectsWithPayments(await ownedCustomerFilter(user!));
  return NextResponse.json({
    rows: rows.map(({ project, summary }) => ({
      _id: String(project._id),
      type: project.type,
      status: project.status,
      projectDate: project.projectDate,
      customer: project.customer,
      contractValue: summary.contractValue,
      received: summary.received,
      balance: summary.balance,
      paymentStatus: summary.status,
      overdueAmount: summary.overdueAmount,
      hasOverdue: summary.hasOverdue,
      nextDue: summary.nextDue,
    })),
  });
}
