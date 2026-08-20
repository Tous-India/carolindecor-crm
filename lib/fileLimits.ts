/**
 * Spreadsheet import limits.
 *
 * Shared so the dialog can reject an oversized file at selection instead of
 * spending a 5MB upload to be told no. lib/importLeads.ts is server-only and
 * can't be reached from the form, hence a separate module for the two
 * constants both sides need.
 *
 * 5MB is deliberately generous rather than meaningful: a CSV that size is
 * already ~50k rows, far past the 500-row cap the importer enforces anyway.
 *
 * This file used to carry the document-upload limits too (MAX_FILE_SIZE,
 * ALLOWED_MIME_TYPES). Those went with the document feature; the import
 * limits stayed because the importer is unrelated and still uses them.
 */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const IMPORT_EXTENSIONS = [".csv", ".xlsx", ".xls"] as const;

/** Selection-time mirror of the checks the import route performs. */
export function validateImportFile(file: { name: string; size: number }): string | null {
  if (!IMPORT_EXTENSIONS.some((e) => file.name.toLowerCase().endsWith(e))) {
    return `Unsupported file type. Upload a ${IMPORT_EXTENSIONS.join(", ")} file.`;
  }
  if (file.size > MAX_IMPORT_BYTES) {
    return `File is too large (${(file.size / 1024 / 1024).toFixed(1)}MB). Maximum is 5MB.`;
  }
  return null;
}
