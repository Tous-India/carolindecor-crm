import type { BusinessSettings } from "@/lib/businessSettings";
import { STAGES, UNASSIGNED_LABEL, type Stage } from "@/lib/constants";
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
 */
export function reportColumns(when: "this month" | "in this period" | null) {
  return {
    leads: when ? `New leads ${when}` : "Leads",
    leadsWon: when ? "Of those leads, won so far" : "Won",
    lost: when ? "Of those leads, lost" : "Lost",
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
  key, label, leads: 0, won: 0, lost: 0, leadsWon: 0, quotationValue: 0, finalDealValue: 0, received: 0,
});

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthKey = (day: Date) => day.toISOString().slice(0, 7);
const monthLabel = (key: string) =>
  /^\d{4}-\d{2}$/.test(key) ? `${MONTHS[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}` : key;

export function computeReport(input: {
  leads: readonly ReportLead[];
  conversions: ReadonlyMap<string, Conversion>;
  receipts: readonly Receipt[];
  /** Whole days, both ends included. */
  from?: Date | null;
  to?: Date | null;
  ownerNames?: ReadonlyMap<string, string>;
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
          if (stage === "Won") t.leadsWon += 1;
        }
      );
    }

    if (stage === "Won") {
      const sale = conversions.get(String(lead._id));
      const when = lead.wonAt ?? sale?.at;
      const day = when ? indiaDay(when) : null;
      if (!day) wonWithoutDate += 1;
      // With no dates chosen every win counts; within a period, only one
      // known to fall inside it.
      if (day ? inPeriod(day) : everything) {
        const value = lead.finalDealValue ?? sale?.finalDealValue;
        if (value) dealsWithValue += 1;
        add({ ...about, month: day ? monthKey(day) : NOT_KNOWN }, (t) => {
          t.won += 1;
          t.finalDealValue += paise(value);
        });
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

  const rows = Object.fromEntries(
    REPORT_GROUPS.map((group) => [
      group,
      [...groups[group].values()]
        .map((t) => ({
          ...finish(t),
          label:
            group === "month"
              ? monthLabel(t.key)
              : group === "owner" && t.key !== UNASSIGNED_LABEL
                ? (input.ownerNames?.get(t.key) ?? "Removed member")
                : t.key,
        }))
        .sort((a, b) =>
          group === "month"
            ? a.key.localeCompare(b.key)
            : b.leads - a.leads || b.finalDealValue - a.finalDealValue || a.label.localeCompare(b.label)
        ),
    ])
  ) as Record<ReportGroup, ReportRow[]>;

  return {
    total: finish(total),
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
