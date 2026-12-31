"use client";

import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { UNASSIGNED_LABEL } from "@/lib/constants";
import { formatCurrency } from "@/lib/format";
import { everyMonth, NOT_KNOWN, type ReportRow, type SalesByPerson } from "@/lib/reports";

/**
 * Colours for things with no colour of their own, always taken in this order.
 * Chosen so that neighbours stay apart for colour-blind readers too. The stage
 * pastels are too pale for this.
 */
const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const GREY = "#8a94a6";
const GRID = "#E7E6E3";
const panel = "min-w-0 rounded-brand border border-ink/5 bg-white p-4 shadow-sm";

type Series = { key: string; name: string; color: string };

/** ₹4.2 L, ₹1.5 Cr: an axis has no room for the full figure. */
const shortRupees = (value: number) => {
  const short = (n: number) => String(Math.round(n * 10) / 10);
  if (value >= 1e7) return `₹${short(value / 1e7)} Cr`;
  if (value >= 1e5) return `₹${short(value / 1e5)} L`;
  if (value >= 1e3) return `₹${short(value / 1e3)}k`;
  return `₹${short(value)}`;
};

/**
 * The legend sits outside the part that scrolls, so it stays in view on a
 * phone while many months are swiped through.
 */
function MonthChart({ title, note, legend, months, children }: {
  title: string;
  note?: string;
  legend?: Series[];
  months: number;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className={panel}>
      <h2 className="font-heading text-sm font-semibold text-ink">{title}</h2>
      {note && <p className="mt-1 text-xs text-ink-secondary">{note}</p>}
      {legend && (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-secondary">
          {legend.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-[2px]" style={{ background: s.color }} />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 overflow-x-auto">
        <div style={{ minWidth: months * 64 + 70 }}>{children}</div>
      </div>
    </section>
  );
}

/** Leads, won and lost by month, conversion by month, and why leads were lost. */
export function TrendCharts({ months, lostReasons }: {
  months: Pick<ReportRow, "key" | "leads" | "leadsWon" | "lost" | "conversion">[];
  lostReasons: Pick<ReportRow, "key" | "label" | "lost">[];
}) {
  const byKey = new Map(months.map((m) => [m.key, m]));
  const data = everyMonth(months.filter((m) => m.leads > 0).map((m) => m.key)).map(({ key, label }) => {
    const row = byKey.get(key);
    return { label, leads: row?.leads ?? 0, leadsWon: row?.leadsWon ?? 0, lost: row?.lost ?? 0, conversion: row?.conversion ?? null };
  });
  const bars: Series[] = [
    { key: "leads", name: "New leads", color: SERIES[0] },
    { key: "leadsWon", name: "Of those, won so far", color: SERIES[2] },
    { key: "lost", name: "Of those, lost", color: SERIES[1] },
  ];

  return (
    <>
      {data.length > 0 && (
        // Full width each, so a whole year fits on a desktop without scrolling.
        <div className="space-y-5">
          <MonthChart
            title="Leads, won and lost by month"
            note="By the month of the enquiry, like the conversion."
            legend={bars}
            months={data.length}
          >
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={data} barGap={2} margin={{ top: 5, right: 16 }}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} width={36} />
                <Tooltip />
                {bars.map((s) => (
                  <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} radius={[4, 4, 0, 0]} maxBarSize={24} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </MonthChart>
          <MonthChart
            title="Conversion % by month"
            note="How many of each month's new leads have been won so far. A month with no new leads has no point."
            months={data.length}
          >
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={data} margin={{ top: 8, right: 24 }}>
                <CartesianGrid vertical={false} stroke={GRID} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} padding={{ left: 24, right: 16 }} />
                <YAxis tick={{ fontSize: 12 }} width={44} domain={[0, "auto"]} tickFormatter={(v: number) => `${v}%`} />
                <Tooltip formatter={(v) => `${Number(v).toFixed(1)}%`} />
                <Line dataKey="conversion" name="Conversion" stroke={SERIES[0]} strokeWidth={2} dot={{ r: 4, fill: SERIES[0] }} />
              </LineChart>
            </ResponsiveContainer>
          </MonthChart>
        </div>
      )}
      {lostReasons.length > 0 && (
        <section aria-label="Lost reasons" className={panel}>
          <h2 className="mb-3 font-heading text-sm font-semibold text-ink">Lost reasons</h2>
          <ResponsiveContainer width="100%" height={lostReasons.length * 34 + 16}>
            <BarChart data={lostReasons} layout="vertical" margin={{ top: 0, right: 36, bottom: 0, left: 0 }}>
              <XAxis type="number" hide allowDecimals={false} />
              <YAxis type="category" dataKey="label" tick={{ fontSize: 12 }} width={130} interval={0} axisLine={false} tickLine={false} />
              <Tooltip />
              <Bar dataKey="lost" name="Lost leads" fill={SERIES[0]} radius={[0, 4, 4, 0]} maxBarSize={18}>
                <LabelList dataKey="lost" position="right" fontSize={12} fill="#46536b" />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </section>
      )}
    </>
  );
}

/** The month × salesperson table, with the same figures as stacked bars. */
export function SalesByPersonReport({ sales }: { sales: SalesByPerson }) {
  const th = "px-3 py-2 font-medium text-ink-secondary";
  const num = "px-3 py-2 text-right font-mono";
  // The month stays in view while the salespeople are swiped through.
  const month = "sticky left-0 z-[1] bg-white px-3 py-2 text-left";
  const title = "Month by salesperson";
  const undated = sales.rows.some((r) => r.key === NOT_KNOWN);

  if (sales.rows.length === 0) {
    return (
      <section aria-label={title} className={panel}>
        <h2 className="font-heading text-sm font-semibold text-ink">{title}</h2>
        <p className="mt-2 text-sm text-ink-secondary">No deals won in this period.</p>
      </section>
    );
  }

  // Unassigned is always last and grey. Past eight people there are no more
  // colours that can be told apart, so the chart puts the rest together; the
  // table names everyone.
  const named = sales.people.slice(0, -1);
  const shown = named.length > SERIES.length ? SERIES.length - 1 : named.length;
  const series = [
    ...named.slice(0, shown).map((p, i) => ({ key: `p${i}`, name: p.label, color: SERIES[i], from: i, to: i + 1 })),
    ...(shown < named.length
      ? [{ key: "rest", name: `${named.length - shown} others`, color: SERIES[SERIES.length - 1], from: shown, to: named.length }]
      : []),
    { key: "none", name: UNASSIGNED_LABEL, color: GREY, from: named.length, to: named.length + 1 },
  ];
  const byKey = new Map(sales.rows.map((r) => [r.key, r]));
  const data = [
    ...everyMonth(sales.rows.map((r) => r.key)),
    ...(undated ? [{ key: NOT_KNOWN, label: NOT_KNOWN }] : []),
  ].map(({ key, label }) => ({
    label,
    ...Object.fromEntries(
      series.map((s) => [s.key, (byKey.get(key)?.values ?? []).slice(s.from, s.to).reduce((sum, v) => sum + v, 0)])
    ),
  }));

  return (
    <>
      <section aria-label={title} className={panel}>
        <h2 className="font-heading text-sm font-semibold text-ink">{title}</h2>
        <p className="mt-1 text-xs text-ink-secondary">
          Final deal value of the leads won in each month, by the lead&apos;s owner today.
          {undated && ` "${NOT_KNOWN}" is won deals with no date won.`}
        </p>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full divide-y divide-ink/5 whitespace-nowrap text-sm">
            <thead>
              <tr>
                <th className={`${month} font-medium text-ink-secondary`}>Month won</th>
                {sales.people.map((p) => (
                  <th key={p.key} className={`${th} text-right`}>{p.label}</th>
                ))}
                <th className={`${th} border-l border-ink/10 text-right`}>Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink/5">
              {sales.rows.map((r) => (
                <tr key={r.key}>
                  <td className={`${month} text-ink`}>{r.label}</td>
                  {r.values.map((v, i) => (
                    <td key={sales.people[i].key} className={num}>{v ? formatCurrency(v) : "-"}</td>
                  ))}
                  <td className={`${num} border-l border-ink/10 font-semibold`}>{formatCurrency(r.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-ink/10 font-semibold text-ink">
                <td className={month}>Total</td>
                {sales.totals.map((v, i) => (
                  <td key={sales.people[i].key} className={num}>{formatCurrency(v)}</td>
                ))}
                <td className={`${num} border-l border-ink/10`}>{formatCurrency(sales.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
      {sales.total > 0 && (
        <MonthChart title="Deal value won by month and salesperson" legend={series} months={data.length}>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={data} margin={{ top: 5, right: 16 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} />
              <YAxis tick={{ fontSize: 12 }} width={60} tickFormatter={shortRupees} />
              <Tooltip formatter={(v) => formatCurrency(Number(v))} />
              {series.map((s) => (
                <Bar key={s.key} dataKey={s.key} name={s.name} stackId="sales" fill={s.color} stroke="#fff" strokeWidth={1} maxBarSize={48} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </MonthChart>
      )}
    </>
  );
}
