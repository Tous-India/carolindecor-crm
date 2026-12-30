"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import { RequiredMark } from "@/components/RequiredMark";
import { SelectField, toOptions } from "@/components/SelectField";
import { useLists } from "@/components/providers/SettingsProvider";
import { formValues } from "@/lib/lists";
import { LOST_REASON_OTHER, type Stage } from "@/lib/constants";
import { checkStageChange } from "@/lib/leadStage";
import { MODAL_SHEET } from "@/lib/modalCard";

/** What gets sent alongside the stage. */
export type StageOutcome = { finalDealValue?: string; lostReason?: string; lostNote?: string };

type Request = {
  stage: "Won" | "Lost";
  title: string;
  message?: string;
  confirmLabel?: string;
  /** Already recorded on the lead: shown filled in, so it's confirmed not retyped. */
  finalDealValue?: number | null;
};

const Context = createContext<((request: Request) => Promise<StageOutcome | null>) | null>(null);

const inputClass =
  "mt-1 block w-full rounded-brand border border-ink/10 bg-white px-3 py-2 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";
const labelClass = "block text-sm font-medium text-ink";

/** The two Lost fields — used in this dialog and inline in the edit form. */
export function LostFields({
  reason,
  note,
  required = true,
  onChange,
}: {
  reason: string;
  note: string;
  required?: boolean;
  onChange: (patch: { lostReason?: string; lostNote?: string }) => void;
}) {
  const lists = useLists();
  const noteRequired = reason === LOST_REASON_OTHER;
  return (
    <>
      <div>
        <label className={labelClass}>
          Lost Reason
          {required && <RequiredMark />}
        </label>
        <div className="mt-1">
          <SelectField
            ariaLabel="Lost reason"
            value={reason}
            onValueChange={(lostReason) => onChange({ lostReason })}
            placeholder="Select a reason"
            options={toOptions(formValues(lists, "lostReason", reason))}
            triggerClassName="h-10"
          />
        </div>
      </div>
      <div>
        <label htmlFor="lost-note" className={labelClass}>
          Lost Note
          {noteRequired && <RequiredMark />}
        </label>
        <input
          id="lost-note"
          value={note}
          required={noteRequired}
          maxLength={500}
          onChange={(e) => onChange({ lostNote: e.target.value })}
          className={inputClass}
        />
      </div>
    </>
  );
}

/**
 * Asks for what Won or Lost requires, from wherever the stage is changed —
 * the row dropdown, the bulk bar, Convert, the board:
 *
 *   const outcome = await askOutcome({ stage: "Lost", title: "…" });
 *   if (!outcome) return; // cancelled, nothing changes
 *
 * Same promise shape as ConfirmDialog. The check it runs is the server's own
 * (lib/leadStage), so the two can't disagree about what is missing.
 */
export function StageOutcomeProvider({ children }: { children: React.ReactNode }) {
  const lists = useLists();
  const [request, setRequest] = useState<Request | null>(null);
  const [form, setForm] = useState({ finalDealValue: "", lostReason: "", lostNote: "" });
  const [error, setError] = useState<string | null>(null);
  const resolver = useRef<((value: StageOutcome | null) => void) | null>(null);

  const ask = useCallback((next: Request) => {
    resolver.current?.(null);
    setForm({ finalDealValue: next.finalDealValue?.toString() ?? "", lostReason: "", lostNote: "" });
    setError(null);
    setRequest(next);
    return new Promise<StageOutcome | null>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  function settle(result: StageOutcome | null) {
    resolver.current?.(result);
    resolver.current = null;
    setRequest(null);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // React events bubble through portals; the form underneath must not submit.
    e.stopPropagation();
    if (!request) return;
    const given: StageOutcome =
      request.stage === "Won"
        ? { finalDealValue: form.finalDealValue }
        : { lostReason: form.lostReason, lostNote: form.lostNote };
    const check = checkStageChange({ previous: null, next: request.stage, given, lists });
    if (!check.ok) {
      setError(check.error);
      return;
    }
    settle(given);
  }

  return (
    <Context.Provider value={ask}>
      {children}
      <Dialog.Root
        open={!!request}
        onOpenChange={(next) => {
          if (!next) settle(null);
        }}
      >
        <AnimatePresence>
          {request && (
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
              <Dialog.Content asChild forceMount aria-describedby={undefined}>
                <motion.div
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.15 }}
                  className={`${MODAL_SHEET} p-5 md:max-w-sm`}
                >
                  <Dialog.Title className="font-heading text-base font-semibold text-ink">
                    {request.title}
                  </Dialog.Title>
                  {request.message && (
                    <p className="mt-1 text-sm text-ink-secondary">{request.message}</p>
                  )}
                  <form onSubmit={handleSubmit} noValidate className="mt-4 space-y-3">
                    {request.stage === "Won" ? (
                      <div>
                        <label htmlFor="outcome-deal-value" className={labelClass}>
                          Final Deal Value (₹)
                          <RequiredMark />
                        </label>
                        <input
                          id="outcome-deal-value"
                          autoFocus
                          inputMode="decimal"
                          value={form.finalDealValue}
                          onChange={(e) => setForm((f) => ({ ...f, finalDealValue: e.target.value }))}
                          className={`${inputClass} font-mono`}
                        />
                      </div>
                    ) : (
                      <LostFields
                        reason={form.lostReason}
                        note={form.lostNote}
                        onChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
                      />
                    )}
                    {error && (
                      <p role="alert" className="text-sm text-danger">
                        {error}
                      </p>
                    )}
                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => settle(null)}
                        className="rounded-brand border border-ink/10 bg-white px-4 py-2 text-sm font-medium text-ink-secondary transition-colors hover:bg-sidebar/70"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="rounded-brand gradient-primary px-4 py-2 text-sm font-medium text-white shadow-sm"
                      >
                        {request.confirmLabel ?? `Mark as ${request.stage}`}
                      </button>
                    </div>
                  </form>
                </motion.div>
              </Dialog.Content>
            </Dialog.Portal>
          )}
        </AnimatePresence>
      </Dialog.Root>
    </Context.Provider>
  );
}

export function useStageOutcome() {
  const ask = useContext(Context);
  if (!ask) throw new Error("useStageOutcome must be used inside StageOutcomeProvider");
  return ask;
}

export function needsOutcome(stage: Stage): stage is "Won" | "Lost" {
  return stage === "Won" || stage === "Lost";
}
