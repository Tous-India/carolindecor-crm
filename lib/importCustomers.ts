import "server-only";
import { CLIENT_TYPES } from "@/lib/constants";
import type { Lists } from "@/lib/lists";
import { clean, listOptions, pick, type RowError } from "@/lib/spreadsheet";
import type { SiteFieldValues } from "@/lib/recordFields";
import { readSiteColumns, SITE_HEADERS, siteTemplateExample } from "@/lib/siteColumns";

/**
 * Validation for the customer importer.
 *
 * Parsing is shared with leads (lib/spreadsheet.ts); only the column set and
 * the rules differ. Customers have far fewer importable fields than leads:
 * Total Project Value is derived from the project records, and Created is set
 * by the database, so neither is accepted here — offering a column the
 * importer then ignores is worse than not offering it.
 */

// Re-exported so a route imports limits from the module it already uses.
export { MAX_IMPORT_ROWS, MAX_IMPORT_BYTES, parseWorkbook } from "@/lib/spreadsheet";
export type { RowError } from "@/lib/spreadsheet";

/** Matches the customer export's headers, so a round-trip works. */
export const CUSTOMER_IMPORT_HEADERS = [
  "Name",
  "Phone",
  "Email",
  "Client Type",
  "Owner",
  ...SITE_HEADERS,
] as const;

export type ParsedCustomerRow = SiteFieldValues & {
  /** 1-based row number as the user sees it in their spreadsheet. */
  row: number;
  name: string;
  phone: string;
  email?: string;
  clientType?: string;
  ownerEmail?: string;
};

export function validateCustomerRows(raw: Record<string, unknown>[], lists: Lists): {
  valid: ParsedCustomerRow[];
  errors: RowError[];
} {
  const valid: ParsedCustomerRow[] = [];
  const errors: RowError[] = [];

  raw.forEach((r, i) => {
    // +2: one for the header row, one because spreadsheets are 1-based.
    const row = i + 2;
    const name = clean(pick(r, "Name"));
    const phone = clean(pick(r, "Phone"));

    if (!name) return errors.push({ row, message: "Name is required." });
    if (!phone) return errors.push({ row, message: "Phone is required." });

    const clientTypeRaw = clean(pick(r, "Client Type"));
    if (clientTypeRaw && !(CLIENT_TYPES as readonly string[]).includes(clientTypeRaw)) {
      return errors.push({
        row,
        message: `Client Type "${clientTypeRaw}" is not valid — expected one of ${listOptions(CLIENT_TYPES)}.`,
      });
    }

    const site = readSiteColumns(r, lists);
    if (!site.ok) return errors.push({ row, message: site.error });

    valid.push({
      ...site.value,
      row,
      name,
      phone,
      email: clean(pick(r, "Email")) || undefined,
      clientType: clientTypeRaw || undefined,
      ownerEmail: clean(pick(r, "Owner")) || undefined,
    });
  });

  return { valid, errors };
}

/** One example row for the downloadable template. */
export const customerTemplateExample = (lists: Lists): Record<string, string> => ({
  Name: "Anita Desai",
  Phone: "9876543210",
  Email: "anita@example.com",
  "Client Type": CLIENT_TYPES[0],
  Owner: "",
  ...siteTemplateExample(lists),
});
