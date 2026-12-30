import "server-only";
import { clean, listOptions, pick, toISO, type RowError } from "@/lib/spreadsheet";
import {
  CLIENT_TYPES,
  SOURCE_ALIASES,
  STAGES,
} from "@/lib/constants";
import { findOption, parseInterestedIn, visibleValues, type Lists } from "@/lib/lists";
import { checkStageChange } from "@/lib/leadStage";
import { parsePastDay, type SiteFieldValues } from "@/lib/recordFields";
import { exampleValue, readSiteColumns, SITE_HEADERS, siteTemplateExample } from "@/lib/siteColumns";

/**
 * Parsing and validation for the lead importer.
 *
 * Parsing happens server-side for both formats: .xlsx is a zip that a browser
 * can't read without shipping the whole SheetJS bundle to the client, and
 * doing it here keeps one implementation for both.
 *
 * Nothing here writes. It produces a plan the user confirms — an import that
 * half-happens because row 40 was malformed is far worse than one that
 * refuses to start.
 */

// Re-exported so the routes and the dialog keep one import path each.
export { MAX_IMPORT_ROWS, MAX_IMPORT_BYTES, parseWorkbook } from "@/lib/spreadsheet";
export type { RowError } from "@/lib/spreadsheet";

/** Column headers, matching the export exactly so a round-trip works. */
export const IMPORT_HEADERS = [
  "Name",
  "Phone",
  "Email",
  "Client Type",
  "Stage",
  "Source",
  "Interested In",
  "Owner",
  "Estimated Budget",
  "Next Follow-up",
  "Hot",
  ...SITE_HEADERS,
  "Lost Reason",
  "Lost Note",
  "Enquiry Date",
  "Last Contacted",
] as const;

export type ParsedRow = SiteFieldValues & {
  lostReason?: string;
  lostNote?: string;
  /** YYYY-MM-DD */
  enquiryDate?: string;
  lastContactedAt?: string;
  /** 1-based row number as the user sees it in their spreadsheet. */
  row: number;
  name: string;
  phone: string;
  email?: string;
  clientType?: string;
  stage?: string;
  source: string;
  interestedIn: string[];
  ownerEmail?: string;
  estimatedBudget?: number;
  nextFollowUpDate?: string;
  isHot: boolean;
};


/**
 * Every value from a list may be one since hidden or renamed, so that a file
 * exported earlier can be read back in.
 */
export function validateRows(raw: Record<string, unknown>[], lists: Lists): {
  valid: ParsedRow[];
  errors: RowError[];
} {
  const valid: ParsedRow[] = [];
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

    const sourceText = clean(pick(r, "Source"));
    const sourceRaw = (
      findOption(lists, "source", sourceText) ??
      findOption(lists, "source", SOURCE_ALIASES[sourceText.toLowerCase()] ?? "")
    )?.value;
    if (!sourceText) return errors.push({ row, message: "Source is required." });
    if (!sourceRaw) {
      return errors.push({
        row,
        message: `Source "${sourceText}" is not valid — expected one of ${listOptions(visibleValues(lists, "source"))}.`,
      });
    }

    const stageRaw = clean(pick(r, "Stage"));
    if (stageRaw && !(STAGES as readonly string[]).includes(stageRaw)) {
      return errors.push({
        row,
        message: `Stage "${stageRaw}" is not valid — expected one of ${listOptions(STAGES)}.`,
      });
    }

    const interestedRaw = clean(pick(r, "Interested In"));
    const interestedText = interestedRaw
      ? interestedRaw.split(";").map((s) => s.trim()).filter(Boolean)
      : [];
    const badInterest = interestedText.find((v) => !findOption(lists, "interestedIn", v));
    if (badInterest) {
      return errors.push({
        row,
        message: `Interested In "${badInterest}" is not valid — expected one of ${listOptions(visibleValues(lists, "interestedIn"))} (separate multiple with ";").`,
      });
    }

    const interested = parseInterestedIn(interestedText, lists, { allowHidden: true });
    if (!interested.ok) return errors.push({ row, message: interested.error });

    const potRaw = clean(pick(r, "Estimated Budget"));
    let estimatedBudget: number | undefined;
    if (potRaw) {
      // Tolerate what a human might type even though the export never emits
      // it — a rejected row over a stray comma helps nobody.
      const n = Number(potRaw.replace(/[₹,\s]/g, ""));
      if (!Number.isFinite(n)) {
        return errors.push({
          row,
          message: `Estimated Budget "${potRaw}" is not a number.`,
        });
      }
      estimatedBudget = Math.round(n);
    }

    const followRaw = pick(r, "Next Follow-up");
    let nextFollowUpDate: string | undefined;
    if (clean(followRaw)) {
      const iso = toISO(followRaw);
      if (!iso) {
        return errors.push({
          row,
          message: `Next Follow-up "${clean(followRaw)}" is not a valid date — use YYYY-MM-DD or DD/MM/YYYY.`,
        });
      }
      nextFollowUpDate = iso;
    }

    const site = readSiteColumns(r, lists);
    if (!site.ok) return errors.push({ row, message: site.error });

    const days: { enquiryDate?: string; lastContactedAt?: string } = {};
    for (const [header, key] of [
      ["Enquiry Date", "enquiryDate"],
      ["Last Contacted", "lastContactedAt"],
    ] as const) {
      const cell = pick(r, header);
      if (!clean(cell)) continue;
      const iso = toISO(cell);
      const day = parsePastDay(iso ?? clean(cell), header);
      if (!iso || !day.ok) {
        return errors.push({
          row,
          message: `${header} "${clean(cell)}" is not a valid past date — use YYYY-MM-DD or DD/MM/YYYY.`,
        });
      }
      days[key] = iso;
    }

    // A lead can't arrive as Won or Lost with less than the forms ask for.
    const lost = {
      lostReason: clean(pick(r, "Lost Reason")) || undefined,
      lostNote: clean(pick(r, "Lost Note")) || undefined,
    };
    const stageCheck = checkStageChange({
      previous: null,
      next: stageRaw || "New",
      given: { ...lost, finalDealValue: site.value.finalDealValue },
      lists,
      allowHidden: true,
    });
    if (!stageCheck.ok) return errors.push({ row, message: stageCheck.error });

    const hotRaw = clean(pick(r, "Hot")).toLowerCase();

    valid.push({
      ...site.value,
      ...days,
      ...(stageRaw === "Lost" ? { ...lost, lostReason: stageCheck.set.lostReason } : {}),
      row,
      name,
      phone,
      email: clean(pick(r, "Email")) || undefined,
      clientType: clientTypeRaw || undefined,
      stage: stageRaw || undefined,
      source: sourceRaw,
      interestedIn: interested.value,
      ownerEmail: clean(pick(r, "Owner")) || undefined,
      estimatedBudget,
      nextFollowUpDate,
      isHot: ["yes", "true", "1", "y"].includes(hotRaw),
    });
  });

  return { valid, errors };
}

/** One example row, so the template shows the expected shape of each column. */
export const leadTemplateExample = (lists: Lists): Record<string, string> => ({
  Name: "Rahul Sharma",
  Phone: "9876543210",
  Email: "rahul@example.com",
  "Client Type": "Homeowner",
  Stage: "New",
  Source: exampleValue(lists, "source", "Referral"),
  "Interested In": [
    ...new Set([
      exampleValue(lists, "interestedIn", "L-Shaped Kitchen"),
      exampleValue(lists, "interestedIn", "Sliding Door Wardrobe"),
    ]),
  ].join("; "),
  Owner: "priya.nair@carolindecor.com",
  "Estimated Budget": "350000",
  "Next Follow-up": "2026-09-15",
  Hot: "No",
  ...siteTemplateExample(lists),
  "Lost Reason": "",
  "Lost Note": "",
  "Enquiry Date": "2026-09-01",
  "Last Contacted": "",
});
