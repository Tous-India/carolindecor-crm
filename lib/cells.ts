/**
 * Reading single spreadsheet cells. Kept apart from lib/spreadsheet.ts, which
 * is server-only, so scripts and tests read a cell exactly as the app does.
 */

/**
 * Excel stores dates as a serial number counting from 1899-12-30. A cell read
 * without conversion arrives as 45678, which would be stored as a nonsense
 * date. SheetJS gives us a Date when cellDates is on; this handles the rest.
 */
function excelSerialToDate(serial: number): Date {
  return new Date(Math.round((serial - 25569) * 86400 * 1000));
}

export function toISO(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  if (typeof value === "number") {
    const d = excelSerialToDate(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  const s = String(value).trim();
  if (!s) return null;
  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : s;
  }
  // DD/MM/YYYY — day first, because that is what the rest of the app shows.
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const [, dd, mm, yyyy] = m;
    const d = new Date(Date.UTC(+yyyy, +mm - 1, +dd));
    if (Number.isNaN(d.getTime()) || d.getUTCMonth() !== +mm - 1) return null;
    return d.toISOString().slice(0, 10);
  }
  return null;
}

/**
 * exceljs cell values are not always scalars — a formula cell is
 * { formula, result }, a hyperlink is { text, hyperlink }, styled text is
 * { richText: [...] }. Flatten to what the validators expect, leaving Date
 * and number alone so toISO() and Number() still see real types.
 */
export function cellValue(v: unknown): unknown {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) {
      return o.richText.map((r) => String((r as { text?: string }).text ?? "")).join("");
    }
    if ("result" in o) return cellValue(o.result);
    if ("text" in o) return String(o.text ?? "");
    if ("error" in o) return "";
    return "";
  }
  return v;
}

export const clean = (v: unknown) => String(v ?? "").trim();
