"use client";

import { SelectField, toOptions } from "@/components/SelectField";
import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import { Phone, X } from "lucide-react";
import { CALL_OUTCOMES, type CallOutcome } from "@/lib/constants";
import { RequiredMark } from "@/components/RequiredMark";
import { MODAL_BODY, MODAL_PANEL } from "@/lib/modalCard";

export type CallLogTarget = {
  kind: "leads" | "customers";
  id: string;
  name: string;
  /** Missing only on a lead without a mobile, which has no call button. */
  phone?: string;
  /** Leads only — customers have no follow-up date field. */
  nextFollowUpDate?: string | null;
};

const EMPTY = {
  outcome: "Connected" as CallOutcome,
  notes: "",
  durationMinutes: "",
  nextFollowUpDate: "",
};

/**
 * Records a call that already happened.
 *
 * The follow-up date is part of this form rather than a separate step: a
 * call usually ends with "call me back Tuesday", and the server applies both
 * in one write so the note can't land without the date.
 */
export function CallLogModal({
  target,
  onOpenChange,
  onLogged,
}: {
  target: CallLogTarget | null;
  onOpenChange: (open: boolean) => void;
  onLogged: (updated: Record<string, unknown>, followUpUpdated: boolean) => void;
}) {
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = !!target;

  useEffect(() => {
    if (!open) return;
    queueMicrotask(() => {
      setForm({
        ...EMPTY,
        nextFollowUpDate: target?.nextFollowUpDate
          ? new Date(target.nextFollowUpDate).toISOString().slice(0, 10)
          : "",
      });
      setError(null);
    });
  }, [open, target?.id, target?.nextFollowUpDate]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!target) return;

    setError(null);
    setSaving(true);

    const res = await fetch(`/api/${target.kind}/${target.id}/calls`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        outcome: form.outcome,
        notes: form.notes,
        durationMinutes: form.durationMinutes || undefined,
        // Only leads carry a follow-up date; sending it for a customer
        // would be silently ignored, so don't.
        ...(target.kind === "leads"
          ? { nextFollowUpDate: form.nextFollowUpDate || null }
          : {}),
      }),
    });

    setSaving(false);

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Couldn't log this call. Please try again.");
      return;
    }

    const data = await res.json();
    onLogged(data[target.kind === "leads" ? "lead" : "customer"], data.followUpUpdated);
    onOpenChange(false);
  }

  const inputClass =
    "mt-1 block w-full rounded-brand border border-ink/10 bg-white px-3 py-2 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";
  const labelClass = "block text-sm font-medium text-ink";

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && target && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-[var(--z-modal-backdrop)] bg-ink/30 backdrop-blur-sm"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
              />
            </Dialog.Overlay>
            <Dialog.Content asChild forceMount>
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.15 }}
                className={`${MODAL_PANEL} md:w-[92vw] md:max-w-[420px] md:max-h-[85vh]`}
              >
                <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-5">
                  <div className="min-w-0">
                    <Dialog.Title className="font-heading text-base font-semibold text-ink">
                      Log a call
                    </Dialog.Title>
                    <p className="truncate text-sm text-ink-secondary">{target.name}</p>
                  </div>
                  <Dialog.Close asChild>
                    <button
                      aria-label="Close"
                      className="rounded-brand p-1.5 text-ink-secondary hover:bg-sidebar"
                    >
                      <X size={18} />
                    </button>
                  </Dialog.Close>
                </div>

                {/* Prominent and selectable — this is often read off one
                    screen and dialled on a phone. */}
                {target.phone && (
                  <div className="mx-5 mt-3 flex shrink-0 items-center gap-2.5 rounded-brand bg-sidebar/60 px-3 py-2.5">
                    <Phone size={16} className="shrink-0 text-primary" />
                    <a
                      href={`tel:${target.phone}`}
                      className="select-all font-mono text-lg font-semibold tracking-wide text-ink hover:text-primary"
                    >
                      {target.phone}
                    </a>
                  </div>
                )}

                <form
                  onSubmit={handleSubmit}
                  className="flex min-h-0 flex-1 flex-col"
                >
                  <div className={`${MODAL_BODY} space-y-3 px-5 pb-3 pt-4`}>
                  <div>
                    <label htmlFor="call-outcome" className={labelClass}>
                      Outcome
                      <RequiredMark />
                    </label>
                    <div className="mt-1">
                      <SelectField
                        ariaLabel="Call outcome"
                        value={form.outcome}
                        onValueChange={(v) => setForm((f) => ({ ...f, outcome: v as CallOutcome }))}
                        options={toOptions(CALL_OUTCOMES)}
                        triggerClassName="h-10"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="call-notes" className={labelClass}>
                      Notes
                    </label>
                    <textarea
                      id="call-notes"
                      rows={4}
                      autoFocus
                      value={form.notes}
                      onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                      placeholder="What was discussed?"
                      className={inputClass}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="call-duration" className={labelClass}>
                        Duration (min)
                      </label>
                      <input
                        id="call-duration"
                        type="number"
                        min={0}
                        max={1440}
                        value={form.durationMinutes}
                        onChange={(e) =>
                          setForm((f) => ({ ...f, durationMinutes: e.target.value }))
                        }
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    {target.kind === "leads" && (
                      <div>
                        <label htmlFor="call-followup" className={labelClass}>
                          Next follow-up
                        </label>
                        <input
                          id="call-followup"
                          type="date"
                          value={form.nextFollowUpDate}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, nextFollowUpDate: e.target.value }))
                          }
                          className={inputClass}
                        />
                      </div>
                    )}
                  </div>

                  {error && <p className="text-sm text-danger">{error}</p>}
                  </div>

                  <div className="flex shrink-0 justify-end gap-2 border-t border-ink/10 px-5 py-3">
                    <Dialog.Close asChild>
                      <button
                        type="button"
                        className="rounded-brand border border-ink/10 bg-white px-4 py-2 text-sm font-medium text-ink-secondary hover:bg-sidebar/70"
                      >
                        Cancel
                      </button>
                    </Dialog.Close>
                    <button
                      type="submit"
                      disabled={saving}
                      className="rounded-brand gradient-primary px-4 py-2 text-sm font-medium text-white shadow-sm"
                    >
                      {saving ? "Saving..." : "Log call"}
                    </button>
                  </div>
                </form>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
