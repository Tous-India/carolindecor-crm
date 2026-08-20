import { NextRequest, NextResponse } from "next/server";
import type { QueryFilter } from "mongoose";
import { connectDB } from "@/lib/db";
import { Lead, type LeadDoc } from "@/models/Lead";
import { getSessionUser, leadScopeFilter } from "@/lib/session";
import { hasPermission } from "@/lib/permissions.server";
import { UNASSIGNED_LABEL, UNASSIGNED_OWNER } from "@/lib/constants";
import {
  buildCsv,
  buildXlsx,
  exportFilename,
  fileResponse,
  toISODate,
  type Column,
} from "@/lib/exportFile";
import type { OwnerRef } from "@/lib/types";
import { excludeConverted } from "@/lib/convertedLeads";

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

  const filter: Record<string, unknown> = { ...(await leadScopeFilter(user)) };

  if (scope === "view") {
    // Mirrors GET /api/leads exactly, so "Current view" means what the user
    // is looking at — including its exclusion of leads that became customers.
    for (const key of ["stage", "source", "clientType", "interestedIn"] as const) {
      const v = params.get(key);
      if (v) filter[key] = v;
    }
    if (await hasPermission(user, "leads.view_all")) {
      const owner = params.get("owner");
      // Without this the sentinel would be cast to an ObjectId and throw —
      // the export of a view filtered to Unassigned is exactly the case
      // someone reaches for when cleaning up after a removal.
      if (owner === UNASSIGNED_OWNER) filter.owner = null;
      else if (owner) filter.owner = owner;
    }
    Object.assign(filter, await excludeConverted(filter));
  }
  // "All records" deliberately keeps converted leads. It is a data dump, not
  // a working list, and a backup or an audit that silently dropped every
  // successful lead would be worse than useless. The two scopes therefore
  // differ by more than the filter chips, which is why the distinction is
  // spelled out in the dialog rather than left to be discovered.

  const leads = (await Lead.find(filter as QueryFilter<LeadDoc>)
    .sort({ createdAt: -1 })
    .populate("owner", "name email")
    .lean()) as unknown as Row[];

  const filename = exportFilename("leads", format);
  const body =
    format === "xlsx" ? await buildXlsx(leads, COLUMNS, "Leads") : buildCsv(leads, COLUMNS);

  return fileResponse(body, filename, format);
}
