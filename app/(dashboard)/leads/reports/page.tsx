"use client";

import { useCachedResource } from "@/lib/useCachedResource";
import { RefreshBar, TableSkeleton } from "@/components/Skeleton";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";
import { STAGE_HEX, type Stage } from "@/lib/constants";
import { EmptyState } from "@/components/EmptyState";
import { Card } from "@/components/Card";

type ReportData = {
  totals: { all: number; open: number; won: number; lost: number; conversionRate: number };
  byStage: { stage: Stage; count: number }[];
  bySource: { source: string; count: number }[];
  byOwner: { owner: string; count: number; won: number }[];
};

function StatCard({
  label,
  value,
  pastel,
}: {
  label: string;
  value: string;
  pastel: "mint" | "sky" | "butter" | "peach" | "blush";
}) {
  return (
    <Card pastel={pastel}>
      <p className="text-xs font-medium uppercase tracking-wide text-ink-secondary">{label}</p>
      <p className="mt-1 font-mono text-2xl font-semibold text-ink">{value}</p>
    </Card>
  );
}

/**
 * Lead reports.
 *
 * The figures are counted on the server by the same function as the
 * Dashboard (lib/leadMetrics), so the two always agree. This page used to
 * reuse the All Leads list, which hides Won and converted leads by design —
 * so it showed fewer leads than the Dashboard and could never show a win.
 */
export default function ReportsPage() {
  const { data, isRefreshing, showSkeleton, hasLoaded } = useCachedResource<ReportData | null>(
    "reports:leads",
    (signal) =>
      fetch("/api/reports/leads", { signal })
        .then((res) => res.json())
        .then((d) => (d.error ? null : d)),
    null
  );

  if (showSkeleton) return <TableSkeleton rows={6} columns={4} />;
  if (!data) {
    return hasLoaded ? (
      <p className="text-sm text-ink-secondary">Could not load reports.</p>
    ) : (
      <TableSkeleton rows={6} columns={4} />
    );
  }
  const { totals, byStage, bySource, byOwner } = data;
  if (totals.all === 0) {
    return <EmptyState title="No data yet" description="Add leads to see reports here." />;
  }

  return (
    <div className="space-y-6">
      <RefreshBar active={isRefreshing && !showSkeleton} />
      <h1 className="font-heading text-xl font-semibold text-ink">Reports</h1>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <StatCard label="All Leads" value={String(totals.all)} pastel="sky" />
        <StatCard label="Open" value={String(totals.open)} pastel="butter" />
        <StatCard label="Won" value={String(totals.won)} pastel="mint" />
        <StatCard label="Lost" value={String(totals.lost)} pastel="blush" />
        <StatCard label="Conversion" value={`${totals.conversionRate.toFixed(1)}%`} pastel="peach" />
      </div>
      <p className="text-xs text-ink-secondary">
        Won includes every lead converted to a customer. Conversion is Won divided by all leads.
        Spam is not counted.
      </p>

      <div className="rounded-brand border border-ink/5 bg-white p-4 shadow-sm">
        <h2 className="mb-4 font-heading text-sm font-semibold text-ink">Leads by Stage</h2>
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={byStage}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E7E6E3" />
            <XAxis dataKey="stage" tick={{ fontSize: 11 }} interval={0} angle={-15} textAnchor="end" height={60} />
            <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
            <Tooltip />
            <Bar dataKey="count" radius={[4, 4, 0, 0]}>
              {byStage.map((entry) => (
                <Cell key={entry.stage} fill={STAGE_HEX[entry.stage]} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-brand border border-ink/5 bg-white p-4 shadow-sm">
          <h2 className="mb-4 font-heading text-sm font-semibold text-ink">Leads by Source</h2>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={bySource}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E7E6E3" />
              <XAxis dataKey="source" tick={{ fontSize: 11 }} interval={0} angle={-15} textAnchor="end" height={60} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
              <Tooltip />
              <Bar dataKey="count" fill="#EBD285" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="rounded-brand border border-ink/5 bg-white p-4 shadow-sm">
          <h2 className="mb-4 font-heading text-sm font-semibold text-ink">Leads by Owner</h2>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={byOwner} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E7E6E3" />
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
              <YAxis type="category" dataKey="owner" tick={{ fontSize: 12 }} width={100} />
              <Tooltip />
              <Bar dataKey="count" name="Leads" fill="#EBD285" radius={[0, 4, 4, 0]} />
              <Bar dataKey="won" name="Won" fill="#2F6B4F" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
