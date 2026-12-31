"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { RefreshBar, Skeleton, TableSkeleton } from "@/components/Skeleton";
import { SelectField, toOptions } from "@/components/SelectField";
import { useBoundedTableHeight } from "@/lib/useBoundedTableHeight";
import { useCachedResource } from "@/lib/useCachedResource";
import { fetchJson } from "@/lib/fetchJson";
import { financialYear } from "@/lib/financialYear";
import { formatCurrency } from "@/lib/format";
import { formatDate } from "@/lib/formatDate";
import { onProjectChanged } from "@/lib/projectEvents";
import type { CustomerRef, OwnerRef, ProjectClient } from "@/lib/types";

const EMPTY: ProjectClient[] = [];
/** Completed before the handover date was kept. Shown, never guessed. */
const NO_DATE = "No handover date";
const yearOf = (p: ProjectClient) => (p.completedDate ? financialYear(p.completedDate) : NO_DATE);

/** The client portfolio: what has been handed over, by Indian financial year. */
export default function CompletedProjectsPage() {
  const boundedRef = useBoundedTableHeight();
  const [year, setYear] = useState("");
  const { data, isRefreshing, showSkeleton, loadFailed, hasLoaded, refresh } = useCachedResource<ProjectClient[]>(
    "projects:completed",
    (signal) => fetchJson("/api/projects?status=Completed", signal).then((d) => d.projects),
    EMPTY
  );
  useEffect(() => onProjectChanged(refresh), [refresh]);

  // Newest handover first; the ones without a date at the end.
  const sorted = useMemo(
    () => [...data].sort((a, b) => (b.completedDate ?? "").localeCompare(a.completedDate ?? "")),
    [data]
  );
  const years = useMemo(() => [...new Set(sorted.map(yearOf))], [sorted]);
  const rows = sorted.filter((p) => !year || yearOf(p) === year);
  const total = rows.reduce((sum, p) => sum + Math.round(p.amount * 100), 0) / 100;
  const th = "px-4 py-2.5 font-medium text-ink-secondary";

  return (
    <div className="space-y-4">
      <RefreshBar active={isRefreshing && !showSkeleton} />
      <h1 className="font-heading text-xl font-semibold text-ink">Completed projects</h1>

      <div className="flex flex-wrap items-end justify-between gap-3 rounded-brand border border-ink/5 bg-white p-4 shadow-sm">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
            Contract value{year ? ` · ${year === NO_DATE ? year : `FY ${year}`}` : ""}
          </p>
          {hasLoaded ? (
            <p className="mt-1 text-sm text-ink-secondary">
              <span className="mr-2 font-mono text-2xl font-semibold text-ink">{formatCurrency(total)}</span>
              {rows.length} project{rows.length === 1 ? "" : "s"}
            </p>
          ) : showSkeleton ? (
            <Skeleton className="mt-2 h-7 w-40" />
          ) : (
            <p className="mt-1 text-2xl text-ink-secondary">—</p>
          )}
        </div>
        <div className="w-52">
          <SelectField
            ariaLabel="Financial year"
            value={year}
            onValueChange={setYear}
            options={[
              { value: "", label: "All financial years" },
              ...toOptions(years).map((o) => (o.value === NO_DATE ? o : { ...o, label: `FY ${o.value} (Apr–Mar)` })),
            ]}
            triggerClassName="h-9"
          />
        </div>
      </div>

      {showSkeleton ? (
        <TableSkeleton rows={6} columns={6} />
      ) : loadFailed ? (
        <LoadError what="completed projects" onRetry={refresh} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No completed projects"
          description="A project appears here once its status is set to Completed."
        />
      ) : (
        <div
          ref={boundedRef}
          className="table-scroll block overflow-auto rounded-brand border border-ink/5 bg-white shadow-sm"
        >
          <table className="min-w-full divide-y divide-ink/5 whitespace-nowrap text-sm">
            <thead className="sticky top-0 z-10 bg-[color-mix(in_srgb,var(--sidebar)_50%,white)]">
              <tr>
                <th className={`${th} text-left`}>Customer</th>
                <th className={`${th} text-left`}>Mobile</th>
                <th className={`${th} text-left`}>Project</th>
                <th className={`${th} text-left`}>Handover date</th>
                <th className={`${th} text-left`}>Financial year</th>
                <th className={`${th} text-right`}>Contract value</th>
                <th className={`${th} text-left`}>Order date</th>
                <th className={`${th} text-left`}>Owner</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/5">
              {rows.map((p) => (
                <tr key={p._id} className="hover:bg-sidebar/30">
                  <td className="px-4 py-2.5">
                    <Link href={`/customers/projects/${p._id}`} className="font-medium text-primary hover:underline">
                      {(p.customer as CustomerRef)?.name ?? "-"}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-ink-secondary">{(p.customer as CustomerRef)?.phone ?? "-"}</td>
                  <td className="max-w-72 truncate px-4 py-2.5 text-ink-secondary">
                    {p.type}
                    {p.scope ? ` · ${p.scope}` : ""}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-ink">{formatDate(p.completedDate)}</td>
                  <td className="px-4 py-2.5 font-mono text-ink-secondary">{p.completedDate ? yearOf(p) : "-"}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(p.amount)}</td>
                  <td className="px-4 py-2.5 font-mono text-ink-secondary">{formatDate(p.projectDate)}</td>
                  <td className="px-4 py-2.5 text-ink-secondary">
                    {((p.customer as CustomerRef)?.owner as OwnerRef | undefined)?.name ?? "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
