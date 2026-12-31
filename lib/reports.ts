import type { BusinessSettings } from "@/lib/businessSettings";
import { LOST_REASON_FAKE, STAGES, UNASSIGNED_LABEL, type Stage } from "@/lib/constants";
import { effectiveStage, type MetricLead } from "@/lib/leadMetrics";
import { indiaDay } from "@/lib/payments";
import { cityLabel, enquiryDateOf } from "@/lib/recordFields";

/**
 * The sales report. Which date puts a figure in a period:
 *
 *  - leads, lost, quotation value and conversion: the day of the enquiry.
 *    Conversion is how many of THOSE leads have been won so far, so it can
 *    never pass 100%.
 *  - won and final deal value: the day it was won.
 *  - amount received: the day the payment came in.
 *
 * Winning in June a lead that enquired in March is June's sale and March's
 * lead. So a row carries two won counts, and they are never the same column:
 * `leadsWon`, which the conversion is made of, and `won`, the sales closed.
 * reportColumns() names them. Days are Indian calendar days. Pure code: the tests run what the
 * route runs.
 */

export type ReportLead = MetricLead & {
  createdAt: Date | string;
  enquiryDate?: Date | string | null;
  wonAt?: Date | string | null;
  lostReason?: string | null;
  city?: string | null;
  cityOther?: string | null;
  quotationValue?: number | null;
  finalDealValue?: number | null;
};

/** What is known from the customer a lead became. */
export type Conversion = { at?: Date | string | null; finalDealValue?: number | null };

export type Receipt = { amount: number; on: Date | string; city: string; source: string; owner: string };

export type ReportRow = {
  key: string;
  label: string;
  leads: number;
  /** How many of those leads have been won so far, whenever that was. */
  leadsWon: number;
  /** Won by the date won, whenever they enquired. */
  won: number;
  /** How many of those leads are lost. */
  lost: number;
  /** How many of the lost ones were lost as a fake lead. */
  fake: number;
  /** leadsWon out of leads, with one decimal, or null when there were no leads. */
  conversion: number | null;
  quotationValue: number;
  finalDealValue: number;
  received: number;
};

export const REPORT_GROUPS = ["month", "city", "source", "owner", "lostReason"] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];
export const REPORT_GROUP_LABELS: Record<ReportGroup, string> = {
  month: "Month",
  city: "City",
  source: "Source",
  owner: "Salesperson",
  lostReason: "Lost reason",
};

export const NOT_KNOWN = "Not recorded";

/**
 * What each column measures, in words. Shared by the page and the export.
 * `when` is "this month" in the By month table and "in this period" when
 * dates are chosen. With neither, both won counts are the same number.
 * `fakeName` is what the "Fake Lead" reason is called today.
 */
export function reportColumns(when: "this month" | "in this period" | null, fakeName: string = LOST_REASON_FAKE) {
  return {
    leads: when ? `New leads ${when}` : "Leads",
    leadsWon: when ? "Of those leads, won so far" : "Won",
    lost: when ? "Of those leads, lost" : "Lost",
    fake: when ? `Of those leads, ${fakeName}` : fakeName,
    conversion: when ? "Conversion of those leads" : "Conversion",
    quotationValue: when ? "Quotation value of those leads" : "Quotation value",
    won: when ? `Won ${when}` : "Won",
    finalDealValue: when ? `Deal value won ${when}` : "Final deal value",
    received: when ? `Received ${when}` : "Received",
  };
}

type Tally = Omit<ReportRow, "conversion">;

const paise = (rupees?: number | null) => Math.round((rupees ?? 0) * 100);
const percent = (part: number, whole: number) => (whole === 0 ? null : Math.round((part / whole) * 1000) / 10);

function finish(t: Tally): ReportRow {
  return {
    ...t,
    conversion: percent(t.leadsWon, t.leads),
    quotationValue: t.quotationValue / 100,
    finalDealValue: t.finalDealValue / 100,
    received: t.received / 100,
  };
}

const empty = (key: string, label = key): Tally => ({
  key, label, leads: 0, won: 0, lost: 0, fake: 0, leadsWon: 0, quotationValue: 0, finalDealValue: 0, received: 0,
});

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthKey = (day: Date) => day.toISOString().slice(0, 7);
const monthLabel = (key: string) =>
  /^\d{4}-\d{2}$/.test(key) ? `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}` : key;

/** What each salesperson's wins came to, by the month of the win. */
export type SalesByPerson = {
  people: { key: string; label: string }[];
  /** `values` runs in the order of `people`. The month "Not recorded" holds wins with no date. */
  rows: { key: string; label: string; values: number[]; total: number }[];
  totals: number[];
  total: number;
};

/** Every month from the first to the last, so a chart shows a quiet month as a gap in time. */
export function everyMonth(keys: readonly string[]): { key: string; label: string }[] {
  const months = keys.filter((k) => /^\d{4}-\d{2}$/.test(k)).sort();
  if (!months.length) return [];
  const out: { key: string; label: string }[] = [];
  let [year, month] = months[0].split("-").map(Number);
  const last = months[months.length - 1];
  // One mistyped old date must not draw a century of empty months.
  if ((Number(last.slice(0, 4)) - year) * 12 + Number(last.slice(5)) - month > 60) {
    return [...new Set(months)].map((key) => ({ key, label: monthLabel(key) }));
  }
  for (;;) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    out.push({ key, label: monthLabel(key) });
    if (key >= last) return out;
    month += 1;
    if (month > 12) [year, month] = [year + 1, 1];
  }
}

export function computeReport(input: {
  leads: readonly ReportLead[];
  conversions: ReadonlyMap<string, Conversion>;
  receipts: readonly Receipt[];
  /** Whole days, both ends included. */
  from?: Date | null;
  to?: Date | null;
  ownerNames?: ReadonlyMap<string, string>;
  /** Whether a lost reason is the one counted as fake. */
  isFake?: (reason: string) => boolean;
}) {
  const { conversions, from, to } = input;
  const converted = new Set(conversions.keys());
  const inPeriod = (day: Date) => (!from || day >= from) && (!to || day <= to);
  const everything = !from && !to;

  const groups = Object.fromEntries(REPORT_GROUPS.map((g) => [g, new Map<string, Tally>()])) as Record<
    ReportGroup,
    Map<string, Tally>
  >;
  const total = empty("total", "Total");
  const byStage = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  let dealsWithValue = 0;
  let wonWithoutDate = 0;
  const isFake = input.isFake ?? ((reason: string) => reason === LOST_REASON_FAKE);
  /** Month, then owner id, in paise. */
  const sales = new Map<string, Map<string, number>>();
  /** Everyone with a win on any date, so choosing dates never drops a column. */
  const sellers = new Set<string>();

  /** Adds to the total and to the row it belongs to in each grouping. */
  const add = (keys: Partial<Record<ReportGroup, string>>, change: (t: Tally) => void) => {
    change(total);
    for (const [group, key] of Object.entries(keys) as [ReportGroup, string][]) {
      let row = groups[group].get(key);
      if (!row) groups[group].set(key, (row = empty(key)));
      change(row);
    }
  };

  for (const lead of input.leads) {
    if (lead.isSpam) continue;
    const stage = effectiveStage(lead, converted);
    const about = {
      city: cityLabel(lead) || NOT_KNOWN,
      source: lead.source || NOT_KNOWN,
      owner: lead.owner ? String(lead.owner) : UNASSIGNED_LABEL,
    };

    const enquired = indiaDay(enquiryDateOf(lead));
    if (inPeriod(enquired)) {
      byStage[stage] += 1;
      const isLost = stage === "Lost";
      add(
        { ...about, month: monthKey(enquired), ...(isLost ? { lostReason: lead.lostReason || NOT_KNOWN } : {}) },
        (t) => {
          t.leads += 1;
          t.quotationValue += paise(lead.quotationValue);
          if (isLost) t.lost += 1;
          if (isLost && lead.lostReason && isFake(lead.lostReason)) t.fake += 1;
          if (stage === "Won") t.leadsWon += 1;
        }
      );
    }

    if (stage === "Won") {
      const sale = conversions.get(String(lead._id));
      const when = lead.wonAt ?? sale?.at;
      const day = when ? indiaDay(when) : null;
      if (!day) wonWithoutDate += 1;
      sellers.add(about.owner);
      // With no dates chosen every win counts; within a period, only one
      // known to fall inside it.
      if (day ? inPeriod(day) : everything) {
        const value = lead.finalDealValue ?? sale?.finalDealValue;
        if (value) dealsWithValue += 1;
        const month = day ? monthKey(day) : NOT_KNOWN;
        add({ ...about, month }, (t) => {
          t.won += 1;
          t.finalDealValue += paise(value);
        });
        const byOwner = sales.get(month) ?? new Map<string, number>();
        sales.set(month, byOwner.set(about.owner, (byOwner.get(about.owner) ?? 0) + paise(value)));
      }
    }
  }

  for (const r of input.receipts) {
    const day = indiaDay(r.on);
    if (!inPeriod(day)) continue;
    add({ month: monthKey(day), city: r.city || NOT_KNOWN, source: r.source, owner: r.owner }, (t) => {
      t.received += paise(r.amount);
    });
  }

  const ownerLabel = (key: string) =>
    key === UNASSIGNED_LABEL ? key : (input.ownerNames?.get(key) ?? "Removed member");

  const rows = Object.fromEntries(
    REPORT_GROUPS.map((group) => [
      group,
      [...groups[group].values()]
        .map((t) => ({
          ...finish(t),
          label:
            group === "month"
              ? monthLabel(t.key)
              : group === "owner"
                ? ownerLabel(t.key)
                : t.key,
        }))
        .sort((a, b) =>
          group === "month"
            ? a.key.localeCompare(b.key)
            : b.leads - a.leads || b.finalDealValue - a.finalDealValue || a.label.localeCompare(b.label)
        ),
    ])
  ) as Record<ReportGroup, ReportRow[]>;

  sellers.delete(UNASSIGNED_LABEL);
  const people = [...sellers]
    .map((key) => ({ key, label: ownerLabel(key) }))
    .sort((a, b) => a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
  people.push({ key: UNASSIGNED_LABEL, label: UNASSIGNED_LABEL });
  const salesByPerson: SalesByPerson = {
    people,
    // "Not recorded" sorts after the digits, so it comes last.
    rows: [...sales].sort(([a], [b]) => a.localeCompare(b)).map(([key, byOwner]) => ({
      key,
      label: monthLabel(key),
      values: people.map((p) => (byOwner.get(p.key) ?? 0) / 100),
      total: [...byOwner.values()].reduce((sum, v) => sum + v, 0) / 100,
    })),
    totals: people.map((p) => [...sales.values()].reduce((sum, m) => sum + (m.get(p.key) ?? 0), 0) / 100),
    total: total.finalDealValue / 100,
  };

  return {
    total: finish(total),
    salesByPerson,
    open: STAGES.reduce((n, s) => (s === "Won" || s === "Lost" ? n : n + byStage[s]), 0),
    byStage,
    groups: rows,
    averageDealSize: dealsWithValue ? Math.round(total.finalDealValue / dealsWithValue) / 100 : null,
    /** Won leads with no deal value: they lower no average, but someone should fill them in. */
    wonWithoutValue: total.won - dealsWithValue,
    wonWithoutDate,
  };
}

export type ForecastRow = {
  stage: Stage;
  leads: number;
  value: number;
  percent: number;
  weighted: number;
};

/**
 * What the open pipeline is worth today: quotation value × the chance of
 * winning at that stage (Settings → Business). Not tied to the report's dates — it is about what
 * is still open. A lead with no quotation adds nothing and is counted apart.
 */
export function computeForecast(
  leads: readonly ReportLead[],
  convertedIds: ReadonlySet<string>,
  percents: BusinessSettings["forecastPercents"]
) {
  const tally = new Map<Stage, { leads: number; paise: number }>();
  let withoutValue = 0;
  for (const lead of leads) {
    if (lead.isSpam) continue;
    const stage = effectiveStage(lead, convertedIds);
    if (stage === "Won" || stage === "Lost") continue;
    const row = tally.get(stage) ?? { leads: 0, paise: 0 };
    row.leads += 1;
    row.paise += paise(lead.quotationValue);
    if (!lead.quotationValue) withoutValue += 1;
    tally.set(stage, row);
  }
  const rows = STAGES.filter((s): s is Exclude<Stage, "Won" | "Lost"> => s !== "Won" && s !== "Lost").map((stage): ForecastRow => {
    const row = tally.get(stage) ?? { leads: 0, paise: 0 };
    const percent = percents[stage];
    return {
      stage,
      leads: row.leads,
      value: row.paise / 100,
      percent,
      weighted: Math.round((row.paise * percent) / 100) / 100,
    };
  });
  return {
    rows,
    total: rows.reduce((sum, r) => sum + paise(r.weighted), 0) / 100,
    withoutValue,
  };
}
