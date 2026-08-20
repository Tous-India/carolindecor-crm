import { NextRequest, NextResponse } from "next/server";
import type { QueryFilter } from "mongoose";
import { connectDB } from "@/lib/db";
import { Customer, type CustomerDoc } from "@/models/Customer";
import { Project } from "@/models/Project";
import { getSessionUser, customerScopeFilter } from "@/lib/session";
import { hasPermission } from "@/lib/permissions.server";
import {
  buildCsv,
  buildXlsx,
  exportFilename,
  fileResponse,
  toISODate,
  type Column,
} from "@/lib/exportFile";
import type { OwnerRef } from "@/lib/types";
import { UNASSIGNED_LABEL, UNASSIGNED_OWNER } from "@/lib/constants";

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
];

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();
  const params = request.nextUrl.searchParams;
  const format = params.get("format") === "xlsx" ? "xlsx" : "csv";
  const scope = params.get("scope") === "all" ? "all" : "view";

  const filter: Record<string, unknown> = { ...(await customerScopeFilter(user)) };

  if (scope === "view") {
    const clientType = params.get("clientType");
    if (clientType) filter.clientType = clientType;
    const interestedIn = params.get("interestedIn");
    if (interestedIn) filter.interestedIn = interestedIn;
    if (await hasPermission(user, "customers.view_all")) {
      const owner = params.get("owner");
      // Without this the sentinel would be cast to an ObjectId and throw —
      // the export of a view filtered to Unassigned is exactly the case
      // someone reaches for when cleaning up after a removal.
      if (owner === UNASSIGNED_OWNER) filter.owner = null;
      else if (owner) filter.owner = owner;
    }
  }

  const customers = (await Customer.find(filter as QueryFilter<CustomerDoc>)
    .sort({ createdAt: -1 })
    .populate("owner", "name email")
    .lean()) as unknown as Row[];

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
