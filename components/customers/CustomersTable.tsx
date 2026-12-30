"use client";


import { RowActionsMenu, type RowAction } from "@/components/RowActionsMenu";
import { buildCustomerActions } from "@/lib/recordActions";
import { useBoundedTableHeight } from "@/lib/useBoundedTableHeight";
import { formatCurrency } from "@/lib/format";
import type { CustomerClient, OwnerRef, TeamMember } from "@/lib/types";
import { formatDate } from "@/lib/formatDate";
import { OwnerQuickSelect } from "@/components/OwnerQuickSelect";
import { UNASSIGNED_LABEL } from "@/lib/constants";
import { useCanEditRecord } from "@/components/WhatsAppButton";
import { MessageSentBadge } from "@/components/MessageSent";
import { openWhatsApp } from "@/lib/whatsapp";

export function CustomersTable({
  customers,
  showOwner,
  canReassign = false,
  members = [],
  canDelete,
  onView,
  onEdit,
  onDelete,
  onLogCall,
  onOwnerChanged,
  onToggleMessageSent,
  selection,
}: {
  customers: CustomerClient[];
  showOwner: boolean;
  /** team.reassign — without it the owner cell is plain text. */
  canReassign?: boolean;
  members?: TeamMember[];
  canDelete: boolean;
  onView: (customerId: string) => void;
  onEdit: (customer: CustomerClient) => void;
  onDelete: (customer: CustomerClient) => void;
  onLogCall?: (customer: CustomerClient) => void;
  /** Merges the record back into the list after an owner change. */
  onOwnerChanged?: (updated: CustomerClient) => void;
  onToggleMessageSent?: (customer: CustomerClient) => void;
  /** Omitted entirely when the caller doesn't support bulk selection. */
  selection?: {
    selectedIds: string[];
    allSelected: boolean;
    someSelected: boolean;
    onToggle: (id: string) => void;
    onToggleAll: () => void;
  };
}) {
  const canEdit = useCanEditRecord("customers");
  const boundedRef = useBoundedTableHeight({ group: "record-lists" });

  /** Shared with the detail modal's action bar — see lib/recordActions. */
  function actionsFor(customer: CustomerClient): RowAction[] {
    return buildCustomerActions({
      customer,
      canDelete,
      onView,
      onEdit,
      onDelete,
      onLogCall,
      onWhatsApp: canEdit(customer) ? (c) => void openWhatsApp("customers", c) : undefined,
      onToggleMessageSent: canEdit(customer) ? onToggleMessageSent : undefined,
    });
  }

  return (
    // One table at every width — see LeadsTable.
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
            {/* Created leads the row, ahead of Name. */}
            <th className="w-px whitespace-nowrap px-4 py-2.5 text-left font-medium text-ink-secondary">
              Created
            </th>
            {/* Name takes the leftover width; the rest are w-px, which with
                whitespace-nowrap means "as wide as the content needs". */}
            <th className="w-full min-w-[11rem] px-4 py-2.5 text-left font-medium text-ink-secondary">
              Name
            </th>
            <th className="w-px whitespace-nowrap px-4 py-2.5 text-left font-medium text-ink-secondary">
              Phone
            </th>
            <th className="w-px whitespace-nowrap px-4 py-2.5 text-left font-medium text-ink-secondary">
              Client Type
            </th>
            <th className="w-px whitespace-nowrap px-4 py-2.5 text-right font-medium text-ink-secondary">
              Total Project Value
            </th>
            {showOwner && (
              <th className="w-px whitespace-nowrap px-4 py-2.5 text-left font-medium text-ink-secondary">
                Owner
              </th>
            )}
            {/* Scrolls with the rest of the table — see LeadsTable. */}
            <th className="w-px whitespace-nowrap px-4 py-2.5 text-right font-medium text-ink-secondary">
              Actions
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-ink/5">
          {customers.map((customer) => (
            <tr
              key={customer._id}
              onClick={() => onView(customer._id)}
              // h-[52px] is a floor; nowrap on every column but Name keeps
              // rows uniform. Hover is an opaque color-mix — see LeadsTable.
              className="h-[52px] cursor-pointer hover:bg-[color-mix(in_srgb,var(--sidebar)_30%,white)]"
            >
              {selection && (
                <td className="w-px px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${customer.name}`}
                    checked={selection.selectedIds.includes(customer._id)}
                    onChange={() => selection.onToggle(customer._id)}
                    className="h-4 w-4 cursor-pointer accent-primary"
                  />
                </td>
              )}
              <td className="w-px whitespace-nowrap px-4 py-2.5 font-mono text-ink-secondary">
                {formatDate(customer.createdAt)}
              </td>
              {/* The one column allowed to wrap — clamped to two lines with
                  a tooltip, so no single entry changes the row height. */}
              <td className="w-full min-w-[11rem] px-4 py-2.5 font-medium text-ink">
                <span className="block" title={customer.name}>
                  <span className="line-clamp-2 break-words">{customer.name}</span>
                  {/* Under the name, as in LeadsTable. */}
                  <span className="flex flex-wrap gap-1 empty:hidden">
                    <MessageSentBadge record={customer} />
                  </span>
                </span>
              </td>
              <td className="w-px whitespace-nowrap px-4 py-2.5 font-mono text-ink-secondary">
                {customer.phone}
              </td>
              {/* Ellipsis + tooltip beats a second line for values like
                  "Private Limited Company". */}
              <td className="w-px whitespace-nowrap px-4 py-2.5 text-ink-secondary">
                <span className="block max-w-[11rem] truncate" title={customer.clientType ?? undefined}>
                  {customer.clientType ?? "-"}
                </span>
              </td>
              <td className="w-px whitespace-nowrap px-4 py-2.5 text-right font-mono text-ink">
                {formatCurrency(customer.totalProjectValue ?? 0)}
              </td>
              {showOwner && (
                <td className="w-px whitespace-nowrap px-4 py-2.5 text-ink-secondary">
                  {/* Unassigned rows keep the picker — see LeadsTable. */}
                  {canReassign && members.length > 0 ? (
                    <OwnerQuickSelect
                      kind="customers"
                      recordId={customer._id}
                      ownerId={(customer.owner as OwnerRef)?._id ?? null}
                      ownerName={(customer.owner as OwnerRef)?.name ?? null}
                      members={members}
                      onChanged={(updated) => onOwnerChanged?.(updated as CustomerClient)}
                    />
                  ) : (
                    <span
                      className={`block max-w-[10rem] truncate ${
                        (customer.owner as OwnerRef)?.name ? "" : "font-medium text-danger"
                      }`}
                      title={(customer.owner as OwnerRef)?.name ?? UNASSIGNED_LABEL}
                    >
                      {(customer.owner as OwnerRef)?.name ?? UNASSIGNED_LABEL}
                    </span>
                  )}
                </td>
              )}
              <td className="w-px whitespace-nowrap px-4 py-2.5">
                <div className="flex items-center justify-end">
                  <RowActionsMenu actions={actionsFor(customer)} label={customer.name} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>

  );
}
