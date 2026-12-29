"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Download, X } from "lucide-react";
import { MODAL_SHEET } from "@/lib/modalCard";

/**
 * Format and scope picker for a server-side export.
 *
 * The download is a plain navigation to the export route rather than a fetch
 * + blob: the browser then handles the file, the Content-Disposition filename
 * is honoured, and a large export doesn't have to be held in memory first.
 */
export function ExportDialog({
  entity,
  /** Serialised filters describing the current view. */
  viewParams,
  count,
  open: openProp,
  onOpenChange,
}: {
  entity: "leads" | "customers";
  viewParams: string;
  /** Null until the list has loaded. */
  count: number | null;
  /**
   * Drive the dialog from outside and drop the built-in trigger. The mobile
   * header opens this from a ⋯ menu, where a second visible button would be
   * the thing we were trying to remove.
   */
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
  const [format, setFormat] = useState<"csv" | "xlsx">("csv");
  const [scope, setScope] = useState<"view" | "all">("view");

  function download() {
    const params = new URLSearchParams(scope === "view" ? viewParams : "");
    params.set("format", format);
    params.set("scope", scope);
    window.location.href = `/api/${entity}/export?${params.toString()}`;
    setOpen(false);
  }

  const label = entity === "leads" ? "leads" : "customers";

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      {!controlled && (
        <Dialog.Trigger asChild>
          <button
            type="button"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-brand border border-ink/10 bg-white px-3 text-sm font-medium text-ink-secondary shadow-sm hover:bg-sidebar/70 hover:text-ink"
          >
            <Download size={15} />
            Export
          </button>
        </Dialog.Trigger>
      )}

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[var(--z-modal-backdrop)] bg-ink/30" />
        <Dialog.Content className={`${MODAL_SHEET} p-5 md:w-[min(26rem,94vw)]`}>
          <div className="mb-4 flex items-start justify-between gap-3">
            <Dialog.Title className="font-heading text-base font-semibold text-ink">
              Export {label}
            </Dialog.Title>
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

          <fieldset className="mb-4">
            <legend className="mb-1.5 text-sm font-medium text-ink">Format</legend>
            <div className="flex gap-2">
              {(["csv", "xlsx"] as const).map((f) => (
                <label
                  key={f}
                  className={`flex flex-1 cursor-pointer items-center gap-2 rounded-brand border px-3 py-2 text-sm ${
                    format === f ? "border-primary bg-primary/5 text-ink" : "border-ink/10 text-ink-secondary"
                  }`}
                >
                  <input
                    type="radio"
                    name="format"
                    checked={format === f}
                    onChange={() => setFormat(f)}
                    className="h-4 w-4 accent-primary"
                  />
                  {f === "csv" ? "CSV" : "Excel (.xlsx)"}
                </label>
              ))}
            </div>
            {/* Dates are written DD/MM/YYYY in both. In the .xlsx they are
                real date values, so Excel shows them correctly wherever it
                runs; in a CSV they are just text, and Excel reads that text
                using the machine's locale. Worth saying once here rather
                than leaving someone to discover 10/08 as 8 October. */}
            {format === "csv" && (
              <p className="mt-2 text-xs text-ink-secondary">
                Dates are written as DD/MM/YYYY. A CSV carries no date type, so Excel on a
                US-locale machine may read 10/08/2026 as 8 October. Choose Excel (.xlsx) if
                that matters — it stores real dates.
              </p>
            )}
          </fieldset>

          <fieldset className="mb-4">
            <legend className="mb-1.5 text-sm font-medium text-ink">Scope</legend>
            <div className="space-y-2">
              <label
                className={`flex cursor-pointer items-start gap-2 rounded-brand border px-3 py-2 ${
                  scope === "view" ? "border-primary bg-primary/5" : "border-ink/10"
                }`}
              >
                <input
                  type="radio"
                  name="scope"
                  checked={scope === "view"}
                  onChange={() => setScope("view")}
                  className="mt-0.5 h-4 w-4 accent-primary"
                />
                <span className="text-sm text-ink">
                  Current view
                  <span className="mt-0.5 block text-xs text-ink-secondary">
                    Applies the filters you have set
                    {count === null
                      ? "."
                      : ` — ${count} ${count === 1 ? "record" : "records"} on screen.`}
                  </span>
                </span>
              </label>

              <label
                className={`flex cursor-pointer items-start gap-2 rounded-brand border px-3 py-2 ${
                  scope === "all" ? "border-primary bg-primary/5" : "border-ink/10"
                }`}
              >
                <input
                  type="radio"
                  name="scope"
                  checked={scope === "all"}
                  onChange={() => setScope("all")}
                  className="mt-0.5 h-4 w-4 accent-primary"
                />
                <span className="text-sm text-ink">
                  All records
                  <span className="mt-0.5 block text-xs text-ink-secondary">
                    Everything you have access to, ignoring the filters —
                    {entity === "leads" ? " including leads already converted to customers." : " including every record."}
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          <p className="mb-4 text-xs text-ink-secondary">
            Generated on the server, so it includes every matching record — not just the rows
            currently loaded.
          </p>

          <div className="flex justify-end gap-2">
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
              onClick={download}
              className="inline-flex items-center gap-1.5 rounded-brand gradient-primary px-3.5 py-2 text-sm font-medium text-white"
            >
              <Download size={15} />
              Download
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
