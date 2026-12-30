import type { Workbook, Worksheet } from "exceljs";
import { cellValue, clean, toISO } from "@/lib/cells";
import {
  CITY_OTHER,
  NAME_NOT_RECORDED,
  PAYMENT_STAGES,
  SECTOR_OTHER,
  SOURCE_ALIASES,
  STAGES,
  type PaymentStage,
} from "@/lib/constants";
import { checkStageChange } from "@/lib/leadStage";
import type { ListKey, Lists } from "@/lib/lists";
import { isValidIndianMobile, normalisePhone } from "@/lib/phone";
import { parseMoney, parsePastDay, parseSiteFields, type SiteFieldValues } from "@/lib/recordFields";

/**
 * Plans the move of the old tracking workbook into the CRM.
 *
 * Plans only: nothing here touches a database, and nothing is guessed. A row
 * that can't be read with certainty is listed with every reason, for a person
 * to decide. The few blanks the owner has ruled on are filled as they said,
 * and each one leaves a remark. That is why this doesn't share validateRows() with the in-app
 * importer, which reads a blank stage as New and stops at the first problem.
 */

const LEADS_TAB = "Leads Tracker";
const PAYMENTS_TAB = "Payment Tracking";

/** Columns a person types into. The rest are formulas and count for nothing. */
const TYPED = [
  "Date", "Client", "Mobile", "Address", "Sector / Society", "City", "Architect", "Enquiry Source",
  "Refer By", "Lead User", "Lead Status", "Last Contacted", "Notes", "Next Follow-up Date",
  "Product Name", "Quotation Value", "Final Deal Value", "Advance Received", "Payment Mode",
  "Lost Reason", "Notes / Remarks",
] as const;
const COLUMNS = ["S.No", ...TYPED] as const;
type LeadColumn = (typeof COLUMNS)[number];

export type TrackerLeadRow = { row: number; cells: Record<LeadColumn, unknown> };
export type TrackerPaymentRow = {
  row: number;
  client: string;
  mobile: string;
  dealValue: unknown;
  payments: { stage: PaymentStage; received: unknown; date: unknown; mode: string }[];
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Tabs and headers are matched by name, ignoring case and stray spaces. */
function findTab(book: Workbook, name: string): Worksheet {
  const sheet = book.worksheets.find((s) => same(s.name, name));
  if (!sheet) throw new Error(`The workbook has no "${name}" tab.`);
  return sheet;
}

const at = (sheet: Worksheet, row: number, col: number) => cellValue(sheet.getRow(row).getCell(col).value);

export function readLeadRows(book: Workbook): TrackerLeadRow[] {
  const sheet = findTab(book, LEADS_TAB);
  const position = new Map<string, number>();
  for (let col = 1; col <= sheet.columnCount; col++) {
    const header = clean(at(sheet, 1, col)).toLowerCase();
    if (!header) continue;
    if (position.has(header)) throw new Error(`"${LEADS_TAB}" has two columns called "${header}".`);
    position.set(header, col);
  }
  const missing = COLUMNS.filter((c) => !position.has(c.toLowerCase()));
  if (missing.length) throw new Error(`"${LEADS_TAB}" is missing: ${missing.join(", ")}.`);

  const rows: TrackerLeadRow[] = [];
  for (let row = 2; row <= sheet.rowCount; row++) {
    const cells = Object.fromEntries(
      COLUMNS.map((c) => [c, at(sheet, row, position.get(c.toLowerCase())!)])
    ) as TrackerLeadRow["cells"];
    if (TYPED.some((c) => clean(cells[c]))) rows.push({ row, cells });
  }
  return rows;
}

/**
 * The payments tab has a two-row heading: the stage ("BOOKING (30%)") above
 * its Received, Received Date and Payment Mode.
 *
 * Only those three are typed. Client, mobile and deal value are formulas that
 * show the nth Won lead, so they change when leads are sorted or won out of
 * order while the money stays put. They are read as what the sheet shows, and
 * never as proof of whose payment it is.
 */
export function readPaymentRows(book: Workbook): TrackerPaymentRow[] {
  const sheet = findTab(book, PAYMENTS_TAB);
  let head = 0;
  for (let row = 1; row <= 10 && !head; row++) if (same(clean(at(sheet, row, 1)), "Customer ID")) head = row;
  if (!head) throw new Error(`"${PAYMENTS_TAB}" has no "Customer ID" heading.`);
  // The heading is merged over both rows, so the first match is the upper one.
  const column = (upper: string, lower?: string) => {
    for (let col = 1; col <= sheet.columnCount; col++) {
      const top = clean(at(sheet, head, col)).toLowerCase();
      if (!top.startsWith(upper.toLowerCase())) continue;
      if (!lower || same(clean(at(sheet, head + 1, col)), lower)) return col;
    }
    throw new Error(`"${PAYMENTS_TAB}" is missing: ${[upper, lower].filter(Boolean).join(" / ")}.`);
  };
  const client = column("Client Name");
  const mobile = column("Mobile");
  const deal = column("Final Deal Value");
  const stages = PAYMENT_STAGES.map((stage) => ({
    stage,
    received: column(stage, "Received"),
    date: column(stage, "Received Date"),
    mode: column(stage, "Payment Mode"),
  }));

  const rows: TrackerPaymentRow[] = [];
  for (let row = head + 2; row <= sheet.rowCount; row++) {
    const payments = stages
      .map((s) => ({
        stage: s.stage,
        received: at(sheet, row, s.received),
        date: at(sheet, row, s.date),
        mode: clean(at(sheet, row, s.mode)),
      }))
      .filter((p) => clean(p.received) || clean(p.date) || p.mode);
    const name = clean(at(sheet, row, client));
    if (!name && !payments.length) continue;
    rows.push({ row, client: name, mobile: clean(at(sheet, row, mobile)), dealValue: at(sheet, row, deal), payments });
  }
  return rows;
}

export type ExistingRecord = {
  kind: "lead" | "customer";
  phone?: string | null;
  /** Missing on records saved before it existed, so `phone` stands in. */
  phoneNormalized?: string | null;
  sheetKey?: string | null;
};
const phoneOf = (r: ExistingRecord) => r.phoneNormalized || normalisePhone(r.phone);
export type CrmUser = { id: string; name: string };

export type LeadToCreate = SiteFieldValues & {
  sheetKey: string;
  sheetSerial?: number;
  sheetSalesperson?: string;
  name: string;
  /** Unset when the sheet has none. */
  phone?: string;
  stage: string;
  source?: string;
  interestedIn: string[];
  /** null means unassigned. */
  owner: string | null;
  enquiryDate: string;
  lastContactedAt?: string;
  nextFollowUpDate?: string;
  lostReason?: string;
  lostNote?: string;
  notes: string[];
};

export type PlannedLead = {
  row: number;
  serial: string;
  name: string;
  phone: string;
  /** As the sheet has them, for counting against it. */
  stage: string;
  source: string;
  salesperson: string;
  /** held is waiting for something named in `waitingFor`; decide has a problem nobody has ruled on. */
  outcome: "create" | "held" | "decide" | "already imported";
  problems: string[];
  waitingFor: string[];
  /** Worth knowing, but nothing that stops the row. */
  remarks: string[];
  lead: LeadToCreate | null;
};

/**
 * What marks a row as already brought in: the mobile and the day of the
 * enquiry. Not S.No, which is a formula and renumbers when rows move.
 */
export const sheetKeyOf = (phone: string, day: string) => `${phone}:${day}`;

/**
 * The same for a row with no mobile: name and day. Rows that agree on both
 * are still separate leads, so the second and later ones are numbered.
 */
export const noMobileKeyOf = (name: string, day: string, nth = 1) =>
  `noMobile:${name.trim().toLowerCase().replace(/\s+/g, " ")}:${day}${nth > 1 ? `#${nth}` : ""}`;

/** The list's own spelling of a value, ignoring case. Never the nearest one. */
function fromList<T extends string>(raw: string, options: readonly T[]): T | undefined {
  return options.find((o) => same(o, raw));
}

const valuesOf = (lists: Lists, key: ListKey) => lists[key].map((o) => o.value);

export function planLeads(
  rows: TrackerLeadRow[],
  existing: ExistingRecord[],
  users: CrmUser[],
  lists: Lists
): PlannedLead[] {
  const imported = new Set(existing.map((r) => r.sheetKey).filter(Boolean));
  const inCrm = new Map(existing.filter(phoneOf).map((r) => [phoneOf(r), r.kind]));
  const rowsByPhone = new Map<string, number[]>();
  for (const { row, cells } of rows) {
    const phone = normalisePhone(clean(cells.Mobile));
    if (phone) rowsByPhone.set(phone, [...(rowsByPhone.get(phone) ?? []), row]);
  }

  const noMobileSeen = new Map<string, number>();
  return rows.map(({ row, cells }) => {
    const text = (c: LeadColumn) => clean(cells[c]);
    const problems: string[] = [];
    const remarks: string[] = [];
    const waitingFor: string[] = [];

    const name = text("Client") || NAME_NOT_RECORDED;
    if (!text("Client")) remarks.push(`No client name: set to "${NAME_NOT_RECORDED}"`);
    const phone = normalisePhone(text("Mobile"));
    if (!text("Mobile")) remarks.push("No mobile: left empty");
    else if (!isValidIndianMobile(phone)) problems.push("Not a valid Indian mobile number");

    const pick = <T extends string>(column: LeadColumn, options: readonly T[], aliases: Record<string, T> = {}) => {
      const raw = text(column);
      if (!raw) return undefined;
      const value = aliases[raw.toLowerCase()] ?? fromList(raw, options);
      if (!value) problems.push(`Unknown ${column}: "${raw}"`);
      return value;
    };
    const day = (column: LeadColumn, future = false) => {
      const raw = cells[column];
      if (!clean(raw)) return undefined;
      const value = toISO(raw);
      const ok = value && (future || parsePastDay(value, column).ok);
      if (!ok) problems.push(`${column} can't be right: "${value ?? clean(raw)}"`);
      return ok ? value : undefined;
    };

    const source = pick("Enquiry Source", valuesOf(lists, "source"), SOURCE_ALIASES);
    let stage = pick("Lead Status", STAGES);
    if (!text("Lead Status")) {
      // Ruled on only for rows with neither; a source but no status is new.
      if (text("Enquiry Source")) problems.push("No lead status");
      else {
        stage = "New";
        remarks.push("No lead status: set to New");
      }
    }
    if (stage === "Won") {
      waitingFor.push("Payments to be confirmed");
      if (!source) waitingFor.push("Enquiry source");
      // A won lead becomes a customer, and a customer needs one.
      if (!text("Mobile")) waitingFor.push("Mobile missing");
    } else if (!text("Enquiry Source")) remarks.push("No enquiry source: left empty");
    const sector = pick("Sector / Society", valuesOf(lists, "sector"));
    const city = pick("City", valuesOf(lists, "city"));
    if (sector === SECTOR_OTHER) remarks.push("Sector is Others, with no name given");
    if (city === CITY_OTHER) remarks.push("City is Other, with no name given");
    const lostReason = pick("Lost Reason", valuesOf(lists, "lostReason"));
    const interest = pick<string>("Product Name", [], { kitchen: "Kitchen (layout not decided)" });

    const enquiryDate = day("Date");
    if (!text("Date")) problems.push("No enquiry date");
    const lastContactedAt = day("Last Contacted");
    const nextFollowUpDate = day("Next Follow-up Date", true);

    const siteCells = {
      address: text("Address"),
      architect: text("Architect"),
      referredBy: text("Refer By"),
      sector,
      city,
      quotationValue: text("Quotation Value"),
      finalDealValue: text("Final Deal Value"),
    };
    const site = parseSiteFields(siteCells, lists, {}, { allowHidden: true });
    if (!site.ok) problems.push(site.error);

    if (stage) {
      const check = checkStageChange({
        previous: null,
        next: stage,
        given: { lostReason, lostNote: text("Notes / Remarks"), finalDealValue: text("Final Deal Value") },
        lists,
        allowHidden: true,
      });
      if (!check.ok) problems.push(check.error);
      if (stage === "Lost") remarks.push("The sheet doesn't say when it was lost");
    }

    const salesperson = text("Lead User");
    const exact = users.filter((u) => same(u.name, salesperson));
    let owner: string | null = null;
    if (!salesperson) remarks.push("No salesperson in the sheet: stays unassigned");
    else if (exact.length === 1) owner = exact[0].id;
    else {
      const near = users.filter((u) => u.name.toLowerCase().split(/\s+/).includes(salesperson.toLowerCase()));
      remarks.push(
        exact.length > 1
          ? `Several CRM users are called ${salesperson}: stays unassigned`
          : near.length
            ? `${salesperson} may be ${near.map((u) => u.name).join(" or ")}: stays unassigned until confirmed`
            : `${salesperson} has no CRM login: stays unassigned`
      );
    }

    const others = phone ? rowsByPhone.get(phone)!.filter((r) => r !== row) : [];
    if (others.length) problems.push(`Same mobile as sheet row ${others.join(", ")}`);

    let sheetKey = "";
    if (enquiryDate && phone) sheetKey = sheetKeyOf(phone, enquiryDate);
    else if (enquiryDate && !text("Mobile")) {
      const first = noMobileKeyOf(name, enquiryDate);
      const nth = (noMobileSeen.get(first) ?? 0) + 1;
      noMobileSeen.set(first, nth);
      sheetKey = noMobileKeyOf(name, enquiryDate, nth);
    }
    const done = !!sheetKey && imported.has(sheetKey);
    if (!done && phone && inCrm.has(phone)) problems.push(`Mobile already belongs to a ${inCrm.get(phone)} in the CRM`);
    // Someone may have typed the number into the sheet after the first import.
    if (!done && phone && enquiryDate && imported.has(noMobileKeyOf(name, enquiryDate))) {
      problems.push("May be a lead already imported without its mobile");
    }

    const serial = text("S.No");
    const base = { row, serial, waitingFor, name, phone, stage: text("Lead Status"), source: text("Enquiry Source"), salesperson, remarks };
    if (done) return { ...base, outcome: "already imported", problems: [], waitingFor: [], lead: null };
    if (problems.length || !site.ok || !stage || !enquiryDate) {
      return { ...base, outcome: "decide", problems, lead: null };
    }
    if (waitingFor.length) return { ...base, outcome: "held", problems, lead: null };
    return {
      ...base,
      outcome: "create",
      problems,
      lead: {
        ...site.value,
        sheetKey,
        sheetSerial: /^\d+$/.test(serial) ? Number(serial) : undefined,
        sheetSalesperson: salesperson || undefined,
        name,
        phone: phone || undefined,
        stage,
        source,
        interestedIn: interest ? [interest] : [],
        owner,
        enquiryDate,
        lastContactedAt,
        nextFollowUpDate,
        lostReason,
        notes: [text("Notes"), text("Notes / Remarks")].filter(Boolean),
      },
    };
  });
}

export type DealToConfirm = {
  row: number;
  client: string;
  mobile: string;
  dealValue: number | null;
  /** The Leads tab row showing the same client, mobile and value. */
  leadRow: number | null;
  /** Typed on the Leads tab beside the lead itself, so it moves with them. */
  advance: string;
  advanceMode: string;
  payments: { stage: PaymentStage; amount: number | null; date: string | null; mode: string }[];
  received: number;
  /** Date of the first payment, or null when only a person can say. */
  wonOn: string | null;
  warnings: string[];
};

const addUp = (amounts: (number | null)[]) => amounts.reduce<number>((sum, a) => sum + Math.round((a ?? 0) * 100), 0) / 100;

export function planDeals(leads: TrackerLeadRow[], payments: TrackerPaymentRow[], lists: Lists) {
  const won = leads.filter((l) => same(clean(l.cells["Lead Status"]), "Won"));
  const money = (raw: unknown, label: string, warnings: string[]) => {
    const parsed = parseMoney(clean(raw), label);
    if (!parsed.ok) warnings.push(parsed.error);
    return parsed.ok ? parsed.value : null;
  };

  const deals = payments.map((p): DealToConfirm => {
    const warnings: string[] = [];
    const dealValue = money(p.dealValue, "Final deal value", warnings);
    const matches = won.filter(
      (l) =>
        same(clean(l.cells.Client), p.client) &&
        normalisePhone(clean(l.cells.Mobile)) === normalisePhone(p.mobile) &&
        clean(l.cells["Final Deal Value"]) === clean(p.dealValue)
    );
    const lead = matches.length === 1 ? matches[0] : null;
    if (!lead) warnings.push("The client shown here is not exactly one Won lead on the Leads tab");

    const list = p.payments.map((x) => {
      const amount = money(x.received, `${x.stage} amount`, warnings);
      const date = clean(x.date) ? toISO(x.date) : null;
      if (amount === null) warnings.push(`${x.stage} has a date or mode but no amount`);
      if (amount !== null && !date) warnings.push(`${x.stage} payment has no readable date`);
      if (amount !== null && !fromList(x.mode, valuesOf(lists, "paymentMode"))) {
        warnings.push(x.mode ? `Unknown payment mode "${x.mode}"` : `${x.stage} payment has no mode`);
      }
      return { stage: x.stage, amount, date, mode: x.mode };
    });
    const received = addUp(list.map((x) => x.amount));
    const dates = list.flatMap((x) => (x.amount !== null && x.date ? [x.date] : [])).sort();

    const advance = lead ? clean(lead.cells["Advance Received"]) : "";
    const advanceMode = lead ? clean(lead.cells["Payment Mode"]) : "";
    if (lead) {
      if (same(advance, "Yes") !== received > 0) {
        warnings.push(
          received > 0
            ? "Money is shown here, but the Leads tab doesn't say this client paid an advance"
            : "The Leads tab says this client paid an advance, but no money is shown here"
        );
      }
      if (advanceMode && list[0]?.mode && !same(advanceMode, list[0].mode)) {
        warnings.push(`The Leads tab says ${advanceMode}, this tab says ${list[0].mode}`);
      }
      const enquiry = toISO(lead.cells.Date);
      if (enquiry && dates[0] && dates[0] < enquiry) warnings.push("The payment is dated before the enquiry");
    }
    if (dealValue !== null && received > dealValue) warnings.push("More received than the deal value");
    if (!dates.length) warnings.push("No payment, so the sheet doesn't say when it was won");

    return {
      row: p.row, client: p.client, mobile: p.mobile, dealValue, leadRow: lead?.row ?? null,
      advance, advanceMode, payments: list, received, wonOn: dates[0] ?? null, warnings,
    };
  });

  const shown = new Set(deals.map((d) => d.leadRow));
  return {
    deals,
    /** Won on the Leads tab with no line on the payments tab. */
    notShown: won.filter((l) => !shown.has(l.row)).map((l) => l.row),
    // From the Leads tab, where the value is typed.
    dealTotal: addUp(won.map((l) => money(l.cells["Final Deal Value"], "Final deal value", []))),
    receivedTotal: addUp(deals.map((d) => d.received)),
  };
}
