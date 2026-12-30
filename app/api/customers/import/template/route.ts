import { NextRequest } from "next/server";
import { getSessionUser } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import {
  CUSTOMER_IMPORT_HEADERS,
  customerTemplateExample,
} from "@/lib/importCustomers";
import { getLists } from "@/lib/settings.server";
import { buildCsv, buildXlsx, fileResponse, type Column } from "@/lib/exportFile";

type Row = Record<string, string>;

/**
 * Blank template with the correct headers and one example row.
 *
 * Built from CUSTOMER_IMPORT_HEADERS, the same constant the validator reads,
 * so the template can never drift from what the importer accepts.
 */
const COLUMNS: Column<Row>[] = CUSTOMER_IMPORT_HEADERS.map((h) => ({
  header: h,
  // Everything is text: the example row exists to show the expected shape.
  type: "text" as const,
  value: (r: Row) => r[h] ?? "",
}));

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "customers.create");
  if (denied) return denied;

  const format = request.nextUrl.searchParams.get("format") === "xlsx" ? "xlsx" : "csv";
  const rows: Row[] = [customerTemplateExample(await getLists())];

  const body =
    format === "xlsx" ? await buildXlsx(rows, COLUMNS, "Customers") : buildCsv(rows, COLUMNS);
  return fileResponse(body, `carol-indecor-customers-import-template.${format}`, format);
}
