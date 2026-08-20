"use client";

import { X } from "lucide-react";

/**
 * Action bar shown once rows are selected.
 *
 * Three regions rather than a flat row of equal-weight controls: the count on
 * the left, the actions in the middle, "Clear selection" pinned right. The
 * flat version wrapped to two lines at 1280px and pushed Delete onto a row of
 * its own, which made the most destructive action the most prominent thing in
 * the bar.
 *
 * On mobile it becomes a fixed bar at the bottom of the viewport — an inline
 * bar would sit above the fold of a long card list, out of sight exactly when
 * it's needed. There it is allowed to wrap, because there is no width to win.
 */
export function BulkActionBar({
  count,
  noun,
  onClear,
  children,
  note,
}: {
  count: number;
  /** Singular; pluralised with a trailing "s". */
  noun: string;
  onClear: () => void;
  children: React.ReactNode;
  /** Shown when the visible set is narrower than the whole database. */
  note?: string;
}) {
  if (count === 0) return null;

  return (
    <>
      {/* The mobile bar is fixed, so it would otherwise cover the last card.
          This spacer restores the scrollable room it takes up. */}
      <div aria-hidden className="h-28 md:hidden" />

      <div
        // Gold-tinted, which is the one place the accent genuinely earns its
        // keep: the bar only exists while a selection does, so it should read
        // as a temporary state rather than more furniture. Filling it with
        // --primary made a black band across the page; a neutral panel was
        // the same tone as the page behind it and vanished. This is neither.
        //
        // The green/teal gradient was tried here and reverted — a full-width
        // saturated band is a lot of colour for a transient state, and it put
        // the page's largest block of colour on something that isn't the
        // primary action. The gradient stays on the buttons.
        className="fixed inset-x-0 bottom-0 z-[var(--z-sticky)] border-t border-gold-48 bg-gold-12 p-3 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] md:static md:rounded-brand md:border md:p-2.5 md:shadow-sm"
        role="region"
        aria-label={`${count} selected`}
      >
        {/*
          Two different arrangements, one markup.

          Mobile wraps into two rows — count and Clear on the first, the
          actions across the full width below. Letting all three share a
          wrapped line put Clear on top of whichever control ended up beside
          it. `order` does the rearranging so the DOM order stays the reading
          order.

          Desktop is one row: count, actions taking the slack, Clear pinned
          right.
        */}
        <div className="flex flex-wrap items-center gap-2 md:flex-nowrap">
          {/* No chip. The count is the label for the bar, not a badge on
              it — a filled pill here competed with the controls beside it. */}
          <span className="order-1 flex h-9 shrink-0 items-center px-1 text-sm font-medium text-ink">
            {count} {noun}
            {count === 1 ? "" : "s"} selected
          </span>

          {/*
            The actions take the leftover width and scroll inside it if the
            controls need more than there is.

            `min-w-0` alone caused the overlap this replaced: it let this box
            shrink below its contents while the controls inside stayed
            `shrink-0`, so they spilled out and painted underneath the Clear
            button. Pairing it with `flex-1` and `overflow-x-auto` means the
            spill is contained and scrollable instead of overlapping — the row
            stays on one line at any width, and nothing becomes unreachable.
          */}
          {/* The fade's cover layer has to match whatever the row sits on,
              which is this panel rather than the page. */}
          <div
            style={{ "--scroll-surface": "#fbf4e1" } as React.CSSProperties}
            className="pipeline-scroll order-3 flex w-full min-w-0 flex-wrap items-center gap-2 md:order-2 md:w-auto md:flex-1 md:flex-nowrap md:overflow-x-auto"
          >
            {children}
          </div>

          <button
            type="button"
            onClick={onClear}
            // A dismiss, not a control: text and the ×, no surface of its
            // own, so it doesn't read as a fourth button.
            className="order-2 ml-auto inline-flex h-9 shrink-0 items-center gap-1 rounded-brand px-2.5 text-sm font-medium text-ink-secondary transition-colors hover:bg-ink/5 hover:text-ink md:order-3"
          >
            <X size={14} />
            <span className="hidden sm:inline">Clear selection</span>
            <span className="sm:hidden">Clear</span>
          </button>
        </div>

        {note && <p className="mt-2 text-xs text-ink-secondary">{note}</p>}
      </div>
    </>
  );
}

/**
 * One height (h-9) and one radius for every control in the bar.
 *
 * White controls with a hairline border, so they lift off the panel behind
 * them without needing a heavy edge.
 *
 * Only the destructive action gets a colour. Everything else is neutral, so
 * the bar doesn't read as a row of competing buttons — and Delete stands out
 * because it is the only coloured thing, not the biggest.
 */
const CONTROL = "h-9 rounded-brand text-sm shrink-0";

/**
 * The shared box for native controls in the bar. Only the date input uses it
 * now — every dropdown moved to SelectField (see bulkTriggerClass), and
 * `<input type="date">` deliberately stays native.
 */
export const bulkSelectClass = `${CONTROL} border border-ink/10 bg-white px-2.5 text-ink shadow-sm focus:border-ink/30 focus:outline-none focus:ring-1 focus:ring-ink/30 disabled:opacity-60`;

/**
 * The same box as bulkSelectClass, for a SelectField trigger rather than a
 * native control: a Radix trigger is a button, so it needs the flex layout
 * and an explicit min-width that a `<select>` derived from its options.
 */
export const bulkTriggerClass = `${CONTROL} inline-flex min-w-[8.5rem] items-center justify-between gap-2 border border-ink/10 bg-white px-2.5 text-ink shadow-sm outline-none data-[placeholder]:text-ink-secondary focus-visible:ring-1 focus-visible:ring-ink/25 disabled:opacity-60`;

/**
 * Date inputs render browser-default chrome unless they're styled like the
 * other controls; `appearance-none` plus the shared box brings them into line.
 * The picker indicator stays — it's the only affordance for opening the
 * calendar.
 */
export const bulkDateClass = `${bulkSelectClass} appearance-none px-2.5 [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-60`;

export const bulkGhostClass = `${CONTROL} inline-flex items-center gap-1.5 border border-ink/10 bg-white px-3 font-medium text-ink-secondary shadow-sm hover:bg-sidebar/70 hover:text-ink disabled:opacity-60`;

/** Reserved for the one destructive action, inside the More menu. */
export const bulkDangerClass = `${CONTROL} inline-flex items-center gap-1.5 bg-danger px-3 font-medium text-white hover:bg-[#8E2A2A] disabled:opacity-60`;

/** Kept for callers that still want a filled primary action. */
export const bulkButtonClass = `${CONTROL} inline-flex items-center gap-1.5 gradient-primary px-3 font-medium text-white`;
