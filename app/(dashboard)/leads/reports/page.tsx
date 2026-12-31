"use client";

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Download } from "lucide-react";
import { Card } from "@/components/Card";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { SalesByPersonReport, TrendCharts } from "@/components/reports/ReportCharts";
import { RefreshBar, TableSkeleton } from "@/components/Skeleton";
import { useCachedResource } from "@/lib/useCachedResource";
import { fetchJson } from "@/lib/fetchJson";
import { rangeParams, type RangeKey } from "@/lib/dateRange";
import { formatCurrency } from "@/lib/format";
import {
  REPORT_GROUP_LABELS,
  REPORT_GROUPS,
  reportColumns,
  type computeForecast,
  type ReportGroup,
  type ReportRow,
  type SalesByPerson,
} from "@/lib/reports";
import { STAGE_HEX, type Stage } from "@/lib/constants";

/** `received` is null for someone who may not view payments: the column goes, not a 0. */
type Row = Omit<ReportRow, "received"> & { received: number | null };
type ReportData = {
  totals: {
    all: number;
    open: number;
    /** Of these leads, won so far. `won` counts by the date won instead. */
    leadsWon: number;
    won: number;
    lost: number;
    fake: number;
    conversionRate: number;
    quotationValue: number;
    finalDealValue: number;
    received: number | null;
    averageDealSize: number | null;
    wonWithoutValue: number;
    wonWithoutDate: number;
  };
  byStage: { stage: Stage; count: number }[];
  groups: Record<ReportGroup, Row[]>;
  salesByPerson: SalesByPerson;
  /** What the "Fake Lead" reason is called today. */
  fakeName?: string;
  forecast: ReturnType<typeof computeForecast>;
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
      <p className="mt-1 break-words font-mono text-lg font-semibold text-ink sm:text-xl">{value}</p>
    </Card>
  );
}

const percentText = (value: number | null) => (value === null ? "-" : `${value.toFixed(1)}%`);
const th = "px-3 py-2 font-medium text-ink-secondary";
const num = "px-3 py-2 text-right font-mono";
const panel = "rounded-brand border border-ink/5 bg-white shadow-sm";

/**
 * Sales reports. Every figure is worked out on the server (lib/reports) and
 * covers only what the viewer may see. With no dates chosen, the counts are
 * the Dashboard's.
 */
export default function ReportsPage() {
  const [range, setRange] = useState<RangeKey>("all");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [group, setGroup] = useState<ReportGroup>("month");

  const query = useMemo(() => {
    const { from, to } = rangeParams(range, customFrom, customTo);
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return params.toString();
  }, [range, customFrom, customTo]);

  const { data, isRefreshing, showSkeleton, refresh } = useCachedResource<ReportData | null>(
    `reports:leads:${query}`,
    (signal) => fetchJson(`/api/reports/leads?${query}`, signal),
    null
  );

  return (
    <div className="space-y-5">
      <RefreshBar active={isRefreshing && !showSkeleton} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-xl font-semibold text-ink">Reports</h1>
        <a
          href={`/api/reports/leads?${query}${query ? "&" : ""}format=xlsx`}
          className="inline-flex h-9 items-center gap-1.5 rounded-brand border border-ink/10 bg-white px-3 text-sm font-medium text-ink shadow-sm hover:bg-sidebar"
        >
          <Download size={14} />
          Export to Excel
        </a>
      </div>

      <div className="flex flex-wrap items-center gap-2">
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
        <TableSkeleton rows={6} columns={4} />
      ) : !data ? (
        <LoadError what="reports" onRetry={refresh} />
      ) : (
        <ReportBody data={data} group={group} onGroup={setGroup} filtered={!!query} />
      )}
    </div>
  );
}

function ReportBody({
  data,
  group,
  onGroup,
  filtered,
}: {
  data: ReportData;
  group: ReportGroup;
  onGroup: (group: ReportGroup) => void;
  filtered: boolean;
}) {
  const { totals, forecast } = data;
  const names = reportColumns(filtered ? "in this period" : null);
  const nothing = totals.all === 0 && totals.won === 0 && !totals.received;

  return (
    <>
      {nothing ? (
        <EmptyState
          title={filtered ? "Nothing in this period" : "No data yet"}
          description={filtered ? "Try a wider date range." : "Add leads to see reports here."}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <StatCard label={names.leads} value={String(totals.all)} pastel="sky" />
            <StatCard label="Open" value={String(totals.open)} pastel="butter" />
            <StatCard label={names.won} value={String(totals.won)} pastel="mint" />
            <StatCard label={names.lost} value={String(totals.lost)} pastel="blush" />
            <StatCard label={names.conversion} value={percentText(totals.all ? totals.conversionRate : null)} pastel="peach" />
            <StatCard label={names.quotationValue} value={formatCurrency(totals.quotationValue)} pastel="sky" />
            <StatCard label={names.finalDealValue} value={formatCurrency(totals.finalDealValue)} pastel="mint" />
            {totals.received !== null && (
              <StatCard label={filtered ? names.received : "Amount received"} value={formatCurrency(totals.received)} pastel="butter" />
            )}
            <StatCard
              label="Average deal size"
              value={totals.averageDealSize === null ? "-" : formatCurrency(totals.averageDealSize)}
              pastel="peach"
            />
          </div>

          <p className="text-xs text-ink-secondary">
            A lead counts on the day it enquired, and a win on the day it was won, which can be in a later month.
            Conversion looks only at the leads that enquired in the period: how many of them have been won so far,
            whenever that was. Money counts on the day it was paid. Converted customers count as won; spam is left
            out.
            {totals.wonWithoutValue > 0 &&
              ` ${totals.wonWithoutValue} won lead${totals.wonWithoutValue === 1 ? " has" : "s have"} no deal value and ${totals.wonWithoutValue === 1 ? "is" : "are"} not in the average.`}
            {totals.wonWithoutDate > 0 &&
              ` ${totals.wonWithoutDate} won lead${totals.wonWithoutDate === 1 ? " has" : "s have"} no date won, so ${totals.wonWithoutDate === 1 ? "it shows" : "they show"} only under All Time.`}
          </p>

          <div className={`${panel} p-4`}>
            <div className="pipeline-scroll flex gap-2 overflow-x-auto pb-3" role="group" aria-label="Group by">
              {REPORT_GROUPS.map((g) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={g === group}
                  onClick={() => onGroup(g)}
                  className={`shrink-0 whitespace-nowrap rounded-brand px-3.5 py-1.5 text-sm font-medium ${
                    g === group
                      ? "gradient-primary border border-transparent"
                      : "border border-ink/10 bg-white text-ink-secondary hover:bg-sidebar/40"
                  }`}
                >
                  By {REPORT_GROUP_LABELS[g].toLowerCase()}
                </button>
              ))}
            </div>
            <GroupTable group={group} rows={data.groups[group]} totals={totals} filtered={filtered} fakeName={data.fakeName} />
          </div>

          <SalesByPersonReport sales={data.salesByPerson} />
          <TrendCharts months={data.groups.month} lostReasons={data.groups.lostReason} />
        </>
      )}

      <Forecast forecast={forecast} />

      {totals.all > 0 && (
        <div className={`${panel} p-4`}>
          <h2 className="mb-4 font-heading text-sm font-semibold text-ink">Leads by Stage</h2>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={data.byStage}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E7E6E3" />
              <XAxis dataKey="stage" tick={{ fontSize: 11 }} interval={0} angle={-30} textAnchor="end" height={80} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12 }} width={32} />
              <Tooltip />
              <Bar dataKey="count" name="Leads" radius={[4, 4, 0, 0]}>
                {data.byStage.map((entry) => (
                  <Cell key={entry.stage} fill={STAGE_HEX[entry.stage]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </>
  );
}

function GroupTable({
  group,
  rows,
  totals,
  filtered,
  fakeName,
}: {
  group: ReportGroup;
  rows: Row[];
  totals: ReportData["totals"];
  filtered: boolean;
  fakeName?: string;
}) {
  if (rows.length === 0) {
    return (
      <p className="py-4 text-sm text-ink-secondary">
        {group === "lostReason" ? "No lost leads in this period." : "Nothing to show."}
      </p>
    );
  }
  // Won, deal value and money received say nothing about a lost lead.
  if (group === "lostReason") {
    return (
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-ink/5 whitespace-nowrap text-sm">
          <thead>
            <tr>
              <th className={`${th} text-left`}>Lost reason</th>
              <th className={`${th} text-right`}>Lost</th>
              <th className={`${th} text-right`}>Share of lost</th>
              <th className={`${th} text-right`}>Quotation value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/5">
            {rows.map((r) => (
              <tr key={r.key}>
                <td className="px-3 py-2 text-ink">{r.label}</td>
                <td className={num}>{r.lost}</td>
                <td className={num}>{percentText(Math.round((r.lost / totals.lost) * 1000) / 10)}</td>
                <td className={num}>{formatCurrency(r.quotationValue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  const money = totals.received !== null;
  // Enquired and won can only fall apart when the rows or the dates split time.
  const when = group === "month" ? "this month" : filtered ? "in this period" : null;
  const names = reportColumns(when, fakeName);
  const byMonth = group === "month";
  // Long names wrap rather than push the table wider.
  const head = `${th} min-w-24 whitespace-normal text-right align-bottom`;
  // The line where "these leads" ends and "sales closed then" begins.
  const split = when ? " border-l border-ink/10" : "";
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full divide-y divide-ink/5 whitespace-nowrap text-sm">
        <thead>
          <tr>
            <th className={`${th} text-left align-bottom`}>{REPORT_GROUP_LABELS[group]}</th>
            <th className={head}>{names.leads}</th>
            <th className={head}>{names.leadsWon}</th>
            <th className={head}>{names.lost}</th>
            {byMonth && <th className={head}>{names.fake}</th>}
            <th className={head}>{names.conversion}</th>
            <th className={head}>{names.quotationValue}</th>
            {when && <th className={head + split}>{names.won}</th>}
            <th className={head}>{names.finalDealValue}</th>
            {money && <th className={head}>{names.received}</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink/5">
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="px-3 py-2 text-ink">{r.label}</td>
              <td className={num}>{r.leads}</td>
              <td className={num}>{when ? r.leadsWon : r.won}</td>
              <td className={num}>{r.lost}</td>
              {byMonth && <td className={num}>{r.fake}</td>}
              <td className={num}>{percentText(r.conversion)}</td>
              <td className={num}>{formatCurrency(r.quotationValue)}</td>
              {when && <td className={num + split}>{r.won}</td>}
              <td className={num}>{formatCurrency(r.finalDealValue)}</td>
              {money && <td className={num}>{formatCurrency(r.received ?? 0)}</td>}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-ink/10 font-semibold text-ink">
            <td className="px-3 py-2">Total</td>
            <td className={num}>{totals.all}</td>
            <td className={num}>{when ? totals.leadsWon : totals.won}</td>
            <td className={num}>{totals.lost}</td>
            {byMonth && <td className={num}>{totals.fake}</td>}
            <td className={num}>{percentText(totals.all ? totals.conversionRate : null)}</td>
            <td className={num}>{formatCurrency(totals.quotationValue)}</td>
            {when && <td className={num + split}>{totals.won}</td>}
            <td className={num}>{formatCurrency(totals.finalDealValue)}</td>
            {money && <td className={num}>{formatCurrency(totals.received ?? 0)}</td>}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Forecast({ forecast }: { forecast: ReportData["forecast"] }) {
  return (
    <section aria-label="Weighted forecast" className={`${panel} p-4`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-heading text-sm font-semibold text-ink">Weighted forecast</h2>
        <p className="font-mono text-lg font-semibold text-ink">{formatCurrency(forecast.total)}</p>
      </div>
      <p className="mt-1 text-xs text-ink-secondary">
        All open leads today, whatever dates are chosen above: quotation value × the chance of winning at that stage.
        {forecast.withoutValue > 0 &&
          ` ${forecast.withoutValue} open lead${forecast.withoutValue === 1 ? " has" : "s have"} no quotation value and add${forecast.withoutValue === 1 ? "s" : ""} nothing.`}
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="min-w-full divide-y divide-ink/5 whitespace-nowrap text-sm">
          <thead>
            <tr>
              <th className={`${th} text-left`}>Stage</th>
              <th className={`${th} text-right`}>Open leads</th>
              <th className={`${th} text-right`}>Quotation value</th>
              <th className={`${th} text-right`}>Chance</th>
              <th className={`${th} text-right`}>Forecast</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/5">
            {forecast.rows.map((r) => (
              <tr key={r.stage}>
                <td className="px-3 py-2 text-ink">{r.stage}</td>
                <td className={num}>{r.leads}</td>
                <td className={num}>{formatCurrency(r.value)}</td>
                <td className={num}>{r.percent}%</td>
                <td className={num}>{formatCurrency(r.weighted)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
