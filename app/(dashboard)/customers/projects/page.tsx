"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { EmptyState } from "@/components/EmptyState";
import { RefreshBar, Skeleton, TableSkeleton } from "@/components/Skeleton";
import { useCachedResource } from "@/lib/useCachedResource";
import { fetchJson } from "@/lib/fetchJson";
import { LoadError } from "@/components/LoadError";
import { useBoundedTableHeight } from "@/lib/useBoundedTableHeight";
import { formatCurrency } from "@/lib/format";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { RANGE_LABELS, rangeParams, type RangeKey } from "@/lib/dateRange";
import type { CustomerRef, ProjectClient, OwnerRef } from "@/lib/types";
import { formatDate } from "@/lib/formatDate";
import { useBulkSelection } from "@/components/useBulkSelection";
import { ProjectBulkBar } from "@/components/customers/ProjectBulkBar";
import { CustomerDetailModal } from "@/components/customers/CustomerDetailModal";
import { AddProjectModal } from "@/components/customers/AddProjectModal";
import { ProjectStatusQuickSelect } from "@/components/customers/ProjectStatusSelect";
import { onProjectChanged } from "@/lib/projectEvents";
import { SelectField, toOptions } from "@/components/SelectField";
import { PROJECT_STATUSES } from "@/lib/constants";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { Plus } from "lucide-react";
import { Toast, type ToastMessage } from "@/components/Toast";

const EMPTY_PROJECTS: ProjectClient[] = [];

export default function ProjectsPage() {
  const boundedRef = useBoundedTableHeight();
  // All Time, not This Month. A project's date is when the order was placed,
  // and a kitchen ordered in June is still very much live work in August — so
  // a month window hid most of the book and opened the page on a near-empty
  // table. The other date-ranged views summarise a period; this one is a
  // working list of what has been sold.
  const [range, setRange] = useState<RangeKey>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [viewCustomerId, setViewCustomerId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState<ToastMessage>(null);
  // Mirrors the permission POST /api/projects enforces, so the button isn't
  // offered to someone the server would refuse.
  const { can } = usePermissions();
  const canAdd = can("projects.manage");

  const activeRange = useMemo(
    () => rangeParams(range, customFrom, customTo),
    [range, customFrom, customTo]
  );

  const rangeQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (activeRange.from) params.set("from", activeRange.from);
    if (activeRange.to) params.set("to", activeRange.to);
    if (statusFilter) params.set("status", statusFilter);
    return params.toString();
  }, [activeRange, statusFilter]);

  // Each range is cached separately, so flipping between them keeps the
  // previous figures on screen instead of blanking the page.
  const {
    data: projects,
    isRefreshing,
    showSkeleton,
    loadFailed,
    hasLoaded,
    refresh,
    mutate,
  } = useCachedResource<ProjectClient[]>(
    `projects:${rangeQuery}`,
    (signal) =>
      fetchJson(`/api/projects?${rangeQuery}`, signal).then((data) => data.projects ?? []),
    EMPTY_PROJECTS
  );

  // A project edited anywhere — this table, a customer's detail modal —
  // re-reads the list. Mostly this matters when a status filter is active:
  // the optimistic update alone would leave a row sitting in a view its new
  // status no longer belongs to.
  useEffect(() => onProjectChanged(refresh), [refresh]);

  // Select-all covers what the active date range shows, not the whole
  // database; the hook prunes anything that leaves the visible set when the
  // filter changes.
  const { selectedIds, selection, clear } = useBulkSelection(
    projects.map((i) => i._id)
  );

  const total = useMemo(
    () => projects.reduce((sum, inv) => sum + inv.amount, 0),
    [projects]
  );

  return (
    <div className="space-y-4">
      <RefreshBar active={isRefreshing && !showSkeleton} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-xl font-semibold text-ink">Projects</h1>
        {canAdd && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="gradient-primary inline-flex items-center gap-1.5 rounded-brand px-3 py-2 text-sm font-medium shadow-sm"
          >
            <Plus size={16} />
            Add project
          </button>
        )}
      </div>

      <div className="rounded-brand border border-ink/5 bg-white p-4 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
          Total project value{range === "custom" ? "" : ` · ${RANGE_LABELS[range]}`}
        </p>
        {hasLoaded ? (
          <>
            <p className="mt-1 font-mono text-2xl font-semibold text-ink">{formatCurrency(total)}</p>
            <p className="mt-0.5 text-xs text-ink-secondary">
              {projects.length} record{projects.length === 1 ? "" : "s"}
            </p>
          </>
        ) : showSkeleton ? (
          <>
            <Skeleton className="mt-2 h-7 w-32" />
            <Skeleton className="mt-1.5 h-3 w-16" />
          </>
        ) : (
          <p className="mt-1 text-2xl font-semibold text-ink-secondary">—</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="w-[11.5rem] min-w-0">
          <SelectField
            ariaLabel="Filter by status"
            value={statusFilter}
            onValueChange={setStatusFilter}
            options={toOptions(PROJECT_STATUSES, "All statuses")}
            triggerClassName="h-9"
          />
        </div>
        <DateRangeFilter
          value={range}
          onChange={setRange}
          customFrom={customFrom}
          customTo={customTo}
          onCustomFromChange={setCustomFrom}
          onCustomToChange={setCustomTo}
        />
      </div>

      {showSkeleton ? (
        <TableSkeleton rows={6} columns={5} />
      ) : loadFailed ? (
        <LoadError what="projects" onRetry={refresh} />
      ) : projects.length === 0 ? (
        <EmptyState
          title={range === "all" ? "No projects" : "No projects in this period"}
          description={
            // Naming the active range matters when one is narrowing the list:
            // "no projects" otherwise reads as "there are none" rather than
            // "none dated within the filter you are looking through". On All
            // Time there is no filter to blame, so say the plain thing
            // instead of the confusing "nothing dated within all time".
            range === "all"
              ? statusFilter
                ? `No projects are marked ${statusFilter}.`
                : "No projects yet. Add one against a customer to get started."
              : range === "custom"
                ? "No projects fall in the selected dates. Try a wider range."
                : `Nothing dated within ${RANGE_LABELS[range].toLowerCase()}. Try a wider date range — or add one.`
          }
        />
      ) : (
        <>
          {/* One table at every width, height-fixed like the leads and
              customers tables so its horizontal scrollbar stays on screen and
              the card doesn't resize as the status filter changes the row
              count. */}
          <div
            ref={boundedRef}
            className="table-scroll block overflow-auto rounded-brand border border-ink/5 bg-white shadow-sm"
          >
            <table className="min-w-full divide-y divide-ink/5 text-sm">
              <thead className="sticky top-0 z-10 bg-[color-mix(in_srgb,var(--sidebar)_50%,white)] shadow-[inset_0_-1px_0_color-mix(in_srgb,var(--ink)_5%,transparent)]">
                <tr>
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
                  <th className="px-4 py-2.5 text-left font-medium text-ink-secondary">Customer</th>
                  <th className="px-4 py-2.5 text-left font-medium text-ink-secondary">Type</th>
                  <th className="px-4 py-2.5 text-left font-medium text-ink-secondary">Status</th>
                  <th className="px-4 py-2.5 text-left font-medium text-ink-secondary">Steel grade</th>
                  <th className="px-4 py-2.5 text-right font-medium text-ink-secondary">Contract value</th>
                  <th className="px-4 py-2.5 text-left font-medium text-ink-secondary">Order date</th>
                  <th className="px-4 py-2.5 text-left font-medium text-ink-secondary">Handover date</th>
                  <th className="px-4 py-2.5 text-left font-medium text-ink-secondary">Owner</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink/5">
                {projects.map((inv) => (
                  <tr key={inv._id} className="hover:bg-sidebar/30">
                    <td className="w-px px-4 py-2.5">
                      <input
                        type="checkbox"
                        aria-label={`Select project for ${(inv.customer as CustomerRef)?.name ?? "customer"}`}
                        checked={selectedIds.includes(inv._id)}
                        onChange={() => selection.onToggle(inv._id)}
                        className="h-4 w-4 cursor-pointer accent-primary"
                      />
                    </td>
                    <td className="px-4 py-2.5 font-medium text-ink">
                      {(inv.customer as CustomerRef)?._id ? (
                        <button
                          type="button"
                          onClick={() => setViewCustomerId((inv.customer as CustomerRef)._id)}
                          className="text-left font-medium text-primary hover:underline"
                        >
                          {(inv.customer as CustomerRef).name}
                        </button>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <Link
                        href={`/customers/projects/${inv._id}`}
                        className="font-medium text-primary hover:underline"
                      >
                        {inv.type}
                      </Link>
                    </td>
                    <td className="px-4 py-2.5">
                      {/* mutate, not refresh: the pill is optimistic and
                          rolls itself back on failure, so refetching the
                          whole list on every status change would throw away
                          that immediacy for no gain. */}
                      <ProjectStatusQuickSelect
                        project={inv}
                        onChanged={(updated) =>
                          mutate((list) =>
                            list.map((p) =>
                              p._id === updated._id ? { ...p, ...updated } : p
                            )
                          )
                        }
                        onError={(message) => setToast({ text: message, tone: "danger" })}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-ink-secondary">{inv.material ?? "-"}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-ink">
                      {formatCurrency(inv.amount)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-ink-secondary">
                      {formatDate(inv.projectDate)}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-ink-secondary">
                      {formatDate(inv.completedDate)}
                    </td>
                    <td className="px-4 py-2.5 text-ink-secondary">
                      {((inv.customer as CustomerRef)?.owner as OwnerRef)?.name ?? "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ProjectBulkBar
            selectedIds={selectedIds}
            note={`Select all covers the ${projects.length} shown by the current date range.`}
            onClear={clear}
            onDone={(message, tone) => {
              clear();
              refresh();
              setToast(tone ? { text: message, tone } : message);
            }}
          />
        </>
      )}

      <AddProjectModal
        open={adding}
        onOpenChange={setAdding}
        onCreated={(message) => {
          refresh();
          // Plain string is the neutral tone — the only other tone is danger.
          setToast(message);
        }}
      />

      {/* Same modal the Customers table opens. */}
      <CustomerDetailModal
        customerId={viewCustomerId}
        onOpenChange={(next) => {
          if (!next) setViewCustomerId(null);
        }}
        onCustomerChanged={refresh}
      />

      <Toast message={toast} />
    </div>
  );
}
