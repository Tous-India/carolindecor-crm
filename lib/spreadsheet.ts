import "server-only";
import ExcelJS from "exceljs";
import { cellValue } from "@/lib/cells";

/**
 * Spreadsheet reading shared by the lead and customer importers.
 *
 * Extracted from the lead importer when customers gained one: two copies of
 * a CSV parser is how the fixed one and the broken one end up side by side,
 * and this one carries hard-won detail — see parseCsv and parseWorkbook.
 *
 * Parsing happens server-side for both formats: .xlsx is a zip a browser
 * cannot read without shipping a whole spreadsheet library to the client.
 *
 * Nothing here writes. It produces a plan the user confirms.
 */

export const MAX_IMPORT_ROWS = 500;
// Defined in lib/fileLimits.ts so the dialog shares it — this module is
// server-only and unreachable from a form component.
export { MAX_IMPORT_BYTES } from "@/lib/fileLimits";

// Defined in lib/cells.ts, which scripts can import and this file can't be.
export { clean, toISO } from "@/lib/cells";

export type RowError = { row: number; message: string };

/**
 * Splits CSV text into rows, per RFC 4180.
 *
 * Hand-rolled rather than delegated. The previous library counted a UTF-8 BOM
 * as characters and, worse, reformatted anything it decided was a date —
 * "2026-09-15" came back "9/15/26", which is month-first and unparseable, and
 * because one bad date rejects a whole row it silently failed every other
 * field on it. Values here come back as untouched strings; toISO() and
 * Number() do the interpreting, where the rules are visible.
 */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;

  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };

  while (i < text.length) {
    const ch = text[i];

    if (quoted) {
      if (ch === '"') {
        // A doubled quote inside a quoted field is one literal quote.
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }

    if (ch === '"') {
      quoted = true;
      i += 1;
    } else if (ch === ",") {
      endField();
      i += 1;
    } else if (ch === "\n") {
      endRow();
      i += 1;
    } else if (ch === "\r") {
      // CRLF, or a lone CR from an old Mac encoder — both end the row.
      endRow();
      i += text[i + 1] === "\n" ? 2 : 1;
    } else {
      field += ch;
      i += 1;
    }
  }
  // A trailing newline leaves nothing pending; anything else is a final row.
  if (field !== "" || row.length) endRow();

  return rows;
}

/** Turns a header row plus body rows into keyed objects. */
function toObjects(rows: unknown[][]): Record<string, unknown>[] {
  if (!rows.length) return [];
  const headers = (rows[0] ?? []).map((h) => String(h ?? "").trim());
  return rows.slice(1).map((r) => {
    const obj: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      if (!h) return;
      obj[h] = r[i] ?? "";
    });
    return obj;
  });
}

/** Reads the FIRST sheet only — the UI says so. */
export async function parseWorkbook(
  buffer: Buffer,
  filename: string
): Promise<Record<string, unknown>[]> {
  const isCsv = /.csv$/i.test(filename);

  // Strip a leading UTF-8 BOM before parsing. Our own export writes one
  // (Excel needs it for non-ASCII), and a reader that counts those three
  // bytes as characters turns the first header "Name" into "me", after which
  // every row fails "Name is required" — the export -> import round trip
  // broken end to end.
  let body = buffer;
  if (body.length >= 3 && body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf) {
    body = body.subarray(3);
  }

  if (isCsv) return toObjects(parseCsv(body.toString("utf8")));

  const book = new ExcelJS.Workbook();
  await book.xlsx.load(
    body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer
  );
  const sheet = book.worksheets[0];
  if (!sheet) return [];

  const rows: unknown[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    // exceljs row values are 1-based with a hole at index 0.
    const values = (row.values as unknown[]).slice(1);
    rows.push(values.map(cellValue));
  });
  return toObjects(rows);
}

/** Header lookup that tolerates a stray BOM and casing differences. */
export function pick(row: Record<string, unknown>, header: string): unknown {
  if (header in row) return row[header];
  const key = Object.keys(row).find(
    (k) => k.replace(/^﻿/, "").trim().toLowerCase() === header.toLowerCase()
  );
  return key ? row[key] : "";
}

export function listOptions(options: readonly string[]) {
  return options.join(", ");
}
