import { NextRequest } from "next/server";
import { getSessionUser } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { IMPORT_HEADERS, leadTemplateExample } from "@/lib/importLeads";
import { getLists } from "@/lib/settings.server";
import { buildCsv, buildXlsx, fileResponse, type Column } from "@/lib/exportFile";

type Row = Record<string, string>;

/**
 * Blank template with the correct headers and one example row.
 *
 * Built from IMPORT_HEADERS, the same constant the parser reads, so the
 * template can never drift from what the importer accepts.
 */
const COLUMNS: Column<Row>[] = IMPORT_HEADERS.map((h) => ({
  header: h,
  // Everything is text here: the example row exists to show the expected
  // shape, and a typed empty template gains nothing.
  type: "text" as const,
  value: (r: Row) => r[h] ?? "",
}));

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "leads.create");
  if (denied) return denied;

  const format = request.nextUrl.searchParams.get("format") === "xlsx" ? "xlsx" : "csv";
  const rows: Row[] = [leadTemplateExample(await getLists())];

  const body =
    format === "xlsx" ? await buildXlsx(rows, COLUMNS, "Leads") : buildCsv(rows, COLUMNS);
  return fileResponse(body, `carol-indecor-leads-import-template.${format}`, format);
}
