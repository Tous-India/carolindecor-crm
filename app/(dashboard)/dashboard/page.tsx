"use client";

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card } from "@/components/Card";
import { StageBadge } from "@/components/leads/StageBadge";
import { LeadDetailModal } from "@/components/leads/LeadDetailModal";
import { CustomerDetailModal } from "@/components/customers/CustomerDetailModal";
import Link from "next/link";
import { AlertCircle } from "lucide-react";
import { STAGE_HEX, UNASSIGNED_OWNER, type Stage } from "@/lib/constants";
import { formatCurrency } from "@/lib/format";
import { daysBetween, isOverdue, startOfToday } from "@/lib/followupDates";
import { useCachedResource } from "@/lib/useCachedResource";
import { fetchJson } from "@/lib/fetchJson";
import { LoadError } from "@/components/LoadError";
import { DashboardSkeleton, RefreshBar } from "@/components/Skeleton";
import { formatDate, humaniseDatesInText } from "@/lib/formatDate";

type DashboardData = {
  metrics: {
    /** Every non-spam lead in scope, converted included — see lib/leadMetrics. */
    allLeads: number;
    /** Not Won, not Lost, not converted, not spam. */
    openLeads: number;
    wonLeads: number;
    conversionRate: number;
    hotLeads: number;
    leadsThisMonth: number;
    totalCustomers: number;
    totalProjectValue: number;
    followUpsDueToday: number;
    openServiceRequests: number;
    /**
     * null for anyone without leads.view_all — the API withholds them rather
     * than sending 0, so the card can be hidden instead of reading as
     * "nothing to do" to someone who simply can't see them.
     */
    unassignedLeads: number | null;
    unassignedCustomers: number | null;
  };
  attention: {
    stuckLeads: number;
    leadsWithoutFollowUp: number;
    overdueFollowUps: number;
    leadsSharingMobile: number;
    /** null for anyone who may not view payments. */
    overduePayments: { count: number; amount: number } | null;
  };
  leadsByStage: { stage: Stage; count: number }[];
  leadsBySource: { source: string; count: number }[];
  projectsByMonth: { month: string; total: number }[];
  followUpsDue: {
    _id: string;
    name: string;
    phone: string;
    stage: Stage;
    nextFollowUpDate: string;
  }[];
  recentActivity: {
    recordKind: "lead" | "customer";
    recordId: string;
    recordName: string;
    text: string;
    type: string;
    date: string;
    by: string | null;
  }[];
};

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-brand border border-ink/5 bg-white p-4 shadow-sm">
      <h2 className="mb-4 font-heading text-sm font-semibold text-ink">{title}</h2>
      {children}
    </div>
  );
}

function PanelEmpty({ message }: { message: string }) {
  return (
    <div className="flex items-center justify-center rounded-brand border border-dashed border-ink/15 px-4 py-10 text-center">
      <p className="text-sm text-ink-secondary">{message}</p>
    </div>
  );
}

function MetricCard({
  label,
  value,
  pastel,
  note,
}: {
  label: string;
  value: string;
  pastel: "mint" | "peach" | "sky" | "blush" | "butter";
  /** One short line under the figure, for a card that needs qualifying. */
  note?: string;
}) {
  return (
    <Card pastel={pastel}>
      <p className="text-xs font-medium uppercase tracking-wide text-ink-secondary">{label}</p>
      <p className="mt-1 font-mono text-2xl font-semibold text-ink">{value}</p>
      {note && <p className="mt-0.5 text-xs text-ink-secondary">{note}</p>}
    </Card>
  );
}

/** What is waiting on someone. Each number opens the list behind it. */
function AttentionLinks({ attention }: { attention: DashboardData["attention"] }) {
  const { overduePayments } = attention;
  const items = [
    { label: "Stuck leads", count: attention.stuckLeads, href: "/leads/followups?window=stuck" },
    { label: "Overdue follow-ups", count: attention.overdueFollowUps, href: "/leads/followups?window=overdue" },
    { label: "Leads with no follow-up date", count: attention.leadsWithoutFollowUp, href: "/leads/followups?window=nodate" },
    ...(overduePayments
      ? [
          {
            label: "Overdue payments",
            count: overduePayments.count,
            note: overduePayments.count ? formatCurrency(overduePayments.amount) : undefined,
            href: "/customers/payments?show=Overdue",
          },
        ]
      : []),
    { label: "Leads sharing a mobile", count: attention.leadsSharingMobile, href: "/leads?sharedMobile=1" },
  ];
  return (
    <section
      aria-label="Needs attention"
      // Five boxes with payments, four without. On a phone an odd last box
      // takes the full row.
      className={`grid grid-cols-2 gap-3 ${
        items.length === 5 ? "lg:grid-cols-5 [&>:last-child]:col-span-2 lg:[&>:last-child]:col-span-1" : "lg:grid-cols-4"
      }`}
    >
      {items.map((item: { label: string; count: number; href: string; note?: string }) => (
        <Link
          key={item.label}
          href={item.href}
          className={`rounded-brand border bg-white px-4 py-3 shadow-sm transition-colors hover:bg-sidebar/40 ${
            item.count ? "border-danger/30" : "border-ink/5"
          }`}
        >
          <span className="block text-xs font-medium text-ink-secondary">{item.label}</span>
          <span className={`font-mono text-xl font-semibold ${item.count ? "text-danger" : "text-ink"}`}>
            {item.count}
          </span>
          {item.note && <span className="ml-2 font-mono text-xs text-ink-secondary">{item.note}</span>}
        </Link>
      ))}
    </section>
  );
}

export default function DashboardPage() {
  const {
    data,
    isRefreshing,
    showSkeleton,
    refresh,
  } = useCachedResource<DashboardData | null>(
    "dashboard",
    (signal) => fetchJson("/api/dashboard", signal),
    null
  );
  const [viewLeadId, setViewLeadId] = useState<string | null>(null);
  const [viewCustomerId, setViewCustomerId] = useState<string | null>(null);

  const hasStageData = useMemo(
    () => (data?.leadsByStage ?? []).some((s) => s.count > 0),
    [data]
  );
  const hasProjectData = useMemo(
    () => (data?.projectsByMonth ?? []).some((m) => m.total > 0),
    [data]
  );

  // Skeleton only on a cold load; a revisit
  // renders the cached dashboard immediately and updates in place.
  if (showSkeleton) return <DashboardSkeleton />;
  if (!data) return <LoadError what="the dashboard" onRetry={refresh} />;

  const { metrics } = data;

  /**
   * The unassigned banner's copy and destination, or null when there is
   * nothing to report.
   *
   * Built from only the non-zero halves. Naively printing both gave
   * "0 leads and 1 customer have no owner" — it announced a zero, and the
   * verb agreed with the wrong noun.
   */
  const unassigned = (() => {
    const leads = metrics.unassignedLeads ?? 0;
    const customers = metrics.unassignedCustomers ?? 0;
    if (leads + customers === 0) return null;

    const parts: string[] = [];
    if (leads) parts.push(`${leads} lead${leads === 1 ? "" : "s"}`);
    if (customers) parts.push(`${customers} customer${customers === 1 ? "" : "s"}`);

    return {
      label: parts.join(" and "),
      // "has" only when the whole subject is a single record.
      verb: leads + customers === 1 ? "has" : "have",
      // Send them where the records actually are.
      href: leads
        ? `/leads?owner=${UNASSIGNED_OWNER}`
        : `/customers?owner=${UNASSIGNED_OWNER}`,
    };
  })();

  return (
    <div className="space-y-6">
      <RefreshBar active={isRefreshing} />
      <h1 className="font-heading text-xl font-semibold text-ink">Dashboard</h1>

      {/* Metrics — two per row on phones, four from lg: eight cards, two
          full rows. One per row wasted most of the width and pushed the rest
          of the dashboard below the fold. gap-3 rather than gap-4 buys the
          width the fourth column needs at 1280px. */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {/* Open vs All: the working pipeline, and everything ever acquired.
            All Leads is higher than the All Leads page, which hides Won and
            converted leads — the card counts them, because they were won. */}
        <MetricCard label="Open Leads" value={String(metrics.openLeads)} pastel="sky" />
        <MetricCard
          label="All Leads"
          value={String(metrics.allLeads)}
          pastel="mint"
          note="Includes won and converted"
        />
        <MetricCard label="Hot Leads" value={String(metrics.hotLeads)} pastel="peach" />
        <MetricCard
          label="Leads This Month"
          value={String(metrics.leadsThisMonth)}
          pastel="butter"
        />
        <MetricCard
          label="Total Customers"
          value={String(metrics.totalCustomers)}
          pastel="mint"
        />
        <MetricCard
          label="Total Project Value"
          value={formatCurrency(metrics.totalProjectValue)}
          pastel="blush"
        />
        <MetricCard
          label="Follow-ups Due Today"
          value={String(metrics.followUpsDueToday)}
          pastel="peach"
        />
        <MetricCard
          label="Open Service Requests"
          value={String(metrics.openServiceRequests)}
          pastel="sky"
        />
      </div>

      <AttentionLinks attention={data.attention} />

      {/* Unassigned records.
          Its own row rather than an eighth metric card, and only when there
          is something to report: these are records no Sales Executive can
          see — their scope filter matches on ownership and an unassigned
          record matches nobody — so if an admin doesn't notice them here,
          nobody will. A quiet pastel card in the grid would have been the
          wrong weight for the one metric that means "act on this".

          Hidden entirely at zero, and for anyone the API withheld the counts
          from (null, not 0). */}
      {unassigned && (
        <Link
          // Points at whichever list actually has something in it. A fixed
          // /leads link sent you to an empty page whenever only customers
          // were unassigned, which is the more common case — a departing
          // member's customers outlast their open leads.
          href={unassigned.href}
          className="flex items-center justify-between gap-3 rounded-brand border border-danger/30 bg-danger/[0.06] px-4 py-3 transition-colors hover:bg-danger/10"
        >
          <span className="flex items-center gap-2.5">
            <AlertCircle size={18} className="shrink-0 text-danger" />
            <span className="text-sm text-ink">
              <span className="font-medium text-danger">{unassigned.label}</span>{" "}
              {unassigned.verb} no owner
            </span>
          </span>
          <span className="shrink-0 text-sm font-medium text-danger">Reassign &rarr;</span>
        </Link>
      )}

      {/* Leads by Stage */}
      <Panel title="Leads by Stage">
        {!hasStageData ? (
          <PanelEmpty message="No leads yet — add a lead to see the stage breakdown." />
        ) : (
          <>
            {/* Chart on sm+; a plain readable list at 390px where a 7-category
                axis is unusable. */}
            <div className="hidden sm:block">
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={data.leadsByStage}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E7E6E3" />
                  <XAxis
                    dataKey="stage"
                    tick={{ fontSize: 11 }}
                    interval={0}
                    angle={-15}
                    textAnchor="end"
                    height={60}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                  <Tooltip />
                  <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                    {data.leadsByStage.map((entry) => (
                      <Cell key={entry.stage} fill={STAGE_HEX[entry.stage]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <ul className="space-y-1.5 sm:hidden">
              {data.leadsByStage.map((s) => (
                <li key={s.stage} className="flex items-center justify-between gap-2">
                  <StageBadge stage={s.stage} />
                  <span className="font-mono text-sm text-ink">{s.count}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Projects Over Time */}
        <Panel title="Projects — Last 6 Months">
          {!hasProjectData ? (
            <PanelEmpty message="No projects recorded yet." />
          ) : (
            <>
              <div className="hidden sm:block">
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={data.projectsByMonth}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E7E6E3" />
                    <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                    <YAxis
                      tick={{ fontSize: 11 }}
                      width={70}
                      tickFormatter={(v: number) =>
                        v >= 100000 ? `${(v / 100000).toFixed(1)}L` : String(v)
                      }
                    />
                    <Tooltip
                      formatter={(value) =>
                        typeof value === "number" ? formatCurrency(value) : String(value ?? "")
                      }
                    />
                    <Line
                      type="monotone"
                      dataKey="total"
                      stroke="#7A6314"
                      strokeWidth={2}
                      dot={{ r: 3, fill: "#7A6314" }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <ul className="space-y-1.5 sm:hidden">
                {data.projectsByMonth.map((m) => (
                  <li key={m.month} className="flex items-center justify-between gap-2">
                    <span className="text-sm text-ink-secondary">{m.month}</span>
                    <span className="font-mono text-sm text-ink">{formatCurrency(m.total)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>

        {/* Leads by Source */}
        <Panel title="Leads by Source">
          {data.leadsBySource.length === 0 ? (
            <PanelEmpty message="No leads yet — sources will appear here." />
          ) : (
            <>
              <div className="hidden sm:block">
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={data.leadsBySource} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E7E6E3" />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
                    <YAxis
                      type="category"
                      dataKey="source"
                      tick={{ fontSize: 11 }}
                      width={110}
                    />
                    <Tooltip />
                    <Bar dataKey="count" fill="#EBD285" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <ul className="space-y-1.5 sm:hidden">
                {data.leadsBySource.map((s) => (
                  <li key={s.source} className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm text-ink-secondary">{s.source}</span>
                    <span className="font-mono text-sm text-ink">{s.count}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>
      </div>

      {/* items-start so a short panel doesn't stretch to match a tall one */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {/* Follow-ups Due */}
        <Panel title="Follow-ups Due">
          {data.followUpsDue.length === 0 ? (
            <PanelEmpty message="No follow-ups due — you're all caught up." />
          ) : (
            <ul className="divide-y divide-ink/5">
              {data.followUpsDue.map((lead) => {
                const overdue = isOverdue(lead.nextFollowUpDate);
                const days = daysBetween(startOfToday(), new Date(lead.nextFollowUpDate));
                return (
                  <li key={lead._id}>
                    <button
                      type="button"
                      onClick={() => setViewLeadId(lead._id)}
                      className="flex w-full flex-col gap-1 rounded-brand px-1 py-2.5 text-left hover:bg-sidebar/40 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate text-sm font-medium text-ink">{lead.name}</span>
                        <StageBadge stage={lead.stage} />
                      </div>
                      <span
                        className={`shrink-0 font-mono text-xs ${
                          overdue ? "font-medium text-danger" : "text-ink-secondary"
                        }`}
                      >
                        {formatDate(lead.nextFollowUpDate)}{" "}
                        {overdue
                          ? `(${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} overdue)`
                          : "(due today)"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        {/* Recent Activity */}
        <Panel title="Recent Activity">
          {data.recentActivity.length === 0 ? (
            <PanelEmpty message="No activity yet — it'll show up here as you work." />
          ) : (
            <ul className="divide-y divide-ink/5">
              {data.recentActivity.map((entry, i) => (
                <li key={`${entry.recordId}-${entry.date}-${i}`}>
                  <button
                    type="button"
                    onClick={() =>
                      entry.recordKind === "lead"
                        ? setViewLeadId(entry.recordId)
                        : setViewCustomerId(entry.recordId)
                    }
                    className="w-full rounded-brand px-1 py-2.5 text-left hover:bg-sidebar/40"
                  >
                    <p className="text-sm text-ink">{humaniseDatesInText(entry.text)}</p>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      <span className="capitalize">{entry.recordKind}</span>:{" "}
                      <span className="text-primary">{entry.recordName}</span>
                      {entry.by ? ` · ${entry.by}` : ""} ·{" "}
                      <span className="font-mono">
                        {formatDate(entry.date)}
                      </span>
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <LeadDetailModal
        leadId={viewLeadId}
        onOpenChange={(next) => {
          if (!next) setViewLeadId(null);
        }}
        onChanged={refresh}
        onViewCustomer={setViewCustomerId}
      />
      <CustomerDetailModal
        customerId={viewCustomerId}
        onOpenChange={(next) => {
          if (!next) setViewCustomerId(null);
        }}
      />
    </div>
  );
}
