import { NextRequest, NextResponse } from "next/server";
import type { QueryFilter } from "mongoose";
import { connectDB } from "@/lib/db";
import { Customer, type CustomerDoc } from "@/models/Customer";
import { Project } from "@/models/Project";
import { getSessionUser, customerScopeFilter } from "@/lib/session";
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
import { UNASSIGNED_LABEL } from "@/lib/constants";
import { buildCustomerListFilter } from "@/lib/listFilters";
import { siteExportColumns } from "@/lib/siteColumns";

type Row = CustomerDoc & {
  _id: import("mongoose").Types.ObjectId;
  owner?: OwnerRef;
  totalProjectValue?: number;
};

const COLUMNS: Column<Row>[] = [
  { header: "Name", type: "text", value: (c) => c.name },
  { header: "Phone", type: "text", value: (c) => c.phone },
  { header: "Email", type: "text", value: (c) => c.email },
  { header: "Client Type", type: "text", value: (c) => c.clientType },
  {
    header: "Interested In",
    type: "text",
    // Semicolon-separated, matching the leads export so the two round-trip
    // through the same importer conventions.
    value: (c) => (c.interestedIn ?? []).join("; "),
  },
  { header: "Owner", type: "text", value: (c) => (c.owner as OwnerRef)?.name ?? UNASSIGNED_LABEL },
  { header: "Total Project Value", type: "number", value: (c) => c.totalProjectValue ?? 0 },
  { header: "Created", type: "date", value: (c) => toISODate(c.createdAt) },
  ...siteExportColumns<Row>(),
  // Not read by the importer: the mark is only ever set by hand.
  { header: "Message Sent", type: "text", value: (c) => (c.messageSentAt ? "Yes" : "No") },
  { header: "Message Sent On", type: "date", value: (c) => toISODate(c.messageSentAt && indiaDay(c.messageSentAt)) },
  { header: "Message Sent By", type: "text", value: (c) => c.messageSentByName },
];

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();
  const params = request.nextUrl.searchParams;
  const format = params.get("format") === "xlsx" ? "xlsx" : "csv";
  const scope = params.get("scope") === "all" ? "all" : "view";

  // Same builder as the list, so "Current view" includes its date window and
  // search — the old copy here had quietly ignored the date range.
  const filter =
    scope === "view"
      ? await buildCustomerListFilter(user, params)
      : { ...(await customerScopeFilter(user)) };

  return exportCustomers(filter, format);
}

/** Only the ticked rows — see the leads export. */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const selected = parseSelectedExport(await request.json().catch(() => null));
  if (!selected.ok) return NextResponse.json({ error: selected.error }, { status: 400 });

  await connectDB();
  return exportCustomers(
    { ...(await customerScopeFilter(user)), _id: { $in: selected.ids } },
    selected.format,
    true
  );
}

async function exportCustomers(
  filter: Record<string, unknown>,
  format: "csv" | "xlsx",
  selectedOnly = false
) {
  const customers = (await Customer.find(filter as QueryFilter<CustomerDoc>)
    .sort({ createdAt: -1 })
    .populate("owner", "name email")
    .lean()) as unknown as Row[];

  if (selectedOnly && !customers.length) {
    return NextResponse.json({ error: NOTHING_TO_EXPORT }, { status: 404 });
  }

  // totalProjectValue is computed, not stored. Same aggregation as GET
  // /api/customers so the export agrees with what the table shows.
  const totals = await Project.aggregate([
    { $match: { customer: { $in: customers.map((c) => c._id) } } },
    { $group: { _id: "$customer", total: { $sum: "$amount" } } },
  ]);
  const byCustomer = new Map(totals.map((t) => [String(t._id), t.total as number]));
  for (const c of customers) c.totalProjectValue = byCustomer.get(String(c._id)) ?? 0;

  const filename = exportFilename("customers", format);
  const body =
    format === "xlsx"
      ? await buildXlsx(customers, COLUMNS, "Customers")
      : buildCsv(customers, COLUMNS);

  return fileResponse(body, filename, format);
}
