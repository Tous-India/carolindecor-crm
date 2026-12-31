"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { EmptyState } from "@/components/EmptyState";
import { FilterDeepLink } from "@/components/FilterDeepLink";
import { LoadError } from "@/components/LoadError";
import { RefreshBar, Skeleton, TableSkeleton } from "@/components/Skeleton";
import { SelectField, toOptions } from "@/components/SelectField";
import { balanceText, PaymentStatusPill } from "@/components/projects/PaymentsSection";
import { useCachedResource } from "@/lib/useCachedResource";
import { useBoundedTableHeight } from "@/lib/useBoundedTableHeight";
import { fetchJson } from "@/lib/fetchJson";
import { formatCurrency } from "@/lib/format";
import { formatDate } from "@/lib/formatDate";
import { onProjectChanged } from "@/lib/projectEvents";
import type { OwnerRef, PaymentRow } from "@/lib/types";

const FILTERS = ["Not Started", "Partially Paid", "Fully Paid", "Overdue"] as const;
const EMPTY: PaymentRow[] = [];
const sum = (rows: PaymentRow[], pick: (r: PaymentRow) => number) =>
  rows.reduce((total, r) => total + Math.round(pick(r) * 100), 0) / 100;

export default function PaymentsPage() {
  const boundedRef = useBoundedTableHeight();
  const [filter, setFilter] = useState("");
  const { data, isRefreshing, showSkeleton, loadFailed, hasLoaded, refresh } = useCachedResource<PaymentRow[]>(
    "payments:all",
    (signal) => fetchJson("/api/payments", signal).then((d) => d.rows),
    EMPTY
  );
  useEffect(() => onProjectChanged(refresh), [refresh]);

  const rows = data.filter((r) => !filter || (filter === "Overdue" ? r.hasOverdue : r.paymentStatus === filter));
  const th = "px-4 py-2.5 font-medium text-ink-secondary";

  return (
    <div className="space-y-4">
      <RefreshBar active={isRefreshing && !showSkeleton} />
      {/* /customers/payments?show=Overdue, from the dashboard. */}
      <FilterDeepLink
        param="show"
        onApply={(value) => setFilter(FILTERS.find((f) => f === value) ?? "")}
      />
      <h1 className="font-heading text-xl font-semibold text-ink">Payments</h1>

      <dl className="grid grid-cols-2 gap-4 rounded-brand border border-ink/5 bg-white p-4 shadow-sm sm:grid-cols-4">
        {(
          [
            ["Contract value", (r) => r.contractValue],
            ["Received", (r) => r.received],
            // What is still owed. A client who paid extra doesn't reduce
            // what the others owe.
            ["Still to receive", (r) => Math.max(0, r.balance)],
            ["Overdue", (r) => r.overdueAmount],
          ] as [string, (r: PaymentRow) => number][]
        ).map(([label, pick]) => (
          <div key={label}>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">{label}</dt>
            <dd className="mt-1 font-mono text-base font-semibold text-ink">
              {hasLoaded ? formatCurrency(sum(rows, pick)) : showSkeleton ? <Skeleton className="h-6 w-24" /> : "—"}
            </dd>
          </div>
        ))}
      </dl>

      <div className="w-[11.5rem]">
        <SelectField
          ariaLabel="Filter by payment status"
          value={filter}
          onValueChange={setFilter}
          options={toOptions(FILTERS, "All projects")}
          triggerClassName="h-9"
        />
      </div>

      {showSkeleton ? (
        <TableSkeleton rows={6} columns={6} />
      ) : loadFailed ? (
        <LoadError what="payments" onRetry={refresh} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={filter ? `No projects: ${filter.toLowerCase()}` : "No projects"}
          description={
            filter ? "Choose another status to see the rest." : "Add a project first, then record its payments."
          }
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
                <th className={`${th} text-right`}>Contract</th>
                <th className={`${th} text-right`}>Received</th>
                <th className={`${th} text-right`}>Balance</th>
                <th className={`${th} text-left`}>Status</th>
                <th className={`${th} text-left`}>Next due</th>
                <th className={`${th} text-left`}>Owner</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/5">
              {rows.map((r) => (
                <tr key={r._id} className="hover:bg-sidebar/30">
                  <td className="px-4 py-2.5">
                    <Link href={`/customers/projects/${r._id}`} className="font-medium text-primary hover:underline">
                      {r.customer?.name ?? "-"}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-ink-secondary">{r.customer?.phone ?? "-"}</td>
                  <td className="px-4 py-2.5 text-ink-secondary">{r.type}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(r.contractValue)}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{formatCurrency(r.received)}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{balanceText(r.balance)}</td>
                  <td className="px-4 py-2.5">
                    <span className="flex gap-1">
                      <PaymentStatusPill status={r.paymentStatus} />
                      {r.hasOverdue && <PaymentStatusPill status="Overdue" />}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-ink-secondary">
                    {r.nextDue
                      ? `${formatCurrency(r.nextDue.amount)} · ${r.nextDue.stage}${r.nextDue.dueDate ? ` · ${formatDate(r.nextDue.dueDate)}` : ""}`
                      : "-"}
                  </td>
                  <td className="px-4 py-2.5 text-ink-secondary">
                    {(r.customer?.owner as OwnerRef | undefined)?.name ?? "-"}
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
