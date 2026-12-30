import { NextRequest, NextResponse } from "next/server";
import type { QueryFilter } from "mongoose";
import { connectDB } from "@/lib/db";
import { Lead, type LeadDoc } from "@/models/Lead";
import { getSessionUser, leadScopeFilter } from "@/lib/session";
import { UNASSIGNED_LABEL } from "@/lib/constants";
import { buildLeadListFilter } from "@/lib/listFilters";
import { siteExportColumns } from "@/lib/siteColumns";
import {
  NOTHING_TO_EXPORT,
  buildCsv,
  buildXlsx,
  exportFilename,
  fileResponse,
  parseSelectedExport,
  toISODate,
  type Column,
} from "@/lib/exportFile";
import { indiaDay } from "@/lib/payments";
import type { OwnerRef } from "@/lib/types";

type Row = LeadDoc & { owner?: OwnerRef };

/**
 * Columns are declared once and drive both formats, so CSV and Excel can't
 * drift apart — which matters because the import reads these same headers.
 */
const COLUMNS: Column<Row>[] = [
  { header: "Name", type: "text", value: (l) => l.name },
  { header: "Phone", type: "text", value: (l) => l.phone },
  { header: "Email", type: "text", value: (l) => l.email },
  { header: "Client Type", type: "text", value: (l) => l.clientType },
  { header: "Stage", type: "text", value: (l) => l.stage },
  { header: "Source", type: "text", value: (l) => l.source },
  {
    header: "Interested In",
    type: "text",
    // Semicolons, not commas — a comma here would need quoting in CSV and
    // reads as a column break to anyone eyeballing the file.
    value: (l) => (l.interestedIn ?? []).join("; "),
  },
  { header: "Owner", type: "text", value: (l) => (l.owner as OwnerRef)?.name ?? UNASSIGNED_LABEL },
  {
    header: "Estimated Budget",
    type: "number",
    // Plain number: no symbol, no separators. Both break re-import and stop
    // Excel recognising the column as numeric.
    value: (l) => l.estimatedBudget ?? null,
  },
  { header: "Next Follow-up", type: "date", value: (l) => toISODate(l.nextFollowUpDate) },
  { header: "Hot", type: "text", value: (l) => (l.isHot ? "Yes" : "No") },
  { header: "Created", type: "date", value: (l) => toISODate(l.createdAt) },
  ...siteExportColumns<Row>(),
  // Only while Lost: a reopened lead keeps its old reason on the record, and
  // printing it beside "Negotiation" would read as a contradiction.
  { header: "Lost Reason", type: "text", value: (l) => (l.stage === "Lost" ? l.lostReason : null) },
  { header: "Lost Note", type: "text", value: (l) => (l.stage === "Lost" ? l.lostNote : null) },
  { header: "Enquiry Date", type: "date", value: (l) => toISODate(l.enquiryDate) },
  { header: "Last Contacted", type: "date", value: (l) => toISODate(l.lastContactedAt) },
  // Not read by the importer; it ignores columns it doesn't know.
  { header: "Spam", type: "text", value: (l) => (l.isSpam ? "Yes" : "No") },
  // Not read by the importer: the mark is only ever set by hand.
  { header: "Message Sent", type: "text", value: (l) => (l.messageSentAt ? "Yes" : "No") },
  { header: "Message Sent On", type: "date", value: (l) => toISODate(l.messageSentAt && indiaDay(l.messageSentAt)) },
  { header: "Message Sent By", type: "text", value: (l) => l.messageSentByName },
];

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();
  const params = request.nextUrl.searchParams;
  const format = params.get("format") === "xlsx" ? "xlsx" : "csv";
  // "all" ignores the view's filters but NEVER the ownership scope — a Sales
  // Executive exporting "all records" gets all of their own, not everyone's.
  const scope = params.get("scope") === "all" ? "all" : "view";

  // "Current view" is built by the same function as the list itself, so it
  // is exactly what the user is looking at: same filters, same search, same
  // Spam view, same hiding of converted and Won leads.
  //
  // "All records" deliberately keeps everything in scope — converted, Won and
  // spam included, with a Spam column to tell them apart. It is a data dump,
  // not a working list, and a backup that silently dropped records would be
  // worse than useless. The dialog spells the difference out.
  const filter =
    scope === "view"
      ? await buildLeadListFilter(user, params)
      : { ...(await leadScopeFilter(user)) };

  return exportLeads(filter, format);
}

/** Only the ticked rows: `{ ids, format }`. A POST because Select all can be thousands of ids. */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const selected = parseSelectedExport(await request.json().catch(() => null));
  if (!selected.ok) return NextResponse.json({ error: selected.error }, { status: 400 });

  await connectDB();
  return exportLeads(
    { ...(await leadScopeFilter(user)), _id: { $in: selected.ids } },
    selected.format,
    true
  );
}

async function exportLeads(
  filter: Record<string, unknown>,
  format: "csv" | "xlsx",
  selectedOnly = false
) {
  const leads = (await Lead.find(filter as QueryFilter<LeadDoc>)
    .sort({ createdAt: -1 })
    .populate("owner", "name email")
    .lean()) as unknown as Row[];

  if (selectedOnly && !leads.length) {
    return NextResponse.json({ error: NOTHING_TO_EXPORT }, { status: 404 });
  }

  const filename = exportFilename("leads", format);
  const body =
    format === "xlsx" ? await buildXlsx(leads, COLUMNS, "Leads") : buildCsv(leads, COLUMNS);

  return fileResponse(body, filename, format);
}
