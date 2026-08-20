"use client";

import { AnimatePresence, motion } from "framer-motion";

export type ToastTone = "neutral" | "danger";

/**
 * `message` may be a plain string (neutral) or `{ text, tone }` when a
 * failure needs to read as one — server errors that used to surface through
 * alert() now land here.
 */
export type ToastMessage = string | { text: string; tone: ToastTone } | null;

export function Toast({ message }: { message: ToastMessage }) {
  const text = typeof message === "string" ? message : message?.text ?? null;
  const tone = typeof message === "string" ? "neutral" : message?.tone ?? "neutral";

  return (
    <div className="fixed bottom-6 right-6 z-[var(--z-toast)]">
      <AnimatePresence>
        {text && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.15 }}
            className={`max-w-[min(92vw,26rem)] rounded-brand px-4 py-2.5 text-sm font-medium text-white shadow-lg ${
              tone === "danger" ? "bg-danger" : "bg-ink"
            }`}
          >
            {text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
