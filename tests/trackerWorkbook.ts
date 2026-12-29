import ExcelJS from "exceljs";

/** An invented workbook laid out like the client's: same tabs, headings and formulas. */
export type FakeLead = Partial<Record<string, string | number | Date>>;

const HEADERS = [
  "S.No", "Date", "Client ", "Mobile ", "Duplicate?", "Address", "Sector / Society", "City", "Architect ",
  "Enquiry Source", "Refer By", "Lead User", "Lead Status", "Last Contacted", "Notes", "Days Since Update",
  "Stage Alert", "Next Follow-up Date", "Product Name", "Quotation Value", "Final Deal Value",
  "Advance Received", "Payment Mode", "Lost Reason", "Notes / Remarks", "Follow-up Status", "Status Rank",
];
const STAGES = ["BOOKING (30%)", "PRODUCTION (40%)", "BEFORE INSTALLATION (25%)", "HANDOVER (5%)"];

export type FakePayment = { client: string; mobile: number; deal: number; booking?: [number, Date, string] };

export function trackerWorkbook(leads: FakeLead[], payments: FakePayment[] = []) {
  const book = new ExcelJS.Workbook();
  book.addWorksheet("How To Use").addRow(["Read me"]);
  const sheet = book.addWorksheet("Leads Tracker ");
  sheet.addRow(HEADERS);
  leads.forEach((lead, i) => {
    sheet.addRow(HEADERS.map((h) => (h === "S.No" ? { formula: "ROW()-1", result: i + 1 } : (lead[h.trim()] ?? null))));
  });
  // Formulas run far below the last lead in the real sheet, and aren't leads.
  sheet.addRow([{ formula: 'IF(B9="","",ROW()-1)', result: "" }]);

  const pay = book.addWorksheet("Payment Tracking");
  pay.addRow(["PAYMENT TRACKING"]);
  pay.addRow([]);
  const parts = ["Expected", "Received", "Received Date", "Payment Mode", "Status"];
  const plain = ["Customer ID", "Client Name", "Mobile", "Final Deal Value"];
  pay.addRow([...plain, ...STAGES.flatMap((s) => parts.map(() => s)), "Handover Date", "Total Received"]);
  pay.addRow([...plain, ...STAGES.flatMap(() => parts), "Handover Date", "Total Received"]);
  payments.forEach((p, i) => {
    const f = (result: string | number) => ({ formula: "INDEX(1)", result });
    pay.addRow([f(i + 1), f(p.client), f(p.mobile), f(p.deal), f(p.deal * 0.3), ...(p.booking ?? [null, null, null])]);
  });
  return book;
}

export const utc = (day: string) => new Date(`${day}T00:00:00Z`);
