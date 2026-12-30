import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { getBusinessSettings } from "@/lib/settings.server";
import { Payment } from "@/models/Payment";
import { getSessionUser } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { findScopedProject } from "@/lib/projectAccess";
import { summarisePayments, todayInIndia } from "@/lib/payments";
import { buildStatement, statementFilename } from "@/lib/statement";
import { renderStatement } from "@/lib/statementPdf";

/**
 * One client's payment statement, as a PDF. Signed-in users only, and made
 * on the spot each time: no copy is stored and nothing here is a public link.
 *
 * ?download=1 saves the file; otherwise the browser shows it, ready to print.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "payments.view");
  if (denied) return denied;

  const { id } = await params;
  await connectDB();
  const found = await findScopedProject(id, user!);
  if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { project, customer } = found;
  const payments = await Payment.find({ project: project._id }, "stage amount cancelledAt").lean();
  const today = todayInIndia();
  const { company } = await getBusinessSettings();
  const pdf = await renderStatement(
    buildStatement(project.toObject(), customer.toObject(), summarisePayments(project, payments, today), today, company)
  );

  const kind = request.nextUrl.searchParams.get("download") ? "attachment" : "inline";
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${kind}; filename="${statementFilename(customer.name, today, company)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
