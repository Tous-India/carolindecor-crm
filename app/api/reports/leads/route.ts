import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { loadReport } from "@/lib/reports.server";
import { REPORT_GROUP_LABELS, REPORT_GROUPS, type ReportGroup, type ReportRow } from "@/lib/reports";
import { parseDay } from "@/lib/recordFields";
import { STAGES } from "@/lib/constants";
import { buildXlsx, exportFilename, fileResponse, type Column } from "@/lib/exportFile";

/**
 * Sales report figures, on screen or as a spreadsheet (?format=xlsx).
 *
 * Counted on the server, by the same stage rule as the Dashboard, so the two
 * agree when no dates are chosen. Reports used to reuse the All Leads list,
 * which hides Won and converted leads — so it could never show a win.
 *
 * Needs reports.view. Breadth follows leads.view_all like everywhere else:
 * without it, the report covers the member's own leads only. Money received
 * needs payments.view as well, on screen and in the file.
 */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "reports.view");
  if (denied) return denied;

  const params = request.nextUrl.searchParams;
  const from = parseDay(params.get("from"), "From date");
  if (!from.ok) return NextResponse.json({ error: from.error }, { status: 400 });
  const to = parseDay(params.get("to"), "To date");
  if (!to.ok) return NextResponse.json({ error: to.error }, { status: 400 });

  await connectDB();
  const { report, forecast, canSeePayments } = await loadReport(user!, { from: from.value, to: to.value });

  if (params.get("format") === "xlsx") {
    type Line = ReportRow & { group: ReportGroup };
    const columns: Column<Line>[] = [
      { header: "Grouped By", type: "text", value: (r) => REPORT_GROUP_LABELS[r.group] },
      { header: "Name", type: "text", value: (r) => r.label },
      // One heading serves every grouping here, so it names the date it uses.
      { header: "New Leads", type: "number", value: (r) => r.leads },
      { header: "Of Those Leads, Won So Far", type: "number", value: (r) => r.leadsWon },
      { header: "Of Those Leads, Lost", type: "number", value: (r) => r.lost },
      { header: "Conversion of Those Leads %", type: "number", value: (r) => r.conversion },
      { header: "Quotation Value", type: "number", value: (r) => r.quotationValue },
      { header: "Won (by Date Won)", type: "number", value: (r) => r.won },
      { header: "Final Deal Value", type: "number", value: (r) => r.finalDealValue },
      ...(canSeePayments
        ? [{ header: "Amount Received", type: "number", value: (r) => r.received } as Column<Line>]
        : []),
    ];
    const lines = REPORT_GROUPS.flatMap((group) => report.groups[group].map((r) => ({ ...r, group })));
    return fileResponse(await buildXlsx(lines, columns, "Report"), exportFilename("report", "xlsx"), "xlsx");
  }

  const withMoney = (row: ReportRow) => ({ ...row, received: canSeePayments ? row.received : null });
  return NextResponse.json({
    totals: {
      all: report.total.leads,
      open: report.open,
      leadsWon: report.total.leadsWon,
      won: report.total.won,
      lost: report.total.lost,
      conversionRate: report.total.conversion ?? 0,
      quotationValue: report.total.quotationValue,
      finalDealValue: report.total.finalDealValue,
      received: canSeePayments ? report.total.received : null,
      averageDealSize: report.averageDealSize,
      wonWithoutValue: report.wonWithoutValue,
      wonWithoutDate: report.wonWithoutDate,
    },
    byStage: STAGES.map((stage) => ({ stage, count: report.byStage[stage] })),
    groups: Object.fromEntries(REPORT_GROUPS.map((g) => [g, report.groups[g].map(withMoney)])),
    forecast,
  });
}
