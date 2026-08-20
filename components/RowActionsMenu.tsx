"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, MoreHorizontal, type LucideIcon } from "lucide-react";

/**
 * The "⋯" menu that replaced the row of icon buttons on the leads and
 * customers tables.
 *
 * Six icons per row cost ~220px of table width and still read as a puzzle —
 * a labelled menu says what each one does. Radix DropdownMenu for the same
 * reason Select and Dialog are Radix: focus management, typeahead and
 * escape/outside-click handling that a hand-rolled menu gets wrong.
 *
 * Portalled to <body>. The tables live inside `overflow-x-auto`, which
 * clips absolutely-positioned children — the same trap that hid the
 * notification panel and the follow-up date popover.
 */

export type RowAction = {
  key: string;
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  /** Renders in the danger colour, below a separator. */
  danger?: boolean;
  /** The thing this toggles is currently on — the action bar fills the icon. */
  active?: boolean;
};

export function RowActionsMenu({
  actions,
  /** Names the row, so the trigger isn't just "more" to a screen reader. */
  label,
  /**
   * "kebab" is the bare ⋯ used in table rows. "more" is a labelled button
   * sized to match the bulk bar's other h-9 controls, where an unlabelled
   * icon would be ambiguous next to selects and a segmented toggle.
   */
  trigger = "kebab",
  triggerLabel = "More",
  compact = false,
  insideModal = false,
}: {
  actions: RowAction[];
  label: string;
  trigger?: "kebab" | "more";
  /** Text on the "more" trigger. */
  triggerLabel?: string;
  /** 32px trigger, matching the detail modal header row. */
  compact?: boolean;
  /**
   * Raise the menu above a dialog. --z-popover (40) sits below --z-modal
   * (65), so a menu opened from inside a modal renders behind it and looks
   * like a dead button. --z-select (70) exists for exactly this.
   */
  insideModal?: boolean;
}) {
  if (actions.length === 0) return null;

  const normal = actions.filter((a) => !a.danger);
  const danger = actions.filter((a) => a.danger);

  return (
    <DropdownMenu.Root>
      {/* The row itself is clickable — every interaction in here has to stop
          short of it, or opening the menu also opens the detail modal. */}
      <div className="inline-flex" onClick={(e) => e.stopPropagation()}>
        <DropdownMenu.Trigger asChild>
          {trigger === "more" ? (
            <button
              type="button"
              aria-label={`More actions for ${label}`}
              // h-9 matches the bulk bar's other controls; the detail modal's
              // header runs a compact 32px row and asks for h-8.
              className={`inline-flex ${
                compact ? "h-8 gap-1 px-2" : "h-9 gap-1.5 px-3"
              } shrink-0 items-center rounded-brand border border-ink/10 bg-white text-sm font-medium text-ink-secondary shadow-sm hover:bg-sidebar/70 hover:text-ink data-[state=open]:bg-sidebar/70 data-[state=open]:text-ink`}
            >
              {triggerLabel}
              <ChevronDown size={14} />
            </button>
          ) : (
            <button
              type="button"
              aria-label={`Actions for ${label}`}
              className="rounded-brand p-1.5 text-ink-secondary hover:bg-sidebar hover:text-ink data-[state=open]:bg-sidebar data-[state=open]:text-ink"
            >
              <MoreHorizontal size={18} />
            </button>
          )}
        </DropdownMenu.Trigger>
      </div>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          onClick={(e) => e.stopPropagation()}
          className={`${insideModal ? "z-[var(--z-select)]" : "z-[var(--z-popover)]"} min-w-[11rem] overflow-hidden rounded-brand border border-ink/10 bg-white p-1 shadow-lg`}
        >
          {normal.map((a) => (
            <Item key={a.key} action={a} />
          ))}

          {danger.length > 0 && normal.length > 0 && (
            <DropdownMenu.Separator className="my-1 h-px bg-ink/10" />
          )}

          {danger.map((a) => (
            <Item key={a.key} action={a} />
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function Item({ action }: { action: RowAction }) {
  const Icon = action.icon;
  return (
    <DropdownMenu.Item
      onSelect={() => action.onSelect()}
      className={`flex cursor-pointer select-none items-center gap-2.5 rounded-brand px-2.5 py-2 text-sm outline-none ${
        action.danger
          ? "text-danger data-[highlighted]:bg-danger/10"
          : "text-ink data-[highlighted]:bg-sidebar/70"
      }`}
    >
      <Icon size={16} className={action.danger ? "text-danger" : "text-ink-secondary"} />
      {action.label}
    </DropdownMenu.Item>
  );
}
