"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle } from "lucide-react";
import { MODAL_SHEET } from "@/lib/modalCard";

export type ConfirmOptions = {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button, for deletes and other irreversible actions. */
  destructive?: boolean;
};

type Ctx = (options: ConfirmOptions) => Promise<boolean>;

const Context = createContext<Ctx | null>(null);

/**
 * One dialog for the whole app, driven imperatively:
 *
 *   const confirm = useConfirm();
 *   if (!(await confirm({ title: "Delete this lead?", destructive: true }))) return;
 *
 * The promise-returning shape is deliberate — it drops straight into the
 * `if (!confirm(...)) return;` guards that native confirm() left behind,
 * so call sites keep their control flow instead of being rewritten around
 * callbacks and per-site dialog state.
 */
export function ConfirmDialogProvider({ children }: { children: React.ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback((next: ConfirmOptions) => {
    setOptions(next);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  function settle(result: boolean) {
    resolver.current?.(result);
    resolver.current = null;
    setOptions(null);
  }

  return (
    <Context.Provider value={confirm}>
      {children}

      <Dialog.Root
        open={!!options}
        // Covers Escape, the overlay click, and the close button — all of
        // which must resolve the promise, or an awaiting caller hangs.
        onOpenChange={(next) => {
          if (!next) settle(false);
        }}
      >
        <AnimatePresence>
          {options && (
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
                  className={`${MODAL_SHEET} p-5 md:max-w-sm`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-brand ${
                        options.destructive
                          ? "bg-danger/10 text-danger"
                          : "bg-primary/10 text-primary"
                      }`}
                    >
                      <AlertTriangle size={17} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <Dialog.Title className="font-heading text-sm font-semibold text-ink">
                        {options.title}
                      </Dialog.Title>
                      {options.message && (
                        <Dialog.Description className="mt-1 text-sm text-ink-secondary">
                          {options.message}
                        </Dialog.Description>
                      )}
                    </div>
                  </div>

                  <div className="mt-5 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => settle(false)}
                      className="rounded-brand border border-ink/10 bg-white px-4 py-2 text-sm font-medium text-ink-secondary transition-colors hover:bg-sidebar/70"
                    >
                      {options.cancelLabel ?? "Cancel"}
                    </button>
                    <button
                      type="button"
                      autoFocus
                      onClick={() => settle(true)}
                      className={`rounded-brand px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors ${
                        options.destructive
                          ? "bg-danger hover:bg-ink/80"
                          : "gradient-primary"
                      }`}
                    >
                      {options.confirmLabel ?? (options.destructive ? "Delete" : "Confirm")}
                    </button>
                  </div>
                </motion.div>
              </Dialog.Content>
            </Dialog.Portal>
          )}
        </AnimatePresence>
      </Dialog.Root>
    </Context.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(Context);
  if (!ctx) throw new Error("useConfirm must be used inside ConfirmDialogProvider");
  return ctx;
}
