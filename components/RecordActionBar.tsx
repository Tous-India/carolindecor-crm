"use client";

import { RowActionsMenu, type RowAction } from "@/components/RowActionsMenu";

/**
 * The detail modal's actions, in the two shapes the two breakpoints need.
 *
 * `labels` is the desktop row that sits beneath the name and stage badge:
 * icon plus text, which does not fit beside the close button once there are
 * five of them. `icons` is the mobile cluster that does sit beside it, with
 * everything past `inlineKeys` folded into a kebab — five icons plus the
 * divider and × leave a real record name about 100px at 390px, which is not
 * enough to read one.
 *
 * The modals render both and let the breakpoint choose, because the two live
 * in different places in the header; a single instance can't be in both.
 *
 * No `title` on either. With a visible label it would just repeat it, and on
 * a touch device there is no hover to reveal it — `aria-label` carries the
 * name for screen readers in both shapes.
 *
 * Both are built from the same RowAction list the table row's kebab menu
 * uses, so the three can't offer different actions or gate them differently.
 */
export function RecordActionBar({
  actions,
  label,
  variant,
  inlineKeys = ["edit", "call"],
  labelledKeys,
}: {
  actions: RowAction[];
  /** Names the record for the overflow menu's screen-reader label. */
  label: string;
  variant: "labels" | "icons";
  /** Icons variant only: which actions stay visible outside the kebab. */
  inlineKeys?: string[];
  /** Labels variant only: which keep a label; the rest fold into "More". */
  labelledKeys?: string[];
}) {
  if (actions.length === 0) return null;

  function iconButton(action: RowAction) {
    const Icon = action.icon;
    return (
      <button
        key={action.key}
        type="button"
        onClick={action.onSelect}
        aria-label={action.label}
        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-brand transition-colors ${
          action.danger
            ? "text-danger hover:bg-danger/10"
            : action.active
              ? "text-warning hover:bg-warning/10"
              : "text-ink-secondary hover:bg-sidebar hover:text-ink"
        }`}
      >
        <Icon size={18} fill={action.active ? "currentColor" : "none"} />
      </button>
    );
  }

  function labelledButton(action: RowAction) {
    const Icon = action.icon;
    return (
      <button
        key={action.key}
        type="button"
        onClick={action.onSelect}
        aria-label={action.label}
        className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-brand border px-2 text-sm font-medium shadow-sm transition-colors ${
          action.danger
            ? "border-danger/25 bg-white text-danger hover:bg-danger/5"
            : "border-ink/10 bg-white text-ink-secondary hover:bg-sidebar/70 hover:text-ink"
        }`}
      >
        <Icon
          size={16}
          className={action.danger ? "" : action.active ? "text-warning" : "text-primary"}
          fill={action.active ? "currentColor" : "none"}
        />
        {action.label}
      </button>
    );
  }

  if (variant === "labels") {
    // With labelledKeys the rest collapse into a "More" dropdown. The lead
    // modal needs it: its five labelled buttons measure ~530px inside a
    // 640px dialog, which leaves the record's name about 60px. The customer
    // modal has three and passes them all through.
    const shown = labelledKeys ? actions.filter((a) => labelledKeys.includes(a.key)) : actions;
    const folded = labelledKeys ? actions.filter((a) => !labelledKeys.includes(a.key)) : [];
    const shownNormal = shown.filter((a) => !a.danger);
    const shownDanger = shown.filter((a) => a.danger);

    return (
      <div className="flex items-center gap-1.5">
        {shownNormal.map(labelledButton)}
        {shownDanger.length > 0 && (
          <>
            {shownNormal.length > 0 && <span aria-hidden className="w-1" />}
            {shownDanger.map(labelledButton)}
          </>
        )}
        {folded.length > 0 && (
          <RowActionsMenu actions={folded} label={label} trigger="more" compact insideModal />
        )}
      </div>
    );
  }

  const inline = actions.filter((a) => inlineKeys.includes(a.key));
  const overflow = actions.filter((a) => !inlineKeys.includes(a.key));

  return (
    <div className="flex shrink-0 items-center gap-0.5">
      {inline.map(iconButton)}
      {overflow.length > 0 && <RowActionsMenu actions={overflow} label={label} insideModal />}
    </div>
  );
}
