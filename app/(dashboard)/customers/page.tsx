"use client";

import { useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import { Download, Plus, SlidersHorizontal, Upload, X } from "lucide-react";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { EmptyState } from "@/components/EmptyState";
import { AddCustomerModal } from "@/components/customers/AddCustomerModal";
import { CustomerDetailModal } from "@/components/customers/CustomerDetailModal";
import { RecordDeepLink } from "@/components/RecordDeepLink";
import { FilterDeepLink } from "@/components/FilterDeepLink";
import { SelectField, toOptions } from "@/components/SelectField";
import { CustomersTable } from "@/components/customers/CustomersTable";
import { Toast, type ToastMessage } from "@/components/Toast";
import { CallLogModal, type CallLogTarget } from "@/components/CallLogModal";
import { useConfirm } from "@/components/ConfirmDialog";
import { CustomerBulkBar } from "@/components/customers/CustomerBulkBar";
import { useBulkSelection } from "@/components/useBulkSelection";
import { ExportDialog } from "@/components/ExportDialog";
import { HeaderIconButton } from "@/components/HeaderIconButton";
import { ImportDialog } from "@/components/leads/ImportDialog";
import {
  CLIENT_TYPES,
  UNASSIGNED_LABEL,
  UNASSIGNED_OWNER,
} from "@/lib/constants";
import { filterOptions } from "@/lib/lists";
import { useLists } from "@/components/providers/SettingsProvider";
import { useCachedResource } from "@/lib/useCachedResource";
import { fetchJson } from "@/lib/fetchJson";
import { LoadError } from "@/components/LoadError";
import { onProjectChanged } from "@/lib/projectEvents";
import { RefreshBar, TableSkeleton } from "@/components/Skeleton";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { RANGE_LABELS, rangeParams, type RangeKey } from "@/lib/dateRange";
import type { CustomerClient, TeamMember } from "@/lib/types";
import { setMessageSent } from "@/components/MessageSent";
import { MESSAGE_SENT_FILTERS } from "@/lib/messageSent";
import { SearchBox, useDebouncedValue } from "@/components/SearchBox";

// Stable identity so an "empty" value isn't a new array every render.
const EMPTY_CUSTOMERS: CustomerClient[] = [];

export default function AllCustomersPage() {
  const lists = useLists();
  const { can } = usePermissions();
  const canViewAll = can("customers.view_all");
  const canReassign = can("team.reassign");
  const canDeleteCustomers = can("customers.delete");
  const canCreate = can("customers.create");

  const confirm = useConfirm();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [filters, setFilters] = useState({
    clientType: "",
    interestedIn: "",
    city: "",
    sector: "",
    messageSent: "",
    owner: "",
  });
  // "all" by default: unlike Projects, which is a period report, this is
  // the customer list — opening it on a window would hide records the user
  // has no reason to think are filtered out.
  const [range, setRange] = useState<RangeKey>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  // Server-side search by name, mobile or email, debounced.
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);

  // The sheet edits a draft and applies on close, so a half-set filter never
  // triggers a fetch. Same pattern as the Leads page.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [draft, setDraft] = useState({
    clientType: "",
    interestedIn: "",
    city: "",
    sector: "",
    messageSent: "",
    owner: "",
    range: "all" as RangeKey,
    customFrom: "",
    customTo: "",
  });
  const [viewCustomerId, setViewCustomerId] = useState<string | null>(null);
  const [editCustomer, setEditCustomer] = useState<CustomerClient | null>(null);
  const [callTarget, setCallTarget] = useState<CallLogTarget | null>(null);
  const [toast, setToast] = useState<ToastMessage>(null);
  // Opened by the mobile icon buttons; desktop uses the labelled triggers.
  const [exportOpen, setExportOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    if (canViewAll || canReassign) {
      fetch("/api/team?assignable=1")
        .then((res) => res.json())
        .then((data) => setMembers(data.members ?? []))
        .catch(() => {});
    }
  }, [canViewAll, canReassign]);

  // One cache key per filter combination, so revisiting a filter renders
  // from cache and revalidates in the background.
  const filterQuery = useMemo(() => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value) params.set(key, value);
    });
    // Filtering happens on the server, so the cache key, the fetch and the
    // export all see the same window without any extra plumbing.
    const { from, to } = rangeParams(range, customFrom, customTo);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (q) params.set("q", q);
    return params.toString();
  }, [filters, range, customFrom, customTo, q]);

  const {
    data: customers,
    isRefreshing,
    showSkeleton,
    loadFailed,
    hasLoaded,
    // A customer's totalProjectValue is summed from its projects, so a
    // project edited elsewhere ages this list too — see the listener below.
    refresh: loadCustomers,
    mutate: setCustomers,
  } = useCachedResource<CustomerClient[]>(
    `customers:${filterQuery}`,
    (signal) =>
      fetchJson(`/api/customers?${filterQuery}`, signal).then((data) => data.customers ?? []),
    EMPTY_CUSTOMERS
  );

  useEffect(() => onProjectChanged(loadCustomers), [loadCustomers]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const sortedCustomers = useMemo(
    () => [...customers].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)),
    [customers]
  );

  const { selectedIds, selection, clear } = useBulkSelection(
    sortedCustomers.map((c) => c._id)
  );

  function updateFilter(key: keyof typeof filters, value: string) {
    setFilters((f) => ({ ...f, [key]: value }));
  }

  // "All Time" is the default, so it isn't an active filter; any other
  // window is.
  const activeFilterCount =
    Object.values(filters).filter(Boolean).length + (range === "all" ? 0 : 1);

  function openFiltersSheet() {
    setDraft({ ...filters, range, customFrom, customTo });
    setFiltersOpen(true);
  }

  function applyDraft() {
    setFilters({
      clientType: draft.clientType,
      interestedIn: draft.interestedIn,
      city: draft.city,
      sector: draft.sector,
      messageSent: draft.messageSent,
      owner: draft.owner,
    });
    setRange(draft.range);
    setCustomFrom(draft.customFrom);
    setCustomTo(draft.customTo);
    setFiltersOpen(false);
  }

  async function handleDelete(customer: CustomerClient) {
    const ok = await confirm({
      title: "Delete this customer?",
      message: "This can't be undone.",
      destructive: true,
    });
    if (!ok) return;

    const res = await fetch(`/api/customers/${customer._id}`, { method: "DELETE" });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setToast({ text: data.error ?? "Failed to delete customer.", tone: "danger" });
      return;
    }

    setCustomers((cs) => cs.filter((c) => c._id !== customer._id));
    setToast("Customer deleted");
  }

  async function handleToggleMessageSent(customer: CustomerClient) {
    const result = await setMessageSent("customers", customer._id, !customer.messageSentAt);
    if ("error" in result) {
      setToast({ text: result.error, tone: "danger" });
      return;
    }
    // Reloaded rather than merged: it may no longer match the message filter.
    loadCustomers();
    setToast(result.mark.messageSentAt ? "Marked as message sent" : "Message sent mark removed");
  }

  // Radix triggers are buttons and need an explicit width — see the Leads page.
  // min-w-0 is not redundant next to a fixed width. These sit in a flex row,
  // and a flex item defaults to `min-width: auto` — it refuses to shrink below
  // its content's min-content width, which for the nowrap trigger inside is
  // the full label. Without this, "Custom / G-Shape Kitchen" overrides the
  // 11.5rem, widens the control past its neighbours and shoves the chevron
  // out through the right border.
  const filterWidth = "w-[11.5rem] min-w-0";
  const filterTrigger = "h-9";
  const sheetTrigger = "h-11";

  return (
    <div className="space-y-4">
      <RefreshBar active={isRefreshing && !showSkeleton} />
      {/* One row, icon-only actions below md — see the Leads page. There
          is no import for customers, so this header has two actions. */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 truncate font-heading text-xl font-semibold text-ink">
          All Customers
        </h1>

        <div className="flex shrink-0 items-center gap-2 md:hidden">
          <HeaderIconButton
            icon={Plus}
            label="Add customer"
            variant="primary"
            onClick={() => setAddOpen(true)}
          />
          {canCreate && (
            <HeaderIconButton
              icon={Upload}
              label="Import customers"
              onClick={() => setImportOpen(true)}
            />
          )}
          <HeaderIconButton
            icon={Download}
            label="Export customers"
            onClick={() => setExportOpen(true)}
          />
        </div>

        {/* Desktop actions — unchanged. */}
        <div className="hidden items-center gap-2 md:flex">
          <ExportDialog
            entity="customers"
            viewParams={filterQuery}
            count={hasLoaded ? sortedCustomers.length : null}
          />
          {canCreate && (
            <ImportDialog
              entity="customers"
              onImported={(message) => {
                loadCustomers();
                setToast(message);
              }}
            />
          )}
          <AddCustomerModal
            onSaved={() => {
              loadCustomers();
              setToast("Customer added");
            }}
          />
        </div>
      </div>

      {/* Controlled instances driven by the mobile icon buttons. */}
      <ImportDialog
        entity="customers"
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={(message) => {
          loadCustomers();
          setToast(message);
        }}
      />
      <AddCustomerModal
        open={addOpen}
        onOpenChange={setAddOpen}
        onSaved={() => {
          loadCustomers();
          setToast("Customer added");
          setAddOpen(false);
        }}
      />
      <ExportDialog
        entity="customers"
        viewParams={filterQuery}
        count={hasLoaded ? sortedCustomers.length : null}
        open={exportOpen}
        onOpenChange={setExportOpen}
      />

      <SearchBox
        value={search}
        onChange={setSearch}
        placeholder="Search name, mobile or email"
        ariaLabel="Search customers"
      />

      {/* Desktop filters — md and above. Below md these live in the sheet,
          matching the Leads page. */}
      <div className="hidden flex-wrap items-center gap-2 md:flex">
        <div className={filterWidth}>
          <SelectField
            ariaLabel="Filter by client type"
            value={filters.clientType}
            onValueChange={(v) => updateFilter("clientType", v)}
            options={toOptions(CLIENT_TYPES, "All client types")}
            triggerClassName={filterTrigger}
          />
        </div>
        <div className={filterWidth}>
          <SelectField
            ariaLabel="Filter by interest"
            value={filters.interestedIn}
            onValueChange={(v) => updateFilter("interestedIn", v)}
            options={filterOptions(lists, "interestedIn", "Interested in (any)")}
            triggerClassName={filterTrigger}
          />
        </div>
        <div className={filterWidth}>
          <SelectField
            ariaLabel="Filter by city"
            value={filters.city}
            onValueChange={(v) => updateFilter("city", v)}
            options={filterOptions(lists, "city", "All cities")}
            triggerClassName={filterTrigger}
          />
        </div>
        <div className={filterWidth}>
          <SelectField
            ariaLabel="Filter by sector or society"
            value={filters.sector}
            onValueChange={(v) => updateFilter("sector", v)}
            options={filterOptions(lists, "sector", "All sectors / societies")}
            triggerClassName={filterTrigger}
          />
        </div>
        <div className={filterWidth}>
          <SelectField
            ariaLabel="Filter by message sent"
            value={filters.messageSent}
            onValueChange={(v) => updateFilter("messageSent", v)}
            options={MESSAGE_SENT_FILTERS}
            triggerClassName={filterTrigger}
          />
        </div>
        {canViewAll && (
          <div className={filterWidth}>
            <SelectField
              ariaLabel="Filter by owner"
              value={filters.owner}
              onValueChange={(v) => updateFilter("owner", v)}
              options={[
                { value: "", label: "All owners" },
                { value: UNASSIGNED_OWNER, label: UNASSIGNED_LABEL },
                ...members.map((m) => ({ value: m._id, label: m.name })),
              ]}
              triggerClassName={filterTrigger}
            />
          </div>
        )}
        <DateRangeFilter
          value={range}
          onChange={setRange}
          customFrom={customFrom}
          customTo={customTo}
          onCustomFromChange={setCustomFrom}
          onCustomToChange={setCustomTo}
        />
      </div>

      {/* Mobile filters trigger — below md */}
      <button
        type="button"
        onClick={openFiltersSheet}
        className="flex items-center gap-2 rounded-brand border border-ink/10 bg-white px-3.5 py-2 text-sm font-medium text-ink shadow-sm md:hidden"
      >
        <SlidersHorizontal size={16} className="text-ink-secondary" />
        Filters
        {activeFilterCount > 0 && (
          <span className="ml-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold text-white">
            {activeFilterCount}
          </span>
        )}
      </button>

      {/* How many records the current window covers — without it, a filtered
          list is indistinguishable from a short one. */}
      {hasLoaded && (
        <p className="text-sm text-ink-secondary">
          {sortedCustomers.length} customer{sortedCustomers.length === 1 ? "" : "s"}
          {range === "custom" ? " in the selected range" : ` · ${RANGE_LABELS[range]}`}
        </p>
      )}

      {showSkeleton ? (
        <TableSkeleton rows={6} columns={6} />
      ) : loadFailed ? (
        <LoadError what="customers" onRetry={loadCustomers} />
      ) : sortedCustomers.length === 0 ? (
        <EmptyState
          title={
            q
              ? `No customers match “${q}”`
              : activeFilterCount > 0
                ? "No customers match these filters"
                : "No customers yet"
          }
          description={
            q || activeFilterCount > 0
              ? "Try a different search, a wider date range, or clear the filters."
              : "Convert a lead or add a customer directly to get started."
          }
        />
      ) : (
        <CustomersTable
          customers={sortedCustomers}
          selection={selection}
          showOwner={canViewAll}
          canReassign={canReassign}
          members={members}
          onOwnerChanged={(updated) =>
            setCustomers((cs) => cs.map((c) => (c._id === updated._id ? updated : c)))
          }
          canDelete={canDeleteCustomers}
          onView={setViewCustomerId}
          onEdit={setEditCustomer}
          onToggleMessageSent={handleToggleMessageSent}
          onDelete={handleDelete}
          onLogCall={(customer) =>
            setCallTarget({
              kind: "customers",
              id: customer._id,
              name: customer.name,
              phone: customer.phone,
            })
          }
        />
      )}

      <CustomerBulkBar
        selectedIds={selectedIds}
        members={members}
        note={
          customers.length < sortedCustomers.length
            ? undefined
            : `Select all covers the ${sortedCustomers.length} shown by the current filter.`
        }
        onClear={clear}
        onError={(text) => setToast({ text, tone: "danger" })}
        onDone={(message, tone) => {
          clear();
          loadCustomers();
          setToast(tone ? { text: message, tone } : message);
        }}
      />

      {/* Mobile Filters sheet — below md. Same bottom-sheet treatment as
          the Leads page, including the draft-then-apply behaviour. */}
      <Dialog.Root open={filtersOpen} onOpenChange={setFiltersOpen}>
        <AnimatePresence>
          {filtersOpen && (
            <Dialog.Portal forceMount>
              <Dialog.Overlay asChild forceMount>
                <motion.div
                  className="fixed inset-0 z-[var(--z-modal-backdrop)] bg-ink/30 backdrop-blur-sm md:hidden"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.15 }}
                />
              </Dialog.Overlay>
              <Dialog.Content asChild forceMount>
                <motion.div
                  initial={{ y: "100%" }}
                  animate={{ y: 0 }}
                  exit={{ y: "100%" }}
                  transition={{ type: "spring", stiffness: 380, damping: 38 }}
                  className="fixed inset-x-0 bottom-0 z-[var(--z-modal)] flex max-h-[85vh] flex-col rounded-t-brand bg-white p-5 shadow-xl md:hidden"
                >
                  <div className="flex items-center justify-between">
                    <Dialog.Title className="font-heading text-lg font-semibold text-ink">
                      Filters
                    </Dialog.Title>
                    <Dialog.Close asChild>
                      <button
                        type="button"
                        aria-label="Close filters"
                        className="rounded-brand p-1.5 text-ink-secondary hover:bg-sidebar"
                      >
                        <X size={18} />
                      </button>
                    </Dialog.Close>
                  </div>

                  <div className="mt-4 flex-1 space-y-4 overflow-y-auto">
                    <div>
                      <label className="block text-sm font-medium text-ink">Created</label>
                      <div className="mt-1">
                        <DateRangeFilter
                          layout="stacked"
                          value={draft.range}
                          onChange={(range) => setDraft((d) => ({ ...d, range }))}
                          customFrom={draft.customFrom}
                          customTo={draft.customTo}
                          onCustomFromChange={(customFrom) =>
                            setDraft((d) => ({ ...d, customFrom }))
                          }
                          onCustomToChange={(customTo) => setDraft((d) => ({ ...d, customTo }))}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink">Client Type</label>
                      <div className="mt-1">
                        <SelectField
                          ariaLabel="Client type"
                          value={draft.clientType}
                          onValueChange={(v) => setDraft((d) => ({ ...d, clientType: v }))}
                          options={toOptions(CLIENT_TYPES, "All client types")}
                          triggerClassName={sheetTrigger}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink">Interested In</label>
                      <div className="mt-1">
                        <SelectField
                          ariaLabel="Interested in"
                          value={draft.interestedIn}
                          onValueChange={(v) => setDraft((d) => ({ ...d, interestedIn: v }))}
                          options={filterOptions(lists, "interestedIn", "Interested in (any)")}
                          triggerClassName={sheetTrigger}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink">City</label>
                      <div className="mt-1">
                        <SelectField
                          ariaLabel="City"
                          value={draft.city}
                          onValueChange={(v) => setDraft((f) => ({ ...f, city: v }))}
                          options={filterOptions(lists, "city", "All cities")}
                          triggerClassName={sheetTrigger}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink">Sector / Society</label>
                      <div className="mt-1">
                        <SelectField
                          ariaLabel="Sector / Society"
                          value={draft.sector}
                          onValueChange={(v) => setDraft((f) => ({ ...f, sector: v }))}
                          options={filterOptions(lists, "sector", "All sectors / societies")}
                          triggerClassName={sheetTrigger}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink">WhatsApp Message</label>
                      <div className="mt-1">
                        <SelectField
                          ariaLabel="Message sent"
                          value={draft.messageSent}
                          onValueChange={(v) => setDraft((f) => ({ ...f, messageSent: v }))}
                          options={MESSAGE_SENT_FILTERS}
                          triggerClassName={sheetTrigger}
                        />
                      </div>
                    </div>
                    {canViewAll && (
                      <div>
                        <label className="block text-sm font-medium text-ink">Owner</label>
                        <div className="mt-1">
                          <SelectField
                            ariaLabel="Owner"
                            value={draft.owner}
                            onValueChange={(v) => setDraft((d) => ({ ...d, owner: v }))}
                            options={[
                  { value: "", label: "All owners" },
                  { value: UNASSIGNED_OWNER, label: UNASSIGNED_LABEL },
                  ...members.map((m) => ({ value: m._id, label: m.name })),
                ]}
                            triggerClassName={sheetTrigger}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex shrink-0 gap-2 border-t border-ink/10 pt-4">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          clientType: "",
                          interestedIn: "",
                          city: "",
                          sector: "",
                          messageSent: "",
                          owner: "",
                          range: "all",
                          customFrom: "",
                          customTo: "",
                        })
                      }
                      className="rounded-brand border border-ink/10 px-4 py-2.5 text-sm font-medium text-ink-secondary hover:bg-sidebar"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={applyDraft}
                      className="flex-1 rounded-brand gradient-primary px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:gradient-primary/90"
                    >
                      Apply
                    </button>
                  </div>
                </motion.div>
              </Dialog.Content>
            </Dialog.Portal>
          )}
        </AnimatePresence>
      </Dialog.Root>

      {/* Opens the record a notification link points at. */}
      <RecordDeepLink param="customer" onOpen={setViewCustomerId} />
      {/* Lets /leads?owner=unassigned and the matching notification land on
          an actually-filtered list. */}
      <FilterDeepLink
        param="owner"
        onApply={(owner) => {
          setFilters((f) => ({ ...f, owner }));
          setDraft((d) => ({ ...d, owner }));
        }}
      />

      <CustomerDetailModal
        customerId={viewCustomerId}
        onOpenChange={(next) => {
          if (!next) setViewCustomerId(null);
        }}
        onCustomerChanged={loadCustomers}
        onDeleted={(id) => {
          setCustomers((cs) => cs.filter((c) => c._id !== id));
          setToast("Customer deleted");
        }}
      />

      <AddCustomerModal
        customer={editCustomer ?? undefined}
        open={!!editCustomer}
        onOpenChange={(next) => {
          if (!next) setEditCustomer(null);
        }}
        onSaved={() => {
          loadCustomers();
          setEditCustomer(null);
          setToast("Customer updated");
        }}
      />

      <CallLogModal
        target={callTarget}
        onOpenChange={(next) => {
          if (!next) setCallTarget(null);
        }}
        onLogged={() => {
          loadCustomers();
          setToast("Call logged");
        }}
      />

      <Toast message={toast} />
    </div>
  );
}
