"use client";

import { RANGE_KEYS, RANGE_LABELS, type RangeKey } from "@/lib/dateRange";

/**
 * The date-window picker used by Projects and Customers.
 *
 * Two layouts off one component. `pills` is the horizontal row the Projects
 * page has always used; `stacked` is the full-width version for the mobile
 * Filters sheet, where a wrapping pill row competes with the other fields for
 * the same tap target. The custom from/to inputs only appear once "Custom" is
 * chosen, so the common case stays a single row.
 */
export function DateRangeFilter({
  value,
  onChange,
  customFrom,
  customTo,
  onCustomFromChange,
  onCustomToChange,
  layout = "pills",
}: {
  value: RangeKey;
  onChange: (key: RangeKey) => void;
  customFrom: string;
  customTo: string;
  onCustomFromChange: (value: string) => void;
  onCustomToChange: (value: string) => void;
  layout?: "pills" | "stacked";
}) {
  const stacked = layout === "stacked";

  const inputClass = stacked
    ? "h-11 w-full rounded-brand border border-ink/10 bg-white px-3 font-mono text-sm text-ink shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
    : "rounded-brand border border-ink/10 bg-white px-3 py-1.5 font-mono text-sm text-ink shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";

  return (
    <div className={stacked ? "space-y-2" : "contents"}>
      <div className={stacked ? "flex flex-wrap gap-1.5" : "flex flex-wrap items-center gap-2"}>
        {RANGE_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key)}
            aria-pressed={value === key}
            // Same active treatment as the stage tabs on All Leads — this is
            // the same kind of control, and a near-black slab sitting beside
            // gradient tabs was the odd one out.
            className={`shrink-0 whitespace-nowrap rounded-brand px-3.5 py-1.5 text-sm font-medium transition-colors ${
              value === key
                ? "gradient-primary border border-transparent"
                : "border border-ink/10 bg-white text-ink-secondary hover:bg-sidebar/40"
            }`}
          >
            {RANGE_LABELS[key]}
          </button>
        ))}
      </div>

      {value === "custom" && (
        <div
          className={
            stacked
              ? "grid grid-cols-2 gap-2"
              : "flex w-full flex-wrap items-center gap-2"
          }
        >
          <label className={stacked ? "block" : "contents"}>
            <span
              className={
                stacked ? "mb-1 block text-xs text-ink-secondary" : "text-sm text-ink-secondary"
              }
            >
              From
            </span>
            <input
              type="date"
              value={customFrom}
              onChange={(e) => onCustomFromChange(e.target.value)}
              className={inputClass}
            />
          </label>
          <label className={stacked ? "block" : "contents"}>
            <span
              className={
                stacked ? "mb-1 block text-xs text-ink-secondary" : "text-sm text-ink-secondary"
              }
            >
              To
            </span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => onCustomToChange(e.target.value)}
              className={inputClass}
            />
          </label>
        </div>
      )}
    </div>
  );
}
