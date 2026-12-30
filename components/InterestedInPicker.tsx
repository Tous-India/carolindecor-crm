"use client";

import { INTEREST_GROUPS } from "@/lib/lists";
import { useLists } from "@/components/providers/SettingsProvider";

/**
 * The "Interested In" tag selector, shared by the Add/Edit Lead and
 * Add/Edit Customer forms.
 *
 * Three labelled groups rather than one row of fourteen. The grouping mirrors
 * how the enquiry itself arrives — someone asks about a kitchen, or about
 * wardrobes, rarely about both in the same breath — so the group you want is
 * the one you scan, and the other two stay out of the way. Kitchens first
 * because they are the common case on a new record.
 *
 * Extracted from AddLeadModal when Customer gained the same field — the
 * grouping and the selected-tag styling are the kind of thing that silently
 * drifts apart once there are two copies.
 */
export function InterestedInPicker({
  selected,
  onToggle,
  disabled = false,
}: {
  selected: string[];
  onToggle: (option: string) => void;
  disabled?: boolean;
}) {
  // A hidden tag is offered only on a record that already has it.
  const shown = useLists().interestedIn.filter((o) => !o.hidden || selected.includes(o.value));
  return (
    <div className="mt-2 space-y-3 rounded-brand border border-ink/10 bg-sidebar/40 p-2">
      {INTEREST_GROUPS.map((group) => [group, shown.filter((o) => o.group === group).map((o) => o.value)] as const)
        .filter(([, options]) => options.length > 0)
        .map(([groupLabel, groupOptions]) => (
        <div key={groupLabel}>
          <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-ink-secondary">
            {groupLabel}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {groupOptions.map((option) => (
              <button
                type="button"
                key={option}
                disabled={disabled}
                onClick={() => onToggle(option)}
                className={`rounded-brand border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-60 ${
                  selected.includes(option)
                    ? "border-primary bg-primary text-white"
                    : "border-ink/10 bg-white text-ink-secondary hover:bg-white/70"
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Read-only rendering for the detail modals — the same tags without the
 * toggling, so the two views can't disagree about what a value looks like.
 */
export function InterestedInTags({ values }: { values: string[] }) {
  if (values.length === 0) return <span className="text-sm text-ink-secondary">-</span>;
  return (
    <>
      {values.map((option) => (
        <span
          key={option}
          className="rounded-brand border border-ink/10 bg-sidebar/40 px-2.5 py-1 text-xs font-medium text-ink"
        >
          {option}
        </span>
      ))}
    </>
  );
}
