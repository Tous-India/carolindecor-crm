"use client";

import type { LucideIcon } from "lucide-react";

/**
 * Square icon-only action for the mobile page headers.
 *
 * Below md the page title and its actions have to share one row, and three
 * labelled buttons do not fit at 390px — "All Leads" broke over two lines and
 * "Add Lead" wrapped inside its own button. Icons fit; the label moves to
 * `aria-label` and `title` so the button is still announced and still
 * explains itself on long-press or hover.
 *
 * One component rather than three sets of classes so the sizing cannot drift
 * between them. h-11/w-11 is 44px, the minimum comfortable touch target.
 */
export function HeaderIconButton({
  icon: Icon,
  label,
  onClick,
  variant = "outline",
}: {
  icon: LucideIcon;
  /** Used for both aria-label and title — there is no visible text. */
  label: string;
  onClick: () => void;
  /** "primary" is the filled periwinkle used for the main action. */
  variant?: "primary" | "outline";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-brand shadow-sm transition-colors ${
        variant === "primary"
          ? "gradient-primary text-white"
          : "border border-ink/10 bg-white text-ink-secondary hover:bg-sidebar/70 hover:text-ink"
      }`}
    >
      <Icon size={18} />
    </button>
  );
}
