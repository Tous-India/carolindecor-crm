import "server-only";
import ExcelJS from "exceljs";
import { formatDateUTC } from "@/lib/formatDate";

/**
 * Builds CSV and .xlsx exports server-side.
 *
 * Server-side because the client only holds the page it has fetched — an
 * export built from that would silently omit everything else. The routes
 * re-run the query so "All records" means all records the caller may see.
 */

export type ColumnType = "text" | "number" | "date";

export type Column<T> = {
  header: string;
  type: ColumnType;
  /** Return a primitive; null/undefined becomes an empty cell. */
  value: (row: T) => string | number | Date | null | undefined;
};

/**
 * YYYY-MM-DD. This is the internal transport between a route's column
 * definition and the writers below, NOT what lands in the file — the writers
 * render dates as DD/MM/YYYY, matching the display format everywhere else in
 * the app. Kept ISO in the middle because it is unambiguous to re-parse.
 */
export function toISODate(value: unknown): string | null {
  if (!value) return null;
  const d = new Date(value as string);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/**
 * RFC 4180 quoting: a field is quoted when it contains a comma, a quote or a
 * newline, and embedded quotes are doubled. Getting this wrong is how a lead
 * called `Sharma, Rahul "Raj"` silently becomes three columns.
 */
function csvCell(value: string | number | Date | null | undefined, isDate = false): string {
  if (value === null || value === undefined || value === "") return "";
  // formatDateUTC, not the local-parts formatter: this runs on the server,
  // where there is no user timezone, and the values are date-only.
  const s = isDate ? formatDateUTC(value, String(value)) : String(value);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildCsv<T>(rows: T[], columns: Column<T>[]): Buffer {
  const lines = [
    columns.map((c) => csvCell(c.header)).join(","),
    ...rows.map((row) =>
      columns.map((c) => csvCell(c.value(row), c.type === "date")).join(",")
    ),
  ];
  // CRLF per RFC 4180, and a UTF-8 BOM so Excel reads Hindi and other
  // non-ASCII names as UTF-8 instead of the system codepage — without it
  // "अंजली" opens as mojibake.
  return Buffer.from("﻿" + lines.join("\r\n") + "\r\n", "utf8");
}

export async function buildXlsx<T>(rows: T[], columns: Column<T>[], sheetName: string): Promise<Buffer> {
  return buildWorkbook([sheetOf(sheetName, rows, columns)]);
}

export type Sheet = { name: string; addTo: (book: ExcelJS.Workbook) => void };

export const sheetOf = <T>(name: string, rows: T[], columns: Column<T>[], opts: { lastRowBold?: boolean } = {}): Sheet => ({
  name,
  addTo: (book) => addSheet(book, name, rows, columns, opts.lastRowBold),
});

/** Several sheets in one file, in this order. */
export async function buildWorkbook(sheets: Sheet[]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  for (const sheet of sheets) sheet.addTo(book);
  // writeBuffer returns exceljs's own Buffer type, which is an ArrayBuffer at
  // runtime — hence the conversion rather than a cast.
  return Buffer.from(await book.xlsx.writeBuffer());
}

function addSheet<T>(book: ExcelJS.Workbook, sheetName: string, rows: T[], columns: Column<T>[], lastRowBold?: boolean) {
  // Cells are written as real types, not strings: a date typed as text can't
  // be sorted or filtered as a date, and an amount as text breaks SUM.
  const aoa: (string | number | Date | null)[][] = [
    columns.map((c) => c.header),
    ...rows.map((row) =>
      columns.map((c) => {
        const v = c.value(row);
        if (v === null || v === undefined || v === "") return null;
        if (c.type === "date") return v instanceof Date ? v : new Date(String(v));
        if (c.type === "number") return typeof v === "number" ? v : Number(v);
        return String(v);
      })
    ),
  ];

  // Frozen header row — the reason for moving off the community xlsx build,
  // which writes no <pane> element at all.
  const sheet = book.addWorksheet(sheetName, {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  for (const row of aoa) sheet.addRow(row);

  // Bold header. Also the reason for the move: cell styling is a SheetJS Pro
  // feature, so `cell.s` was silently dropped and the header came out plain.
  sheet.getRow(1).font = { bold: true };
  if (lastRowBold) sheet.getRow(aoa.length).font = { bold: true };

  // Number and date formats. Without an explicit format the date cells render
  // as the underlying serial.
  columns.forEach((col, i) => {
    if (col.type !== "date" && col.type !== "number") return;
    const column = sheet.getColumn(i + 1);
    // The cells stay real dates and numbers — only their display format is
    // set. A date written as text sorts alphabetically and breaks formulas,
    // which is exactly what a DD/MM/YYYY string in the cell would cause.
    // Whole rupees, no separator, so the value stays machine-readable while
    // Excel still right-aligns and sums it.
    column.numFmt = col.type === "date" ? "dd/mm/yyyy" : "0";
  });

  // Widest cell per column, clamped so one long value doesn't produce a
  // 200-character column.
  columns.forEach((col, i) => {
    const widest = aoa.reduce((max, row) => {
      const v = row[i];
      const len = v == null ? 0 : v instanceof Date ? 10 : String(v).length;
      return Math.max(max, len);
    }, col.header.length);
    sheet.getColumn(i + 1).width = Math.min(Math.max(widest + 2, 10), 40);
  });
}

/** carol-indecor-leads-2026-08-07.csv */
export function exportFilename(entity: string, format: "csv" | "xlsx") {
  return `carol-indecor-${entity}-${new Date().toISOString().slice(0, 10)}.${format}`;
}

/**
 * The body of an "Export selected" request. The ids are only ever ANDed with
 * the caller's own read scope, so a made-up or borrowed id adds nothing.
 */
export function parseSelectedExport(
  body: unknown
): { ok: true; ids: string[]; format: "csv" | "xlsx" } | { ok: false; error: string } {
  const { ids, format } = (body ?? {}) as { ids?: unknown; format?: unknown };
  const valid = (Array.isArray(ids) ? ids : []).filter(
    (id): id is string => typeof id === "string" && /^[a-f\d]{24}$/i.test(id)
  );
  if (!valid.length) return { ok: false, error: "No records selected" };
  return { ok: true, ids: valid, format: format === "xlsx" ? "xlsx" : "csv" };
}

export const NOTHING_TO_EXPORT = "None of the selected records can be exported. Refresh the page and try again.";

export function fileResponse(body: Buffer, filename: string, format: "csv" | "xlsx") {
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type":
        format === "csv"
          ? "text/csv; charset=utf-8"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
