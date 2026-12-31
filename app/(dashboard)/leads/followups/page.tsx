"use client";

import { useEffect, useMemo, useState } from "react";
import { Flame, Plus } from "lucide-react";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { EmptyState } from "@/components/EmptyState";
import { LeadDetailModal } from "@/components/leads/LeadDetailModal";
import { RecordDeepLink } from "@/components/RecordDeepLink";
import { FilterDeepLink } from "@/components/FilterDeepLink";
import { useSettings } from "@/components/providers/SettingsProvider";
import { setMessageSent } from "@/components/MessageSent";
import { LeadsTable } from "@/components/leads/LeadsTable";
import { AddLeadModal } from "@/components/leads/AddLeadModal";
import { HeaderIconButton } from "@/components/HeaderIconButton";
import { Toast, type ToastMessage } from "@/components/Toast";
import { CallLogModal, type CallLogTarget } from "@/components/CallLogModal";
import { useConfirm } from "@/components/ConfirmDialog";
import { LeadBulkBar } from "@/components/leads/LeadBulkBar";
import { useBulkSelection } from "@/components/useBulkSelection";
import { onLeadCreated } from "@/lib/leadEvents";
import {
  startOfToday,
  daysBetween,
  isOverdue,
  FOLLOW_UP_WINDOWS,
  FOLLOW_UP_WINDOW_LABELS,
  type FollowUpWindow,
} from "@/lib/followupDates";
import { useCachedResource } from "@/lib/useCachedResource";
import { fetchJson } from "@/lib/fetchJson";
import { LoadError } from "@/components/LoadError";
import { RefreshBar, TableSkeleton } from "@/components/Skeleton";
import type { LeadClient, TeamMember } from "@/lib/types";
import { formatDate } from "@/lib/formatDate";

type FollowUpPayload = {
  leads: LeadClient[];
  counts: Record<FollowUpWindow, number> | null;
};

const EMPTY_PAYLOAD: FollowUpPayload = { leads: [], counts: null };

export default function FollowUpsPage() {
  const { stuckDays } = useSettings();
  const { can } = usePermissions();

  const confirm = useConfirm();
  // Opens on Today. There is no combined overdue+today view any more, and
  // defaulting to Overdue meant a follow-up scheduled for today didn't show
  // on the page until tomorrow — by which point it was already late.
  // Must match the route's fallback, or the first paint would fetch one
  // window while the tab strip highlighted another.
  const [window, setWindow] = useState<FollowUpWindow>("today");
  const [viewLeadId, setViewLeadId] = useState<string | null>(null);
  const [editLead, setEditLead] = useState<LeadClient | null>(null);
  const [callTarget, setCallTarget] = useState<CallLogTarget | null>(null);
  const [toast, setToast] = useState<ToastMessage>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [addOpen, setAddOpen] = useState(false);

  // Filtering and counting both happen server-side; the client only picks
  // which window to ask for. Each window is cached under its own key, so
  // switching back to one you've already opened shows its rows immediately
  // and revalidates underneath.
  const {
    data: payload,
    isRefreshing,
    showSkeleton,
    loadFailed,
    refresh,
    mutate,
  } = useCachedResource<FollowUpPayload>(
    `followups:${window}`,
    (signal) =>
      fetchJson(`/api/leads/followups?window=${window}`, signal).then((data) => ({
        leads: data.leads ?? [],
        counts: data.counts ?? null,
      })),
    EMPTY_PAYLOAD
  );

  // The Stuck list comes longest wait first; the heading turns it round.
  const [longestFirst, setLongestFirst] = useState(true);
  const leads = useMemo(
    () => (window === "stuck" && !longestFirst ? [...payload.leads].reverse() : payload.leads),
    [payload.leads, window, longestFirst]
  );
  const counts = payload.counts;
  const { selectedIds, selection, clear } = useBulkSelection(leads.map((l) => l._id));

  useEffect(() => onLeadCreated(() => refresh()), [refresh]);

  useEffect(() => {
    // Needed only for the bulk reassign dropdown.
    if (!can("team.reassign")) return;
    fetch("/api/team?assignable=1")
      .then((res) => res.json())
      .then((data) => setMembers(data.members ?? []))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  async function handleDelete(lead: LeadClient) {
    const ok = await confirm({
      title: "Delete this lead?",
      message: "This can't be undone.",
      destructive: true,
    });
    if (!ok) return;

    const previous = payload.leads;
    mutate((p) => ({ ...p, leads: p.leads.filter((l) => l._id !== lead._id) }));

    const res = await fetch(`/api/leads/${lead._id}`, { method: "DELETE" });

    if (!res.ok) {
      mutate((p) => ({ ...p, leads: previous }));
      return;
    }

    setToast("Lead deleted");
  }

  async function handleToggleMessageSent(lead: LeadClient) {
    const result = await setMessageSent("leads", lead._id, !lead.messageSentAt);
    if ("error" in result) {
      setToast({ text: result.error, tone: "danger" });
      return;
    }
    // Reloaded rather than merged: it may no longer match the message filter.
    refresh();
    setToast(result.mark.messageSentAt ? "Marked as message sent" : "Message sent mark removed");
  }

  return (
    <div className="space-y-4">
      <RefreshBar active={isRefreshing && !showSkeleton} />
      {/* Same header shape as All Leads. This page lost its only way to add
          a lead when the floating button was removed, and it is a page you
          sit on all day — having to navigate to All Leads first to log
          something that came out of a call is the wrong flow.

          Ungated, matching All Leads: the trigger there is not behind
          leads.create either, and creation is enforced by the route. Adding
          a gate on this page only would make the two headers disagree. */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="min-w-0 truncate font-heading text-xl font-semibold text-ink">
          Follow-ups
        </h1>
        {/* Icon-only below md, matching All Leads. */}
        <div className="shrink-0 md:hidden">
          <HeaderIconButton
            icon={Plus}
            label="Add lead"
            variant="primary"
            onClick={() => setAddOpen(true)}
          />
        </div>
        <div className="hidden shrink-0 md:block">
          <AddLeadModal />
        </div>
      </div>

      {/* Driven by the mobile icon button; renders no trigger of its own. */}
      <AddLeadModal open={addOpen} onOpenChange={setAddOpen} />

      {/* Same tab treatment as the stage tabs on All Leads. */}
      <div className="pipeline-scroll flex items-center gap-2 overflow-x-auto pb-1">
        {FOLLOW_UP_WINDOWS.map((w) => {
          const active = window === w;
          return (
            <button
              key={w}
              type="button"
              // Just swap the key. The hook renders that window's cached rows
              // instantly if it has them, and revalidates underneath — the
              // tab bar and table never come off screen.
              onClick={() => setWindow(w)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-brand px-3.5 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? w === "overdue"
                    ? "border border-transparent bg-danger text-white"
                    : w === "hot"
                      ? "border border-transparent bg-warning text-white"
                      : "border border-transparent gradient-primary text-white"
                  : "border border-ink/10 bg-white text-ink-secondary hover:bg-sidebar/40"
              }`}
            >
              {w === "hot" && <Flame size={14} fill={active ? "currentColor" : "none"} />}
              {FOLLOW_UP_WINDOW_LABELS[w]}
              {counts ? ` (${counts[w]})` : ""}
            </button>
          );
        })}
      </div>

      {(window === "stuck" || window === "nodate") && (
        <p className="text-sm text-ink-secondary">
          {window === "stuck"
            ? `Open leads not contacted or updated for more than ${stuckDays} ${stuckDays === 1 ? "day" : "days"}, ${longestFirst ? "longest" : "shortest"} wait first.`
            : "Open leads with no follow-up date."}
        </p>
      )}

      {showSkeleton ? (
        <TableSkeleton rows={5} columns={7} />
      ) : loadFailed ? (
        <LoadError what="follow-ups" onRetry={refresh} />
      ) : leads.length === 0 ? (
        <EmptyState
          title={`No follow-ups — ${FOLLOW_UP_WINDOW_LABELS[window].toLowerCase()}`}
          description="You're all caught up."
        />
      ) : (
        <LeadsTable
          leads={leads}
          selection={selection}
          daysSort={
            window === "stuck" ? { longestFirst, onToggle: () => setLongestFirst((v) => !v) } : undefined
          }
          showOwner={can("leads.view_all")}
          canReassign={can("team.reassign")}
          members={members}
          onOwnerChanged={(updated) =>
            mutate((p) => ({
              ...p,
              leads: p.leads.map((l) => (l._id === updated._id ? updated : l)),
            }))
          }
          canDelete={can("leads.delete")}
          onView={setViewLeadId}
          onEdit={setEditLead}
          onDelete={handleDelete}
          onStageChange={(updated) => {
            const before = leads.find((l) => l._id === updated._id);
            mutate((prev) => ({
              ...prev,
              leads: prev.leads.map((l) => (l._id === updated._id ? updated : l)),
            }));
            // Lost takes a lead off the date tabs, and any change takes it
            // off Stuck. Only once it is saved: this also runs before that,
            // to show the new stage at once.
            if (updated.updatedAt !== before?.updatedAt) refresh();
          }}
          // A new date may move the lead out of the current window, and
          // always changes the tab counts — so refetch rather than merge.
          onHotChanged={() => {
            // Changing hot re-sorts the list and moves the Hot tab count.
            refresh();
          }}
          onLogCall={(lead) =>
            setCallTarget({
              kind: "leads",
              id: lead._id,
              name: lead.name,
              phone: lead.phone,
              nextFollowUpDate: lead.nextFollowUpDate,
            })
          }
          onFollowUpChanged={() => {
            refresh();
            setToast("Follow-up date updated");
          }}
          onToggleMessageSent={handleToggleMessageSent}
          onStageError={(text) => setToast({ text, tone: "danger" })}
          onStageConverted={() => {
            refresh();
            setToast("Lead converted — customer record created. Moved to Customers.");
          }}
          rowClassName={(lead) =>
            lead.stage !== "Lost" && isOverdue(lead.nextFollowUpDate)
              // Opaque, not bg-danger/5: the pinned Actions cell inherits the
              // row background, and a translucent tint would let the columns
              // scrolling underneath show through it.
              ? "border-l-4 border-l-danger bg-[color-mix(in_srgb,var(--danger)_5%,white)]"
              : "border-l-4 border-l-transparent"
          }
          renderFollowUpCell={(lead) => {
            if (!lead.nextFollowUpDate) return "-";
            const dueDate = new Date(lead.nextFollowUpDate);
            // Only the Hot tab still lists a Lost lead, and nothing is due on it.
            if (lead.stage === "Lost") return <span className="text-ink-secondary">{formatDate(dueDate)}</span>;
            const overdue = isOverdue(lead.nextFollowUpDate);
            // Negative = in the past. The Tomorrow/Next-7 windows show
            // future dates, so the label can't assume "overdue or today".
            const days = daysBetween(dueDate, startOfToday());
            const suffix = overdue
              ? `${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} overdue`
              : days === 0
                ? "due today"
                : days === 1
                  ? "tomorrow"
                  : `in ${days} days`;
            return (
              <span className={overdue ? "font-medium text-danger" : "text-ink-secondary"}>
                {formatDate(dueDate)} ({suffix})
              </span>
            );
          }}
        />
      )}

      <LeadBulkBar
        selectedIds={selectedIds}
        members={members}
        note={`Select all covers the ${leads.length} follow-up${leads.length === 1 ? "" : "s"} in this window.`}
        onClear={clear}
        onError={(text) => setToast({ text, tone: "danger" })}
        onDone={(message, tone) => {
          clear();
          refresh();
          setToast(tone ? { text: message, tone } : message);
        }}
      />

      {/* Opens the lead a follow-up notification points at, without leaving
          this page. The bell's follow-up alerts link here rather than to All
          Leads: chasing a due follow-up is what this screen is for, and
          bouncing to the full list loses the window tabs and the counts that
          make the next call obvious. */}
      <RecordDeepLink param="lead" onOpen={setViewLeadId} />
      {/* /leads/followups?window=stuck, from the dashboard. */}
      <FilterDeepLink
        param="window"
        onApply={(value) => {
          const wanted = FOLLOW_UP_WINDOWS.find((w) => w === value);
          if (wanted) setWindow(wanted);
        }}
      />

      <LeadDetailModal
        leadId={viewLeadId}
        onOpenChange={(next) => {
          if (!next) setViewLeadId(null);
        }}
        onChanged={refresh}
        onDeleted={(id) => {
          mutate((p) => ({ ...p, leads: p.leads.filter((l) => l._id !== id) }));
          setToast("Lead deleted");
        }}
      />

      <AddLeadModal
        lead={editLead ?? undefined}
        open={!!editLead}
        onOpenChange={(next) => {
          if (!next) setEditLead(null);
        }}
        onSaved={(updated, meta) => {
          mutate((prev) => ({
            ...prev,
            leads: prev.leads.map((l) => (l._id === updated._id ? updated : l)),
          }));
          setEditLead(null);
          // The new stage or date may move it out of this tab.
          refresh();
          if (meta?.customerCreated) {
            setToast("Lead converted — customer record created.");
          } else {
            setToast("Lead updated");
          }
        }}
      />

      <CallLogModal
        target={callTarget}
        onOpenChange={(next) => {
          if (!next) setCallTarget(null);
        }}
        onLogged={(_updated, followUpUpdated) => {
          // A new follow-up date may move the lead out of this window.
          refresh();
          setToast(
            followUpUpdated ? "Call logged and follow-up date updated" : "Call logged"
          );
        }}
      />

      <Toast message={toast} />
    </div>
  );
}
