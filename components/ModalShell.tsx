"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { MODAL_PANEL } from "@/lib/modalCard";

export const MODAL_INPUT =
  "mt-1 block w-full rounded-brand border border-ink/10 bg-white px-3 py-2 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";
export const MODAL_LABEL = "block text-sm font-medium text-ink";

/**
 * Backdrop, card, title and close button. The children mount when it opens
 * and unmount when it closes, so a form inside starts fresh every time
 * without an effect to reset it.
 */
export function ModalShell({
  open,
  onOpenChange,
  title,
  description,
  width = "md:max-w-[480px]",
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  width?: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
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
            <Dialog.Content
              asChild
              forceMount
              {...(description ? {} : { "aria-describedby": undefined })}
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.15 }}
                className={`${MODAL_PANEL} md:max-h-[85vh] md:w-[92vw] ${width}`}
              >
                <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-5">
                  <div className="min-w-0">
                    <Dialog.Title className="font-heading text-base font-semibold text-ink">
                      {title}
                    </Dialog.Title>
                    {description && (
                      <Dialog.Description className="text-sm text-ink-secondary">
                        {description}
                      </Dialog.Description>
                    )}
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
                {children}
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

export function ModalError({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-brand bg-danger/10 px-3 py-2 text-sm text-danger">
      {children}
    </p>
  );
}

export function ModalFooter({
  saving,
  label,
  savingLabel = "Saving…",
  cancelLabel = "Cancel",
  danger,
}: {
  saving: boolean;
  label: string;
  savingLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <Dialog.Close asChild>
        <button
          type="button"
          className="rounded-brand px-3 py-2 text-sm font-medium text-ink-secondary hover:bg-sidebar"
        >
          {cancelLabel}
        </button>
      </Dialog.Close>
      <button
        type="submit"
        disabled={saving}
        className={`rounded-brand px-4 py-2 text-sm font-medium shadow-sm disabled:opacity-60 ${
          danger ? "bg-danger text-white" : "gradient-primary"
        }`}
      >
        {saving ? savingLabel : label}
      </button>
    </div>
  );
}
