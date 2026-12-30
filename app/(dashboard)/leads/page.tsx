"use client";

import { useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { Download, Flame, Plus, ShieldAlert, SlidersHorizontal, Upload, X } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { AddLeadModal } from "@/components/leads/AddLeadModal";
import { LeadDetailModal } from "@/components/leads/LeadDetailModal";
import { RecordDeepLink } from "@/components/RecordDeepLink";
import { FilterDeepLink } from "@/components/FilterDeepLink";
import { SelectField, toOptions } from "@/components/SelectField";
import { LeadsTable } from "@/components/leads/LeadsTable";
import { CustomerDetailModal } from "@/components/customers/CustomerDetailModal";
import { Toast, type ToastMessage } from "@/components/Toast";
import { CallLogModal, type CallLogTarget } from "@/components/CallLogModal";
import { useConfirm } from "@/components/ConfirmDialog";
import { useStageOutcome } from "@/components/leads/StageOutcomeDialog";
import { LeadBulkBar } from "@/components/leads/LeadBulkBar";
import { useBulkSelection } from "@/components/useBulkSelection";
import {
  CLIENT_TYPES,
  FILTERABLE_STAGES,
  UNASSIGNED_LABEL,
  UNASSIGNED_OWNER,
  STAGE_BG,
  STAGE_TABS,
  type Stage,
} from "@/lib/constants";
import { ExportDialog } from "@/components/ExportDialog";
import { HeaderIconButton } from "@/components/HeaderIconButton";
import { ImportDialog } from "@/components/leads/ImportDialog";
import { onLeadCreated } from "@/lib/leadEvents";
import { filterOptions } from "@/lib/lists";
import { useLists } from "@/components/providers/SettingsProvider";
import { useCachedResource } from "@/lib/useCachedResource";
import { fetchJson } from "@/lib/fetchJson";
import { LoadError } from "@/components/LoadError";
import { RefreshBar, TableSkeleton } from "@/components/Skeleton";
import type { LeadClient, TeamMember } from "@/lib/types";
import { SearchBox, useDebouncedValue } from "@/components/SearchBox";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { setMessageSent } from "@/components/MessageSent";
import { rangeParams, type RangeKey } from "@/lib/dateRange";
import { MESSAGE_SENT_FILTERS } from "@/lib/messageSent";
import { todayInIndia } from "@/lib/payments";
import { normalisePhone } from "@/lib/phone";
import { setLeadSpam } from "@/components/leads/spamActions";

// Stable identity: a fresh [] each render would be a new "empty" value every
// time and defeat the cache's change detection.
const EMPTY_LEADS: LeadClient[] = [];

const EMPTY_FILTERS = {
  source: "",
  clientType: "",
  interestedIn: "",
  city: "",
  sector: "",
  lostReason: "",
  owner: "",
  /** "1" shows only leads missing a source, name or mobile. */
  needsDetails: "",
  /** "yes" or "no" — see lib/messageSent. */
  messageSent: "",
  /** "1" shows only leads whose mobile is on another lead too. */
  sharedMobile: "",
};

const EMPTY_PERIOD = { range: "all" as RangeKey, customFrom: "", customTo: "" };

const SHARED_MOBILE_OPTIONS = [
  { value: "", label: "Any mobile" },
  { value: "1", label: "Shared mobile" },
];

const DETAILS_OPTIONS = [
  { value: "", label: "Any details" },
  { value: "1", label: "Needs details" },
];

export default function AllLeadsPage() {
  const lists = useLists();
  const { can } = usePermissions();
  // Owner column/filter follow read breadth; the reassign dropdown needs the
  // roster, which only team.reassign grants.
  const canViewAll = can("leads.view_all");
  const canReassign = can("team.reassign");
  const canDeleteLeads = can("leads.delete");
  // Exporting is a read of what you can already see, so it follows read
  // breadth rather than needing its own permission.
  const canExport = canViewAll || can("leads.create");

  const confirm = useConfirm();
  const askOutcome = useStageOutcome();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [draftFilters, setDraftFilters] = useState(EMPTY_FILTERS);
  // By enquiry date. "All Time" by default, as on Customers.
  const [period, setPeriod] = useState(EMPTY_PERIOD);
  const [draftPeriod, setDraftPeriod] = useState(EMPTY_PERIOD);
  const [filtersOpen, setFiltersOpen] = useState(false);
  // "Hot" shares the stage tab row but filters on the flag, not the stage.
  // "Spam" is a different list altogether, fetched from the server's Spam
  // view rather than filtered out of this one.
  const [selectedStage, setSelectedStage] = useState<Stage | "All" | "Hot" | "Spam">("All");
  const inSpamView = selectedStage === "Spam";
  // Server-side search by name, mobile or email. Debounced so typing a
  // number doesn't fire a request per digit.
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  const [viewLeadId, setViewLeadId] = useState<string | null>(null);
  const [editLead, setEditLead] = useState<LeadClient | null>(null);
  const [viewCustomerId, setViewCustomerId] = useState<string | null>(null);
  const [callTarget, setCallTarget] = useState<CallLogTarget | null>(null);
  const [toast, setToast] = useState<ToastMessage>(null);
  // Opened by the mobile icon buttons; the desktop header uses each
  // dialog's own labelled trigger instead.
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    if (canViewAll || canReassign) {
      fetch("/api/team?assignable=1")
        .then((res) => res.json())
        .then((data) => setMembers(data.members ?? []))
        .catch(() => {});
    }
  }, [canViewAll, canReassign]);

  // Each filter combination is its own cache key, so going back to a filter
  // you've already used renders instantly and revalidates underneath.
  const baseQuery = useMemo(() => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value) params.set(key, value);
    });
    // The day in India, whatever this device's clock is set to.
    const { from, to } = rangeParams(
      period.range,
      period.customFrom,
      period.customTo,
      todayInIndia()
    );
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (q) params.set("q", q);
    return params.toString();
  }, [filters, period, q]);
  // What the visible list (and "Current view" export) is fetched with.
  const filterQuery = inSpamView
    ? [baseQuery, "view=spam"].filter(Boolean).join("&")
    : baseQuery;

  const {
    data: leads,
    isRefreshing,
    showSkeleton,
    loadFailed,
    hasLoaded,
    refresh,
    mutate: setLeads,
  } = useCachedResource<LeadClient[]>(
    `leads:${baseQuery}`,
    (signal) =>
      fetchJson(`/api/leads?${baseQuery}`, signal).then((data) => data.leads ?? []),
    EMPTY_LEADS
  );

  // The Spam view's own list — only fetched while its tab is open; the idle
  // key resolves to nothing without a request.
  const {
    data: spamLeads,
    showSkeleton: spamSkeleton,
    loadFailed: spamFailed,
    refresh: refreshSpam,
    mutate: setSpamLeads,
  } = useCachedResource<LeadClient[]>(
    inSpamView ? `leads:spam:${baseQuery}` : "leads:spam:idle",
    (signal) =>
      inSpamView
        ? fetchJson(`/api/leads?${baseQuery}&view=spam`, signal).then((data) => data.leads ?? [])
        : Promise.resolve(EMPTY_LEADS),
    EMPTY_LEADS
  );

  // Always shown on the Spam tab, so a wrongly flagged enquiry gets noticed.
  const {
    data: spamCount,
    hasLoaded: spamCountLoaded,
    refresh: refreshSpamCount,
  } = useCachedResource<number>(
    "leads:spam-count",
    (signal) =>
      fetchJson("/api/leads/spam-count", signal).then((data) =>
        typeof data.count === "number" ? data.count : 0
      ),
    0
  );

  /** " (12)" once the number is known, nothing before: never a false zero. */
  const tabCount = (n: number, known = hasLoaded) => (known ? ` (${n})` : "");

  /** Edits merge into whichever list is on screen. */
  const setVisible = inSpamView ? setSpamLeads : setLeads;

  function refreshAll() {
    refresh();
    refreshSpam();
    refreshSpamCount();
  }

  useEffect(() => onLeadCreated(() => refresh()), [refresh]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const sortedLeads = useMemo(
    () =>
      [...leads].sort((a, b) => {
        // Leads sharing a mobile sit together, or the pairs can't be seen.
        if (filters.sharedMobile) {
          const byMobile = normalisePhone(a.phone).localeCompare(normalisePhone(b.phone));
          if (byMobile) return byMobile;
        }
        // Hot first, then the existing newest-first order within each group.
        if (!!a.isHot !== !!b.isHot) return a.isHot ? -1 : 1;
        return a.createdAt < b.createdAt ? 1 : -1;
      }),
    [leads, filters.sharedMobile]
  );

  const counts = useMemo(() => {
    const c: Record<Stage, number> = {} as Record<Stage, number>;
    for (const stage of FILTERABLE_STAGES) c[stage] = 0;
    for (const lead of sortedLeads) c[lead.stage] = (c[lead.stage] ?? 0) + 1;
    return c;
  }, [sortedLeads]);

  const hotCount = useMemo(() => sortedLeads.filter((l) => l.isHot).length, [sortedLeads]);

  const filteredLeads = useMemo(() => {
    if (selectedStage === "Spam") return spamLeads;
    if (selectedStage === "All") return sortedLeads;
    if (selectedStage === "Hot") return sortedLeads.filter((l) => l.isHot);
    return sortedLeads.filter((l) => l.stage === selectedStage);
  }, [sortedLeads, spamLeads, selectedStage]);

  // Selection tracks exactly what the filters currently show.
  const { selectedIds, selection, clear } = useBulkSelection(
    filteredLeads.map((l) => l._id)
  );

  function updateFilter(key: keyof typeof filters, value: string) {
    setFilters((f) => ({ ...f, [key]: value }));
  }

  function openFiltersSheet() {
    setDraftFilters(filters);
    setDraftPeriod(period);
    setFiltersOpen(true);
  }

  function applyDraftFilters() {
    setFilters(draftFilters);
    setPeriod(draftPeriod);
    setFiltersOpen(false);
  }

  const activeFilterCount =
    Object.values(filters).filter(Boolean).length + (period.range === "all" ? 0 : 1);

  async function handleDelete(lead: LeadClient) {
    const ok = await confirm({
      title: "Delete this lead?",
      message: "This can't be undone.",
      destructive: true,
    });
    if (!ok) return;

    setVisible((ls) => ls.filter((l) => l._id !== lead._id));

    const res = await fetch(`/api/leads/${lead._id}`, { method: "DELETE" });

    if (!res.ok) {
      refreshAll();
      return;
    }

    setToast("Lead deleted");
  }

  async function handleConvert(lead: LeadClient) {
    const outcome = await askOutcome({
      stage: "Won",
      title: `Convert "${lead.name}" to a customer?`,
      message: "The lead is kept as a historical record and its stage is set to Won.",
      confirmLabel: "Convert",
      finalDealValue: lead.finalDealValue,
    });
    if (!outcome) return;

    const res = await fetch(`/api/leads/${lead._id}/convert`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(outcome),
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      // 409 means it was already converted — jump straight to that customer.
      if (res.status === 409 && data.customerId) {
        setViewCustomerId(data.customerId);
        refresh();
        return;
      }
      setToast({ text: data.error ?? "Failed to convert lead.", tone: "danger" });
      return;
    }

    await refresh();
    setToast("Lead converted — customer record created. Moved to Customers.");
    setViewCustomerId(data.customer._id);
  }

  async function handleToggleSpam(lead: LeadClient) {
    const toSpam = !lead.isSpam;
    if (toSpam) {
      const ok = await confirm({
        title: `Mark "${lead.name}" as spam?`,
        message:
          "It moves to the Spam view and leaves every list, count and reminder. Nothing is deleted — Not spam puts it back.",
        confirmLabel: "Mark as spam",
      });
      if (!ok) return;
    }
    const result = await setLeadSpam(lead, toSpam);
    if ("error" in result) {
      setToast({ text: result.error, tone: "danger" });
      return;
    }
    // It has changed lists either way, so both reload.
    refreshAll();
    setToast(toSpam ? "Moved to Spam" : "Moved back to leads");
  }

  async function handleToggleMessageSent(lead: LeadClient) {
    const result = await setMessageSent("leads", lead._id, !lead.messageSentAt);
    if ("error" in result) {
      setToast({ text: result.error, tone: "danger" });
      return;
    }
    // Reloaded rather than merged: it may no longer match the message filter.
    refreshAll();
    setToast(result.mark.messageSentAt ? "Marked as message sent" : "Message sent mark removed");
  }

  function tabClass(active: boolean, stage?: Stage) {
    if (!active) {
      return "border border-ink/10 bg-white text-ink-secondary hover:bg-sidebar/40";
    }
    return stage
      ? `border border-transparent text-ink ${STAGE_BG[stage]}`
      : "border border-transparent gradient-primary text-white";
  }

  // A native <select> sized itself to its widest option; a Radix trigger is a
  // button and has to be told. Fixed widths keep the filter row from
  // reflowing every time the selection changes length.
  // min-w-0 is not redundant next to a fixed width. These sit in a flex row,
  // and a flex item defaults to `min-width: auto` — it refuses to shrink below
  // its content's min-content width, which for the nowrap trigger inside is
  // the full label. Without this, "Custom / G-Shape Kitchen" overrides the
  // 11.5rem, widens the control past its neighbours and shoves the chevron
  // out through the right border.
  const filterWidth = "w-[11.5rem] min-w-0";
  const filterTrigger = "h-9";
  // The sheet's controls are 44px tall for touch, and full width.
  const sheetTrigger = "h-11";

  return (
    <div className="space-y-4">
      <RefreshBar active={isRefreshing && !showSkeleton} />
      {/* Title and actions share one row at every width. Below md the
          actions are icon-only, which is what makes that fit: three labelled
          buttons at 390px forced "All Leads" onto two lines and wrapped "Add
          Lead" inside its own button. The title truncates rather than wraps,
          so a longer one can never push the row wider than the screen. */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 truncate font-heading text-xl font-semibold text-ink">
          All Leads
        </h1>

        {/* Mobile actions — icon-only. Order matches the desktop row read
            right to left by importance: add, then import, then export. */}
        <div className="flex shrink-0 items-center gap-2 md:hidden">
          <HeaderIconButton
            icon={Plus}
            label="Add lead"
            variant="primary"
            onClick={() => setAddOpen(true)}
          />
          {can("leads.create") && (
            <HeaderIconButton icon={Upload} label="Import leads" onClick={() => setImportOpen(true)} />
          )}
          {canExport && (
            <HeaderIconButton icon={Download} label="Export leads" onClick={() => setExportOpen(true)} />
          )}
        </div>

        {/* Desktop actions — unchanged. */}
        <div className="hidden items-center gap-2 md:flex">
          {/* Exporting is a read of what you can already see, so it follows
              read breadth rather than needing its own permission. */}
          {canExport ? (
            <ExportDialog entity="leads" viewParams={filterQuery} count={hasLoaded ? sortedLeads.length : null} />
          ) : null}
          {can("leads.create") && (
            <ImportDialog
              onImported={(message) => {
                refresh();
                setToast(message);
              }}
            />
          )}
          <AddLeadModal />
        </div>
      </div>

      {/* Controlled instances driven by the mobile icon buttons. They
          render no trigger of their own. */}
      <AddLeadModal open={addOpen} onOpenChange={setAddOpen} />
      <ExportDialog
        entity="leads"
        viewParams={filterQuery}
        count={hasLoaded ? sortedLeads.length : null}
        open={exportOpen}
        onOpenChange={setExportOpen}
      />
      <ImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={(message) => {
          refresh();
          setToast(message);
        }}
      />

      {/* Stage tabs. Both edge fades come from .pipeline-scroll — see
          globals.css. This used to be a right-hand gradient driven by an
          onScroll listener, which covered only one edge and needed a resize
          handler to stay correct. */}
      <div>
        <div className="pipeline-scroll flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedStage("All")}
            className={`shrink-0 whitespace-nowrap rounded-brand px-3.5 py-1.5 text-sm font-medium transition-colors ${tabClass(
              selectedStage === "All"
            )}`}
          >
            All{tabCount(sortedLeads.length)}
          </button>
          <button
            type="button"
            onClick={() => setSelectedStage("Hot")}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-brand px-3.5 py-1.5 text-sm font-medium transition-colors ${
              selectedStage === "Hot"
                ? "border border-transparent bg-warning text-white"
                : "border border-ink/10 bg-white text-ink-secondary hover:bg-sidebar/40"
            }`}
          >
            <Flame size={14} fill={selectedStage === "Hot" ? "currentColor" : "none"} />
            Hot{tabCount(hotCount)}
          </button>
          {/* STAGE_TABS, not FILTERABLE_STAGES — no Won tab, and nothing for
              one to show: the leads route excludes Won from this list, so it
              is absent from "All" above too. */}
          {STAGE_TABS.map((stage) => (
            <button
              key={stage}
              type="button"
              onClick={() => setSelectedStage(stage)}
              className={`shrink-0 whitespace-nowrap rounded-brand px-3.5 py-1.5 text-sm font-medium transition-colors ${tabClass(
                selectedStage === stage,
                stage
              )}`}
            >
              {stage}
              {tabCount(counts[stage])}
            </button>
          ))}
          {/* Last, and visually apart: not a stage but a separate list. The
              count is always shown so flagged enquiries get looked at. */}
          <button
            type="button"
            onClick={() => setSelectedStage("Spam")}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-brand px-3.5 py-1.5 text-sm font-medium transition-colors ${
              inSpamView
                ? "border border-transparent bg-danger text-white"
                : "border border-ink/10 bg-white text-ink-secondary hover:bg-sidebar/40"
            }`}
          >
            <ShieldAlert size={14} />
            Spam{tabCount(spamCount, spamCountLoaded)}
          </button>
        </div>
      </div>

      {/* Search sits above the filters at every width — it's the one
          control used on a phone as much as at a desk. */}
      <SearchBox
        value={search}
        onChange={setSearch}
        placeholder="Search name, mobile or email"
        ariaLabel="Search leads"
      />

      {/* Desktop filters — md and above */}
      <div className="hidden flex-wrap items-center gap-2 md:flex">
        <div className={filterWidth}>
          <SelectField
            ariaLabel="Filter by missing details"
            value={filters.needsDetails}
            onValueChange={(v) => updateFilter("needsDetails", v)}
            options={DETAILS_OPTIONS}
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
        <div className={filterWidth}>
          <SelectField
            ariaLabel="Filter by shared mobile"
            value={filters.sharedMobile}
            onValueChange={(v) => updateFilter("sharedMobile", v)}
            options={SHARED_MOBILE_OPTIONS}
            triggerClassName={filterTrigger}
          />
        </div>
        <div className={filterWidth}>
          <SelectField
            ariaLabel="Filter by source"
            value={filters.source}
            onValueChange={(v) => updateFilter("source", v)}
            options={filterOptions(lists, "source", "All sources")}
            triggerClassName={filterTrigger}
          />
        </div>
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
            ariaLabel="Filter by lost reason"
            value={filters.lostReason}
            onValueChange={(v) => updateFilter("lostReason", v)}
            options={filterOptions(lists, "lostReason", "Any lost reason")}
            triggerClassName={filterTrigger}
          />
        </div>
        {canViewAll && (
          <div className={filterWidth}>
            <SelectField
              ariaLabel="Filter by owner"
              value={filters.owner}
              onValueChange={(v) => updateFilter("owner", v)}
              // Unassigned is admin-only in effect: without view_all the scope
              // filter already pins owner to the current user, so this whole
              // control never renders for them.
              options={[
                { value: "", label: "All owners" },
                { value: UNASSIGNED_OWNER, label: UNASSIGNED_LABEL },
                ...members.map((m) => ({ value: m._id, label: m.name })),
              ]}
              triggerClassName={filterTrigger}
            />
          </div>
        )}
        <div
          role="group"
          aria-label="Enquiry date"
          className="flex w-full flex-wrap items-center gap-2"
        >
          <span className="text-sm text-ink-secondary">Enquiry date</span>
          <DateRangeFilter
            value={period.range}
            onChange={(range) => setPeriod((p) => ({ ...p, range }))}
            customFrom={period.customFrom}
            customTo={period.customTo}
            onCustomFromChange={(customFrom) => setPeriod((p) => ({ ...p, customFrom }))}
            onCustomToChange={(customTo) => setPeriod((p) => ({ ...p, customTo }))}
          />
        </div>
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

      {(inSpamView ? spamSkeleton : showSkeleton) ? (
        <TableSkeleton rows={6} columns={7} />
      ) : (inSpamView ? spamFailed : loadFailed) ? (
        <LoadError what="leads" onRetry={refreshAll} />
      ) : sortedLeads.length === 0 && !inSpamView && !q && activeFilterCount === 0 ? (
        <EmptyState
          title="No leads yet"
          description="Add your first lead to get started."
        />
      ) : (
        <div>
            {filteredLeads.length === 0 ? (
              <div className="flex items-center justify-center rounded-brand border border-dashed border-ink/15 bg-white px-6 py-16 text-center">
                <p className="text-sm text-ink-secondary">
                  {inSpamView
                    ? "Nothing in Spam."
                    : q
                      ? `No leads match “${q}”.`
                      : selectedStage === "Hot"
                        ? "No hot leads. Use the flame icon on a row to mark one."
                        : activeFilterCount > 0
                          ? "No leads match these filters."
                          : "No leads in this stage."}
                </p>
              </div>
            ) : (
              <LeadsTable
                leads={filteredLeads}
                selection={selection}
                showOwner={canViewAll}
                canReassign={canReassign}
                members={members}
                onOwnerChanged={(updated) =>
                  setVisible((ls) => ls.map((l) => (l._id === updated._id ? updated : l)))
                }
                onToggleSpam={handleToggleSpam}
                onToggleMessageSent={handleToggleMessageSent}
                canDelete={canDeleteLeads}
                showStageColumn={
                  selectedStage === "All" || selectedStage === "Hot" || selectedStage === "Spam"
                }
                onView={setViewLeadId}
                onEdit={setEditLead}
                onDelete={handleDelete}
                onStageChange={(updated) =>
                  // No stage hides a lead now, so every change is a merge.
                  setVisible((ls) => ls.map((l) => (l._id === updated._id ? updated : l)))
                }
                onHotChanged={(updated) =>
                  setVisible((ls) => ls.map((l) => (l._id === updated._id ? updated : l)))
                }
                onLogCall={(lead) =>
                  setCallTarget({
                    kind: "leads",
                    id: lead._id,
                    name: lead.name,
                    phone: lead.phone,
                    nextFollowUpDate: lead.nextFollowUpDate,
                  })
                }
                onFollowUpChanged={(updated) => {
                  setVisible((ls) =>
                    ls.map((l) => (l._id === updated._id ? updated : l))
                  );
                  setToast("Follow-up date updated");
                }}
                onStageConverted={() => {
                  // Reload so the stage tab counts drop the converted lead.
                  refresh();
                  setToast("Lead converted — customer record created. Moved to Customers.");
                }}
                onStageError={(text) => setToast({ text, tone: "danger" })}
                onConvert={handleConvert}
                onViewCustomer={setViewCustomerId}
              />
            )}
        </div>
      )}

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
                      <label className="block text-sm font-medium text-ink">Enquiry Date</label>
                      <div className="mt-1">
                        <DateRangeFilter
                          layout="stacked"
                          value={draftPeriod.range}
                          onChange={(range) => setDraftPeriod((p) => ({ ...p, range }))}
                          customFrom={draftPeriod.customFrom}
                          customTo={draftPeriod.customTo}
                          onCustomFromChange={(customFrom) =>
                            setDraftPeriod((p) => ({ ...p, customFrom }))
                          }
                          onCustomToChange={(customTo) =>
                            setDraftPeriod((p) => ({ ...p, customTo }))
                          }
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink">WhatsApp Message</label>
                      <div className="mt-1">
                        <SelectField
                          ariaLabel="Message sent"
                          value={draftFilters.messageSent}
                          onValueChange={(v) => setDraftFilters((f) => ({ ...f, messageSent: v }))}
                          options={MESSAGE_SENT_FILTERS}
                          triggerClassName={sheetTrigger}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink">Mobile</label>
                      <div className="mt-1">
                        <SelectField
                          ariaLabel="Shared mobile"
                          value={draftFilters.sharedMobile}
                          onValueChange={(v) => setDraftFilters((f) => ({ ...f, sharedMobile: v }))}
                          options={SHARED_MOBILE_OPTIONS}
                          triggerClassName={sheetTrigger}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink">Details</label>
                      <div className="mt-1">
                        <SelectField
                          ariaLabel="Missing details"
                          value={draftFilters.needsDetails}
                          onValueChange={(v) => setDraftFilters((f) => ({ ...f, needsDetails: v }))}
                          options={DETAILS_OPTIONS}
                          triggerClassName={sheetTrigger}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink">Source</label>
                      <div className="mt-1">
                        <SelectField
                          ariaLabel="Source"
                          value={draftFilters.source}
                          onValueChange={(v) => setDraftFilters((f) => ({ ...f, source: v }))}
                          options={filterOptions(lists, "source", "All sources")}
                          triggerClassName={sheetTrigger}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink">Client Type</label>
                      <div className="mt-1">
                        <SelectField
                          ariaLabel="Client type"
                          value={draftFilters.clientType}
                          onValueChange={(v) => setDraftFilters((f) => ({ ...f, clientType: v }))}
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
                          value={draftFilters.interestedIn}
                          onValueChange={(v) => setDraftFilters((f) => ({ ...f, interestedIn: v }))}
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
                          value={draftFilters.city}
                          onValueChange={(v) => setDraftFilters((f) => ({ ...f, city: v }))}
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
                          value={draftFilters.sector}
                          onValueChange={(v) => setDraftFilters((f) => ({ ...f, sector: v }))}
                          options={filterOptions(lists, "sector", "All sectors / societies")}
                          triggerClassName={sheetTrigger}
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink">Lost Reason</label>
                      <div className="mt-1">
                        <SelectField
                          ariaLabel="Lost Reason"
                          value={draftFilters.lostReason}
                          onValueChange={(v) => setDraftFilters((f) => ({ ...f, lostReason: v }))}
                          options={filterOptions(lists, "lostReason", "Any lost reason")}
                          triggerClassName={sheetTrigger}
                        />
                      </div>
                    </div>
                    {canReassign && (
                      <div>
                        <label className="block text-sm font-medium text-ink">Owner</label>
                        <div className="mt-1">
                          <SelectField
                            ariaLabel="Owner"
                            value={draftFilters.owner}
                            onValueChange={(v) => setDraftFilters((f) => ({ ...f, owner: v }))}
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
                      onClick={() => {
                        setDraftFilters(EMPTY_FILTERS);
                        setDraftPeriod(EMPTY_PERIOD);
                      }}
                      className="rounded-brand border border-ink/10 px-4 py-2.5 text-sm font-medium text-ink-secondary hover:bg-sidebar"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={applyDraftFilters}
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

      <LeadBulkBar
        selectedIds={selectedIds}
        members={members}
        note={
          !inSpamView && filteredLeads.length < sortedLeads.length
            ? `Select all covers the ${filteredLeads.length} shown by the current filter, not all ${sortedLeads.length} leads.`
            : undefined
        }
        inSpamView={inSpamView}
        onClear={clear}
        onError={(text) => setToast({ text, tone: "danger" })}
        onDone={(message, tone) => {
          clear();
          refreshAll();
          setToast(tone ? { text: message, tone } : message);
        }}
      />

      {/* Opens the record a notification link points at. */}
      <RecordDeepLink param="lead" onOpen={setViewLeadId} />
      {/* Lets /leads?owner=unassigned and the matching notification land on
          an actually-filtered list. */}
      <FilterDeepLink
        param="owner"
        onApply={(owner) => {
          setFilters((f) => ({ ...f, owner }));
          setDraftFilters((f) => ({ ...f, owner }));
        }}
      />
      {/* /leads?sharedMobile=1, from the dashboard. */}
      <FilterDeepLink
        param="sharedMobile"
        onApply={() => {
          setFilters((f) => ({ ...f, sharedMobile: "1" }));
          setDraftFilters((f) => ({ ...f, sharedMobile: "1" }));
        }}
      />

      <LeadDetailModal
        leadId={viewLeadId}
        onOpenChange={(next) => {
          if (!next) setViewLeadId(null);
        }}
        onChanged={refreshAll}
        onDeleted={(id) => {
          setVisible((ls) => ls.filter((l) => l._id !== id));
          setToast("Lead deleted");
        }}
        onViewCustomer={setViewCustomerId}
      />

      <CustomerDetailModal
        customerId={viewCustomerId}
        onOpenChange={(next) => {
          if (!next) setViewCustomerId(null);
        }}
        onCustomerChanged={refresh}
      />

      <AddLeadModal
        lead={editLead ?? undefined}
        open={!!editLead}
        onOpenChange={(next) => {
          if (!next) setEditLead(null);
        }}
        onSaved={(updated) => {
          setVisible((ls) => ls.map((l) => (l._id === updated._id ? updated : l)));
          setEditLead(null);
          // Editing the stage no longer creates a customer, so there is no
          // conversion outcome to report here.
          setToast("Lead updated");
        }}
      />

      <CallLogModal
        target={callTarget}
        onOpenChange={(next) => {
          if (!next) setCallTarget(null);
        }}
        onLogged={(updated, followUpUpdated) => {
          const lead = updated as unknown as LeadClient;
          setVisible((ls) => ls.map((l) => (l._id === lead._id ? { ...l, ...lead } : l)));
          setToast(
            followUpUpdated ? "Call logged and follow-up date updated" : "Call logged"
          );
        }}
      />

      <Toast message={toast} />
    </div>
  );
}
