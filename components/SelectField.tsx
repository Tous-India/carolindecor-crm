"use client";

import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";

/**
 * The one dropdown in the app.
 *
 * A native `<select>` can't be styled where it matters: rules set on the
 * control cascade into its `<option>` children in most browsers, and the
 * highlighted row gets the OS blue, which no stylesheet can reach. Radix
 * renders the list as ordinary DOM, so the surface stays white, the text
 * stays ink, and the selected row can carry a check.
 *
 * Portalled to <body> on purpose. These appear inside tables with
 * `overflow: auto` and inside modals, both of which clip an absolutely
 * positioned list; a portalled one escapes the container instead of being cut
 * off by it.
 */

/**
 * Radix reserves the empty string — an Item with `value=""` throws, because
 * that is how it represents "nothing selected". Filters legitimately have an
 * "All sources" choice whose value IS empty, so the empty string is swapped
 * for this sentinel on the way in and swapped back on the way out. Callers
 * keep passing and receiving "".
 */
const EMPTY = "__empty__";

export type SelectOption = {
  value: string;
  label: string;
  /** Hex for a leading colour dot — the stage picker's legend. */
  dotColor?: string;
  disabled?: boolean;
};

/**
 * Form-control trigger: matches the inputs beside it.
 *
 * The border never changes colour — not on focus, and never a brand hue.
 * `focus-visible` rather than `focus` is what makes that hold in practice: a
 * Radix trigger takes focus when you CLICK it, so a `focus:` style leaves the
 * control ringed after every interaction, which reads as a highlight nobody
 * asked for. focus-visible fires only for keyboard navigation, so pointer
 * users see a completely static border and keyboard users still get an
 * indicator.
 */
const FIELD_TRIGGER =
  // overflow-hidden is a backstop, not decoration: it guarantees that nothing
  // can paint outside the control's border even if a future child forgets to
  // shrink, which is exactly the failure that let a long label overlap the
  // filter beside it.
  "inline-flex w-full items-center justify-between gap-2 overflow-hidden whitespace-nowrap rounded-brand border border-ink/10 bg-white px-3 text-sm text-ink shadow-sm outline-none data-[placeholder]:text-ink-secondary focus-visible:ring-1 focus-visible:ring-ink/25 disabled:cursor-not-allowed disabled:opacity-60";

export function SelectField({
  value,
  onValueChange,
  options,
  placeholder,
  disabled,
  ariaLabel,
  /**
   * "field" is a form control sized like the inputs around it. "inline" drops
   * the box entirely so table cells can supply their own pill styling through
   * triggerClassName.
   */
  variant = "field",
  /** Appended to the trigger; the only styling hook callers need. */
  triggerClassName = "",
  /** Stops a row click behind the control opening a detail modal. */
  stopPropagation = false,
  name,
}: {
  value: string;
  onValueChange: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  variant?: "field" | "inline";
  triggerClassName?: string;
  stopPropagation?: boolean;
  name?: string;
}) {
  const toRadix = (v: string) => (v === "" ? EMPTY : v);
  const fromRadix = (v: string) => (v === EMPTY ? "" : v);

  return (
    <Select.Root
      // undefined, not "", when there is no value and no matching option:
      // Radix shows the placeholder for undefined and throws on "".
      value={value === "" && !options.some((o) => o.value === "") ? undefined : toRadix(value)}
      onValueChange={(v) => onValueChange(fromRadix(v))}
      disabled={disabled}
      name={name}
    >
      <Select.Trigger
        aria-label={ariaLabel}
        onClick={stopPropagation ? (e) => e.stopPropagation() : undefined}
        className={`${variant === "field" ? FIELD_TRIGGER : ""} ${triggerClassName}`}
      >
        {/* The truncation lives on this wrapper, NOT on Select.Value.
            Radix's SelectValue destructures `className` and `style` off its
            props and never applies either — the span it renders gets only the
            leftovers plus a hardcoded pointer-events style — so styling it
            directly is silently dropped, which is why long labels spilled out
            of the control and collided with the next filter.

            min-w-0 is the load-bearing half: a flex child refuses to shrink
            below its content width without it, so with nowrap set on the
            trigger the label would push the chevron out through the border
            rather than ellipsing. */}
        <span className="min-w-0 flex-1 truncate text-left">
          <Select.Value placeholder={placeholder} />
        </span>
        <Select.Icon>
          <ChevronDown size={variant === "field" ? 15 : 12} className="shrink-0 opacity-60" />
        </Select.Icon>
      </Select.Trigger>

      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={4}
          onClick={stopPropagation ? (e) => e.stopPropagation() : undefined}
          // z-select sits above modals, so a picker opened inside a dialog
          // isn't painted behind it.
          className="z-[var(--z-select)] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-brand border border-ink/10 bg-white shadow-lg"
        >
          {/* Capped and scrolled internally — the interested-in list is
              fourteen entries and the owner list grows with the team, so
              either would otherwise run off the bottom of the screen.

              --radix-select-content-available-height is the distance Radix
              measured from the trigger to the viewport edge. It is in the cap
              because 18rem is only the right answer with 18rem to spare: for
              a filter sitting low on the page there is less room than that,
              and a fixed cap would hang the tail of the list off-screen where
              it cannot be scrolled to. */}
          <Select.Viewport className="select-scroll max-h-[min(18rem,var(--radix-select-content-available-height))] overflow-y-auto p-1">
            {options.map((o) => (
              <Select.Item
                key={o.value || EMPTY}
                value={toRadix(o.value)}
                disabled={o.disabled}
                // Neutral hover tint, never the OS highlight. pr-7 reserves
                // the checkmark's column so text doesn't shift when selected.
                className="relative flex cursor-pointer select-none items-center gap-2 rounded-brand py-1.5 pl-2.5 pr-7 text-sm text-ink outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-sidebar/70 data-[state=checked]:font-medium data-[disabled]:opacity-50"
              >
                {o.dotColor && (
                  <span
                    aria-hidden
                    className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-inset ring-ink/10"
                    style={{ backgroundColor: o.dotColor }}
                  />
                )}
                <Select.ItemText>{o.label}</Select.ItemText>
                <Select.ItemIndicator className="absolute right-2 flex items-center">
                  <Check size={13} className="text-ink" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

/** Builds options from a plain string list, with an optional leading "all". */
export function toOptions(
  values: readonly string[],
  allLabel?: string
): SelectOption[] {
  const opts = values.map((v) => ({ value: v, label: v }));
  return allLabel ? [{ value: "", label: allLabel }, ...opts] : opts;
}
