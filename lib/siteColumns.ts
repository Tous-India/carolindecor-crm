import "server-only";
import { clean, pick } from "@/lib/spreadsheet";
import { parseSiteFields, type FieldResult, type SiteFieldValues } from "@/lib/recordFields";
import type { Column } from "@/lib/exportFile";
import { visibleValues, type ListKey, type Lists } from "@/lib/lists";

/**
 * The site, referral and value columns, shared by the lead and customer
 * exports, imports and templates. One list drives all six, so a file that was
 * exported can always be read back in.
 *
 * The free text behind "Other" has its own column rather than being folded
 * into the list column: "Others: Kakroi Road" would have to be guessed apart
 * again on import.
 */
const SITE_COLUMNS = [
  ["Address", "address", "text"],
  ["Sector / Society", "sector", "text"],
  ["Sector / Society (Other)", "sectorOther", "text"],
  ["City", "city", "text"],
  ["City (Other)", "cityOther", "text"],
  ["Architect", "architect", "text"],
  ["Referred By", "referredBy", "text"],
  ["Quotation Value", "quotationValue", "number"],
  ["Final Deal Value", "finalDealValue", "number"],
] as const;

export const SITE_HEADERS = SITE_COLUMNS.map(([header]) => header);

type SiteRecord = { [K in (typeof SITE_COLUMNS)[number][1]]?: string | number | null };

export function siteExportColumns<T extends SiteRecord>(): Column<T>[] {
  return SITE_COLUMNS.map(([header, key, type]) => ({
    header,
    type,
    value: (r: T) => r[key] ?? null,
  }));
}

/**
 * Reads and validates the shared columns of one spreadsheet row. Options since
 * hidden are accepted, so an older export can still be read back in.
 */
export function readSiteColumns(row: Record<string, unknown>, lists: Lists): FieldResult<SiteFieldValues> {
  return parseSiteFields(
    Object.fromEntries(SITE_COLUMNS.map(([header, key]) => [key, clean(pick(row, header))])),
    lists,
    {},
    { allowHidden: true }
  );
}

/** A value the importer will accept: `preferred`, or the first on offer if that has gone. */
export function exampleValue(lists: Lists, key: ListKey, preferred: string) {
  const values = visibleValues(lists, key);
  return values.includes(preferred) ? preferred : values[0];
}

export const siteTemplateExample = (lists: Lists): Record<(typeof SITE_HEADERS)[number], string> => ({
  Address: "House 21",
  "Sector / Society": exampleValue(lists, "sector", "Sector 14"),
  "Sector / Society (Other)": "",
  City: exampleValue(lists, "city", "Sonipat"),
  "City (Other)": "",
  Architect: "",
  "Referred By": "",
  "Quotation Value": "390000",
  "Final Deal Value": "",
});
