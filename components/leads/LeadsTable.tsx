"use client";

import type { ReactNode } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";

import { StageQuickSelect } from "@/components/leads/StageQuickSelect";
import { FollowUpDateCell } from "@/components/leads/FollowUpDateCell";
import { HotIndicator, toggleHot } from "@/components/leads/HotToggle";
import { MessageSentBadge } from "@/components/MessageSent";
import { LeadFlags } from "@/components/leads/LeadFlags";
import { RowActionsMenu, type RowAction } from "@/components/RowActionsMenu";
import { buildLeadActions } from "@/lib/recordActions";
import { useBoundedTableHeight } from "@/lib/useBoundedTableHeight";
import { formatCurrency } from "@/lib/format";
import type { LeadClient, OwnerRef, TeamMember } from "@/lib/types";
import { formatDate } from "@/lib/formatDate";
import { daysSinceUpdate } from "@/lib/attention";
import { UNASSIGNED_LABEL } from "@/lib/constants";
import { OwnerQuickSelect } from "@/components/OwnerQuickSelect";
import { useCanEditRecord } from "@/components/WhatsAppButton";
import { openWhatsApp } from "@/lib/whatsapp";

/**
 * Project potential is optional, and "not stated" is different from
 * "nothing" — a muted dash rather than ₹0, which would read as a real figure.
 */
function formatPotential(value?: number | null) {
  if (value === null || value === undefined) return null;
  return formatCurrency(value);
}

export function LeadsTable({
  leads,
  showOwner,
  canReassign = false,
  members = [],
  canDelete,
  showStageColumn = true,
  onView,
  onEdit,
  onDelete,
  onStageChange,
  onStageConverted,
  onStageError,
  onConvert,
  onViewCustomer,
  rowClassName,
  renderFollowUpCell,
  onFollowUpChanged,
  onLogCall,
  onHotChanged,
  onOwnerChanged,
  onToggleSpam,
  onToggleMessageSent,
  selection,
  daysSort,
}: {
  leads: LeadClient[];
  showOwner: boolean;
  /** team.reassign — without it the owner cell is plain text. */
  canReassign?: boolean;
  /** Assignable (active) users for the owner picker. */
  members?: TeamMember[];
  canDelete: boolean;
  showStageColumn?: boolean;
  onView: (leadId: string) => void;
  onEdit: (lead: LeadClient) => void;
  onDelete: (lead: LeadClient) => void;
  onStageChange: (updated: LeadClient) => void;
  /** Fired when an inline stage change to Converted auto-created a Customer. */
  onStageConverted?: (customerId: string) => void;
  /** An inline stage change was refused or failed. */
  onStageError?: (message: string) => void;
  onConvert?: (lead: LeadClient) => void;
  onViewCustomer?: (customerId: string) => void;
  rowClassName?: (lead: LeadClient) => string;
  renderFollowUpCell?: (lead: LeadClient) => ReactNode;
  /** Defaults to onStageChange — both just merge an updated lead. */
  onFollowUpChanged?: (updated: LeadClient) => void;
  onLogCall?: (lead: LeadClient) => void;
  /** Defaults to onStageChange — both just merge an updated lead. */
  onHotChanged?: (updated: LeadClient) => void;
  /** Defaults to onStageChange — an owner change is just an updated lead. */
  onOwnerChanged?: (updated: LeadClient) => void;
  /** "Mark as spam" / "Not spam". Omitted where the action isn't offered. */
  onToggleSpam?: (lead: LeadClient) => void;
  onToggleMessageSent?: (lead: LeadClient) => void;
  /** Shows the days since the last update, with a heading that turns the order round. */
  daysSort?: { longestFirst: boolean; onToggle: () => void };
  /** Omitted entirely when the caller doesn't support bulk selection. */
  selection?: {
    selectedIds: string[];
    allSelected: boolean;
    someSelected: boolean;
    onToggle: (id: string) => void;
    onToggleAll: () => void;
  };
}) {
  const canEdit = useCanEditRecord("leads");
  const boundedRef = useBoundedTableHeight({ group: "record-lists" });

  /** Shared with the detail modal's action bar — see lib/recordActions. */
  function actionsFor(lead: LeadClient): RowAction[] {
    return buildLeadActions({
      lead,
      canDelete,
      onView,
      onEdit,
      onDelete,
      onLogCall,
      onWhatsApp: canEdit(lead) ? (l) => void openWhatsApp("leads", l) : undefined,
      onToggleHot: (l) => void toggleHot(l, onHotChanged ?? onStageChange),
      onConvert,
      onViewCustomer,
      onToggleSpam,
      onToggleMessageSent: canEdit(lead) ? onToggleMessageSent : undefined,
    });
  }

  // One editable cell for both layouts — the desktop row and the mobile card
  // both render this, so the inline picker can't drift between them.
  // renderFollowUpCell (the Follow-ups page's relative label) becomes the
  // trigger's content rather than replacing the control.
  function followUp(lead: LeadClient) {
    return (
      <FollowUpDateCell lead={lead} onChanged={onFollowUpChanged ?? onStageChange}>
        {renderFollowUpCell?.(lead)}
      </FollowUpDateCell>
    );
  }

  return (
    <>
      {/* One table at every width — the card list that used to take over
          below md is gone. The cards showed four fields; the table shows all
          eleven and scrolls sideways for the rest, which is the trade.

          Height is fixed to the space below it, so the horizontal scrollbar
          stays on screen and the card keeps the same size whichever stage
          tab is active — see useBoundedTableHeight. overflow-auto rather
          than overflow-x-auto: the rows scroll inside the container too. */}
      <div
        ref={boundedRef}
        className="table-scroll block overflow-auto rounded-brand border border-ink/5 bg-white shadow-sm"
      >
        <table className="min-w-full divide-y divide-ink/5 text-sm">
        {/* Sticky within the scroll container, so the labels stay put while
            the rows scroll under them.

            The background has to be opaque. It was bg-sidebar/50, which over
            a white table is the same colour but translucent — rows would
            have shown through the header as they passed beneath it. The
            color-mix is that exact shade, flattened.

            The inset shadow replaces the divide-y border: a sticky element
            leaves its border behind when it detaches from the flow.

            z-10 is local to this scroll container and deliberately below
            --z-sticky (20), so it can never rise over the Settings rail or
            the portalled notification panel. */}
          <thead className="sticky top-0 z-10 bg-[color-mix(in_srgb,var(--sidebar)_50%,white)] shadow-[inset_0_-1px_0_color-mix(in_srgb,var(--ink)_5%,transparent)]">
            <tr>
              {selection && (
                <th className="w-px px-4 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    checked={selection.allSelected}
                    ref={(el) => {
                      // Indeterminate can only be set imperatively.
                      if (el) el.indeterminate = selection.someSelected && !selection.allSelected;
                    }}
                    onChange={selection.onToggleAll}
                    className="h-4 w-4 cursor-pointer accent-primary"
                  />
                </th>
              )}
              {/* Name absorbs the leftover width (w-full on one cell in an
                  auto-layout table); every other column is w-px, which with
                  whitespace-nowrap resolves to "exactly as wide as its
                  content" instead of being squeezed into two lines. */}
              <th className="w-full min-w-[11rem] px-4 py-2.5 text-left font-medium text-ink-secondary">
                {/* The same reserved flame slot the rows carry, so the label
                    lines up with the names rather than sitting 19px left of
                    them. */}
                <span className="flex items-center gap-1.5">
                  <span aria-hidden className="inline-flex w-[13px] shrink-0" />
                  Name
                </span>
              </th>
              {/* Beside the name, so a phone shows it without scrolling. */}
              {daysSort && (
                <th
                  aria-sort={daysSort.longestFirst ? "descending" : "ascending"}
                  className="w-px whitespace-nowrap px-4 py-2.5 text-right font-medium text-ink-secondary"
                >
                  <button
                    type="button"
                    onClick={daysSort.onToggle}
                    title={daysSort.longestFirst ? "Longest wait first" : "Shortest wait first"}
                    className="inline-flex items-center gap-1 hover:text-ink"
                  >
                    <span className="sm:hidden">Days</span>
                    <span className="hidden sm:inline">Days since update</span>
                    {daysSort.longestFirst ? <ArrowDown size={13} aria-hidden /> : <ArrowUp size={13} aria-hidden />}
                  </button>
                </th>
              )}
              <th className="w-px whitespace-nowrap px-4 py-2.5 text-left font-medium text-ink-secondary">
                Phone
              </th>
              {showStageColumn && (
                <th className="w-px whitespace-nowrap px-4 py-2.5 text-left font-medium text-ink-secondary">
                  Stage
                </th>
              )}
              <th className="w-px whitespace-nowrap px-4 py-2.5 text-left font-medium text-ink-secondary">
                Source
              </th>
              <th className="w-px whitespace-nowrap px-4 py-2.5 text-left font-medium text-ink-secondary">
                Client Type
              </th>
              {showOwner && (
                <th className="w-px whitespace-nowrap px-4 py-2.5 text-left font-medium text-ink-secondary">
                  Owner
                </th>
              )}
              <th className="w-px whitespace-nowrap px-4 py-2.5 text-left font-medium text-ink-secondary">
                Next Follow-up
              </th>
              <th className="w-px whitespace-nowrap px-4 py-2.5 text-left font-medium text-ink-secondary">
                Created
              </th>
              <th className="w-px whitespace-nowrap px-4 py-2.5 text-right font-medium text-ink-secondary">
                {/* Short form: this table is already wider than a 1280px
                    viewport, so the header shouldn't add to it. */}
                Est. Budget (₹)
              </th>
              {/* Scrolls with everything else. This was briefly pinned with
                  `sticky right-0`; content passing underneath it needed every
                  row background to be opaque, and the translucent tints in
                  play (hover, the overdue row) let columns show through. The
                  opaque color-mix backgrounds stayed — they were a real fix —
                  but the pinning didn't earn its complexity. */}
              <th className="w-px whitespace-nowrap px-4 py-2.5 text-right font-medium text-ink-secondary">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/5">
            {leads.map((lead) => (
              <tr
                key={lead._id}
                onClick={() => onView(lead._id)}
                // h-[52px] is a floor, not a cap — with every column but Name
                // set to nowrap, rows land on it uniformly. No base background:
                // one here would outrank rowClassName's overdue tint and
                // flatten it to white.
                className={`h-[52px] cursor-pointer hover:bg-[color-mix(in_srgb,var(--sidebar)_30%,white)] ${rowClassName?.(lead) ?? ""}`}
              >
                {selection && (
                  <td className="w-px px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={`Select ${lead.name}`}
                      checked={selection.selectedIds.includes(lead._id)}
                      onChange={() => selection.onToggle(lead._id)}
                      className="h-4 w-4 cursor-pointer accent-primary"
                    />
                  </td>
                )}
                {/* The one column allowed to wrap — but clamped to two lines
                    with a tooltip. 15rem fits any realistic name on one line;
                    the clamp only bounds the pathological case, so rows stay
                    the same height instead of one entry pushing to three. */}
                <td className="w-full min-w-[11rem] px-4 py-2.5 font-medium text-ink">
                  <span className="flex items-start gap-1.5" title={lead.name}>
                    <span className="mt-0.5 shrink-0">
                      <HotIndicator hot={lead.isHot} />
                    </span>
                    {/* Badges go under the name, never beside it: there they
                        took its width and cut it to a few letters. */}
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 break-words">{lead.name}</span>
                      <span className="flex flex-wrap gap-1 empty:hidden">
                        <LeadFlags lead={lead} />
                        <MessageSentBadge record={lead} />
                      </span>
                    </span>
                  </span>
                </td>
                {daysSort && (
                  <td className="w-px whitespace-nowrap px-4 py-2.5 text-right font-mono text-ink">
                    {daysSinceUpdate(lead) ?? "-"}
                  </td>
                )}
                <td className="w-px whitespace-nowrap px-4 py-2.5 font-mono text-ink-secondary">
                  {lead.phone ?? <span className="font-sans">Not recorded</span>}
                </td>
                {showStageColumn && (
                  <td className="w-px whitespace-nowrap px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <StageQuickSelect lead={lead} onChanged={onStageChange} onConverted={onStageConverted} onError={onStageError} />
                  </td>
                )}
                <td className="w-px whitespace-nowrap px-4 py-2.5 text-ink-secondary">
                  {lead.source ?? "Not recorded"}
                </td>
                {/* "Private Limited Company" and long owner names get an
                    ellipsis and a tooltip rather than a second line. */}
                <td className="w-px whitespace-nowrap px-4 py-2.5 text-ink-secondary">
                  <span
                    className="block max-w-[11rem] truncate"
                    title={lead.clientType ?? undefined}
                  >
                    {lead.clientType ?? "-"}
                  </span>
                </td>
                {showOwner && (
                  <td className="w-px whitespace-nowrap px-4 py-2.5 text-ink-secondary">
                    {/* No `?._id` test any more: an unassigned lead is exactly
                        the row that most needs the picker, and gating on the
                        owner existing made it the one row you couldn't fix
                        inline. */}
                    {canReassign && members.length > 0 ? (
                      <OwnerQuickSelect
                        kind="leads"
                        recordId={lead._id}
                        ownerId={(lead.owner as OwnerRef)?._id ?? null}
                        ownerName={(lead.owner as OwnerRef)?.name ?? null}
                        members={members}
                        onChanged={(updated) =>
                          (onOwnerChanged ?? onStageChange)(updated as LeadClient)
                        }
                      />
                    ) : (
                      // Read-only fallback. Unassigned still shows as a word in
                      // the danger colour, never a blank cell.
                      <span
                        className={`block max-w-[10rem] truncate ${
                          (lead.owner as OwnerRef)?.name ? "" : "font-medium text-danger"
                        }`}
                        title={(lead.owner as OwnerRef)?.name ?? UNASSIGNED_LABEL}
                      >
                        {(lead.owner as OwnerRef)?.name ?? UNASSIGNED_LABEL}
                      </span>
                    )}
                  </td>
                )}
                <td className="w-px whitespace-nowrap px-4 py-2.5 font-mono text-ink-secondary">
                  {followUp(lead)}
                </td>
                <td className="w-px whitespace-nowrap px-4 py-2.5 font-mono text-ink-secondary">
                  {formatDate(lead.createdAt)}
                </td>
                <td className="w-px whitespace-nowrap px-4 py-2.5 text-right font-mono text-ink">
                  {formatPotential(lead.estimatedBudget) ?? (
                    <span className="text-ink-secondary/60">&mdash;</span>
                  )}
                </td>
                <td className="w-px whitespace-nowrap px-4 py-2.5">
                  <div className="flex items-center justify-end">
                    <RowActionsMenu actions={actionsFor(lead)} label={lead.name} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

    </>
  );
}
