"use client";

/**
 * Shown when a page's first load fails. Kept apart from EmptyState so a
 * failure can never read as "you have no records".
 */
export function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-brand border border-danger/30 bg-white px-6 py-16 text-center"
    >
      <p className="font-heading text-sm font-medium text-ink">Could not load {what}</p>
      <p className="mt-1 text-sm text-ink-secondary">Check your connection and try again.</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 inline-flex items-center rounded-brand gradient-primary px-3.5 py-2 text-sm font-medium text-white shadow-sm"
      >
        Retry
      </button>
    </div>
  );
}
