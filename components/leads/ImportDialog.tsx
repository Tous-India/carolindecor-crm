"use client";

import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, Download, Upload, X } from "lucide-react";
import { validateImportFile } from "@/lib/fileLimits";
import { MODAL_PANEL } from "@/lib/modalCard";
import type { DuplicateMatch } from "@/lib/duplicates";
import { DuplicateMatchList } from "@/components/DuplicateWarning";

type RowError = { row: number; message: string };
type DuplicateDetail = { inFile: boolean; matches: DuplicateMatch[] };
type Preview = {
  totalRows: number;
  validCount: number;
  errors: RowError[];
  duplicateRows: number[];
  duplicateDetails?: Record<number, DuplicateDetail>;
  unmatchedOwners: string[];
  rows: Record<string, unknown>[];
};

/**
 * Spreadsheet importer for leads.
 *
 * Always previews before writing. The parse and validation happen on the
 * server (POST .../import/preview) and nothing is created until the user
 * confirms — an import that half-happens because row 40 was malformed is
 * worse than one that refuses to start.
 */
export function ImportDialog({
  entity = "leads",
  onImported,
  open: openProp,
  onOpenChange,
}: {
  /** Which importer to talk to. The two differ only in their routes and
   *  their column set, so one dialog serves both. */
  entity?: "leads" | "customers";
  onImported: (message: string) => void;
  /** See ExportDialog — controlled so the mobile ⋯ menu can open it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const controlled = openProp !== undefined;
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlled ? openProp : internalOpen;
  const setOpen = (next: boolean) => {
    if (controlled) onOpenChange?.(next);
    else setInternalOpen(next);
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [filename, setFilename] = useState("");
  /** Duplicate rows the user has chosen not to import. */
  const [skipRows, setSkipRows] = useState<Set<number>>(new Set());
  const fileRef = useRef<HTMLInputElement>(null);
  const noun = entity === "leads" ? "leads" : "customers";

  function reset() {
    setPreview(null);
    setError(null);
    setFilename("");
    setSkipRows(new Set());
  }

  async function upload(file: File) {
    // Reject at selection rather than spending a 5MB upload to be told no.
    // Same rules the route applies, from the shared module.
    const localError = validateImportFile(file);
    if (localError) {
      setError(localError);
      setPreview(null);
      setFilename(file.name);
      return;
    }

    setBusy(true);
    setError(null);
    setFilename(file.name);

    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/${entity}/import/preview`, { method: "POST", body: fd });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Could not read that file.");
        setPreview(null);
        return;
      }
      setPreview(await res.json());
    } catch {
      // A rejected fetch — dropped connection, aborted request — used to
      // escape this function with `busy` still true, which left the file
      // chooser disabled for good and forced the user to reopen the dialog.
      setError("Could not reach the server. Check your connection and try again.");
      setPreview(null);
    } finally {
      // Always clears, on every path.
      setBusy(false);
    }
  }

  async function confirmImport() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const rows = preview.rows.filter((r) => !skipRows.has(Number(r.row)));
      const res = await fetch(`/api/${entity}/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "The import failed.");
        return;
      }

      const data = await res.json();
      const parts = [`${data.imported} imported`];
      if (data.skipped) parts.push(`${data.skipped} skipped`);
      if (skipRows.size) parts.push(`${skipRows.size} duplicates deselected`);
      onImported(parts.join(", "));
      reset();
      setOpen(false);
    } catch {
      setError("Could not reach the server. Nothing was imported.");
    } finally {
      setBusy(false);
    }
  }

  const dupCount = preview ? preview.duplicateRows.filter((r) => !skipRows.has(r)).length : 0;
  const willImport = preview ? preview.rows.length - skipRows.size : 0;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      {!controlled && (
        <Dialog.Trigger asChild>
          <button
            type="button"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-brand border border-ink/10 bg-white px-3 text-sm font-medium text-ink-secondary shadow-sm hover:bg-sidebar/70 hover:text-ink"
          >
            <Upload size={15} />
            Import
          </button>
        </Dialog.Trigger>
      )}

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[var(--z-modal-backdrop)] bg-ink/30" />
        <Dialog.Content className={`${MODAL_PANEL} md:w-[min(46rem,94vw)] md:max-h-[85vh]`}>
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-ink/10 px-5 py-4">
            <div>
              <Dialog.Title className="font-heading text-base font-semibold text-ink">
                Import {noun}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-sm text-ink-secondary">
                CSV, XLSX or XLS. Up to 500 rows and 5MB. Only the first sheet is read, and
                documents can&rsquo;t be imported.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="rounded-brand p-1.5 text-ink-secondary hover:bg-sidebar hover:text-ink"
              >
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {!preview ? (
              <>
                <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-ink-secondary">Start from a template:</span>
                  {(["csv", "xlsx"] as const).map((f) => (
                    <a
                      key={f}
                      href={`/api/${entity}/import/template?format=${f}`}
                      className="inline-flex items-center gap-1 rounded-brand border border-ink/10 px-2.5 py-1 text-xs font-medium text-ink-secondary hover:bg-sidebar/70 hover:text-ink"
                    >
                      <Download size={12} />
                      {f.toUpperCase()}
                    </a>
                  ))}
                </div>

                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void upload(f);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => fileRef.current?.click()}
                  className="flex w-full flex-col items-center gap-2 rounded-brand border border-dashed border-ink/20 bg-sidebar/30 px-6 py-10 text-sm text-ink-secondary hover:bg-sidebar/50 disabled:opacity-60"
                >
                  <Upload size={20} />
                  {busy ? "Reading..." : "Choose a file"}
                </button>
              </>
            ) : (
              <>
                <p className="mb-3 text-sm text-ink">
                  <span className="font-medium">{filename}</span> — {preview.totalRows} rows read,{" "}
                  <span className="font-medium text-success">{preview.validCount} valid</span>
                  {preview.errors.length > 0 && (
                    <>
                      ,{" "}
                      <span className="font-medium text-danger">
                        {preview.errors.length} with errors
                      </span>
                    </>
                  )}
                  .
                </p>

                {preview.unmatchedOwners.length > 0 && (
                  <p className="mb-3 rounded-brand bg-butter/60 px-3 py-2 text-xs text-ink">
                    These owner emails didn&rsquo;t match a member, so those leads will be assigned
                    to you: {preview.unmatchedOwners.join(", ")}
                  </p>
                )}

                {preview.duplicateRows.length > 0 && (
                  <div className="mb-3 rounded-brand border border-warning/30 bg-warning/10 p-3">
                    <p className="flex items-start gap-2 text-xs text-ink">
                      <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" />
                      <span>
                        {preview.duplicateRows.length} row
                        {preview.duplicateRows.length === 1 ? "" : "s"} have a mobile number that
                        is already in the CRM or repeats an earlier row. They will be imported as
                        new {noun} unless you deselect them.
                      </span>
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {preview.duplicateRows.map((r) => (
                        <label
                          key={r}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-brand border border-ink/10 bg-white px-2 py-0.5 text-[11px]"
                        >
                          <input
                            type="checkbox"
                            checked={!skipRows.has(r)}
                            onChange={() =>
                              setSkipRows((prev) => {
                                const next = new Set(prev);
                                if (next.has(r)) next.delete(r);
                                else next.add(r);
                                return next;
                              })
                            }
                            className="h-3 w-3 accent-primary"
                          />
                          Row {r}
                        </label>
                      ))}
                    </div>
                    {preview.duplicateDetails && (
                      <ul className="mt-2 space-y-1.5">
                        {preview.duplicateRows.map((r) => {
                          const detail = preview.duplicateDetails?.[r];
                          if (!detail) return null;
                          return (
                            <li key={r} className="text-[11px] text-ink-secondary">
                              <span className="font-medium text-ink">Row {r}:</span>{" "}
                              {detail.inFile && <span>repeats an earlier row in this file. </span>}
                              {detail.matches.length > 0 && (
                                <DuplicateMatchList matches={detail.matches} inline />
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                )}

                {preview.errors.length > 0 && (
                  <div className="mb-3 rounded-brand border border-danger/25 bg-danger/5 p-3">
                    <p className="mb-1.5 text-xs font-medium text-ink">
                      These rows will be skipped:
                    </p>
                    <ul className="space-y-1">
                      {preview.errors.slice(0, 30).map((e) => (
                        <li key={e.row} className="text-xs text-ink-secondary">
                          <span className="font-medium text-ink">Row {e.row}:</span> {e.message}
                        </li>
                      ))}
                      {preview.errors.length > 30 && (
                        <li className="text-xs text-ink-secondary">
                          …and {preview.errors.length - 30} more.
                        </li>
                      )}
                    </ul>
                  </div>
                )}
              </>
            )}

          </div>

          {/* Outside the scroll, next to the buttons that caused it: at the
              bottom of a long preview it would be out of sight. */}
          {error && (
            <p
              role="alert"
              className="shrink-0 border-t border-danger/20 bg-danger/5 px-5 py-2.5 text-sm text-danger"
            >
              {error}
            </p>
          )}

          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-ink/10 px-5 py-3.5">
            <button
              type="button"
              onClick={reset}
              disabled={!preview || busy}
              className="rounded-brand px-3 py-2 text-sm font-medium text-ink-secondary hover:bg-sidebar/70 disabled:opacity-40"
            >
              Choose another file
            </button>
            <div className="flex items-center gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-brand px-3 py-2 text-sm font-medium text-ink-secondary hover:bg-sidebar/70"
                >
                  Cancel
                </button>
              </Dialog.Close>
              <button
                type="button"
                onClick={confirmImport}
                disabled={!preview || busy || willImport === 0}
                className="rounded-brand gradient-primary px-3.5 py-2 text-sm font-medium text-white"
              >
                {busy
                  ? "Importing..."
                  : `Import ${willImport} lead${willImport === 1 ? "" : "s"}${dupCount ? ` (${dupCount} dup)` : ""}`}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
