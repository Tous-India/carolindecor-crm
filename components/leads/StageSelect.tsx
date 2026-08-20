"use client";

import { SelectField } from "@/components/SelectField";
import { STAGES, STAGE_COLORS, STAGE_HEX, type Stage } from "@/lib/constants";

/**
 * Stage picker built on Radix Select rather than a native `<select>`.
 *
 * A native select can't do what this needs: styling set on the control
 * cascades into its `<option>` children in most browsers, so the current
 * stage's pastel washed the entire open list, and the highlighted option got
 * the OS blue that can't be restyled. Radix renders the list as real DOM, so
 * the trigger keeps the stage colour while the list stays a neutral surface.
 *
 * Each option carries its own colour dot, which turns the open list into a
 * legend of stages instead of a single-colour wash.
 *
 * The dropdown machinery lives in SelectField now — this is just the stage
 * dressing (the pastel pill trigger and the per-stage dots) on top of it.
 */
export function StageSelect({
  value,
  onValueChange,
  disabled,
  /** Extra classes for the trigger — used for the inline flash animation. */
  triggerClassName = "",
  ariaLabel = "Change stage",
  /** Stages to offer. Defaults to all of them. */
  options = STAGES,
}: {
  value: Stage;
  onValueChange: (stage: Stage) => void;
  disabled?: boolean;
  triggerClassName?: string;
  ariaLabel?: string;
  options?: readonly Stage[];
}) {
  return (
    <SelectField
      value={value}
      onValueChange={(v) => onValueChange(v as Stage)}
      disabled={disabled}
      ariaLabel={ariaLabel}
      variant="inline"
      // The row underneath opens a detail modal on click.
      stopPropagation
      // whitespace-nowrap keeps multi-word stages ("Follow-up", "Document
      // Collection") on one line — the Stage column is narrow enough that
      // they otherwise wrap and the pill grows to two rows.
      triggerClassName={`inline-flex w-fit max-w-full cursor-pointer items-center gap-1 whitespace-nowrap rounded-brand py-0.5 pl-2.5 pr-1.5 text-xs font-medium ring-1 ring-inset transition-transform duration-200 ease-out focus-visible:ring-2 focus-visible:ring-ink/25 disabled:cursor-wait disabled:opacity-70 ${STAGE_COLORS[value]} ${triggerClassName}`}
      options={options.map((stage) => ({
        value: stage,
        label: stage,
        dotColor: STAGE_HEX[stage],
      }))}
    />
  );
}
