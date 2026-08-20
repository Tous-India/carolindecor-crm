"use client";

import { useMemo } from "react";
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
import { STAGES, SOURCES, STAGE_HEX } from "@/lib/constants";
import { EmptyState } from "@/components/EmptyState";
import { Card } from "@/components/Card";
import type { LeadClient, OwnerRef } from "@/lib/types";

function StatCard({
  label,
  value,
  pastel,
}: {
  label: string;
  value: string;
  pastel: "mint" | "sky" | "butter";
}) {
  return (
    <Card pastel={pastel}>
      <p className="text-xs font-medium uppercase tracking-wide text-ink-secondary">{label}</p>
      <p className="mt-1 font-mono text-2xl font-semibold text-ink">{value}</p>
    </Card>
  );
}

const EMPTY_LEADS: LeadClient[] = [];

export default function ReportsPage() {
  // Shares the "leads:" cache key with All Leads (same unfiltered request),
  // so arriving here right after that page renders from what it fetched.
  const {
    data: leads,
    isRefreshing,
    showSkeleton,
  } = useCachedResource<LeadClient[]>(
    "leads:",
    (signal) =>
      fetch("/api/leads", { signal })
        .then((res) => res.json())
        .then((data) => data.leads ?? []),
    EMPTY_LEADS
  );

  const byStage = useMemo(
    () => STAGES.map((stage) => ({ stage, count: leads.filter((l) => l.stage === stage).length })),
    [leads]
  );

  const bySource = useMemo(
    () =>
      SOURCES.map((source) => ({
        source,
        count: leads.filter((l) => l.source === source).length,
      })).filter((d) => d.count > 0),
    [leads]
  );

  const byOwner = useMemo(() => {
    const counts = new Map<string, number>();
    leads.forEach((l) => {
      const name = (l.owner as OwnerRef)?.name ?? "Unknown";
      counts.set(name, (counts.get(name) ?? 0) + 1);
    });
    return Array.from(counts.entries()).map(([owner, count]) => ({ owner, count }));
  }, [leads]);

  const conversionRate = useMemo(() => {
    if (leads.length === 0) return "0%";
    const converted = leads.filter((l) => l.stage === "Won").length;
    return `${((converted / leads.length) * 100).toFixed(1)}%`;
  }, [leads]);

  if (showSkeleton) return <TableSkeleton rows={6} columns={4} />;
  if (leads.length === 0) {
    return <EmptyState title="No data yet" description="Add leads to see reports here." />;
  }

  return (
    <div className="space-y-6">
      <RefreshBar active={isRefreshing && !showSkeleton} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Total Leads" value={String(leads.length)} pastel="sky" />
        <StatCard
          label="Won"
          value={String(leads.filter((l) => l.stage === "Won").length)}
          pastel="mint"
        />
        <StatCard label="Conversion Rate" value={conversionRate} pastel="butter" />
      </div>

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
              <Bar dataKey="count" fill="#EBD285" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
