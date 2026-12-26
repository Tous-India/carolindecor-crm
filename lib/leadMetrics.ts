import { STAGES, type Stage } from "@/lib/constants";

/**
 * The one definition of how leads are counted.
 *
 * Dashboard and Reports both call computeLeadMetrics() on the same input, so
 * they cannot disagree. The rules:
 *
 *  - Spam is not a lead. It is counted nowhere.
 *  - All leads  = every non-spam lead in the viewer's scope, converted ones
 *    included. A converted lead was still acquired; leaving it out would make
 *    the total shrink as leads succeed.
 *  - Won        = stage is "Won" OR the lead has been converted to a customer,
 *    counted once. Conversion is the strongest evidence of a win there is, and
 *    a converted lead whose stage was later edited is still a win.
 *  - Lost       = stage "Lost" and not converted.
 *  - Open       = neither Won nor Lost. Includes On Hold once that stage exists:
 *    a paused lead is still one somebody owes a decision on.
 *  - Conversion = Won / All leads.
 *
 * Plain, isomorphic code with no database access, so the vitest suite tests
 * exactly what the routes run.
 */

export type MetricLead = {
  _id: unknown;
  stage?: string | null;
  isHot?: boolean | null;
  isSpam?: boolean | null;
  source?: string | null;
  owner?: unknown;
  createdAt?: Date | string | null;
};

/** Key used for leads with no owner in the per-owner breakdown. */
export const NO_OWNER_KEY = "unassigned";

export function isConvertedLead(lead: MetricLead, converted: ReadonlySet<string>) {
  return converted.has(String(lead._id));
}

/** The stage a lead counts under: a converted lead counts as Won. */
export function effectiveStage(lead: MetricLead, converted: ReadonlySet<string>): Stage {
  if (isConvertedLead(lead, converted)) return "Won";
  const stage = lead.stage as Stage;
  return (STAGES as readonly string[]).includes(stage) ? stage : "New";
}

export function isWonLead(lead: MetricLead, converted: ReadonlySet<string>) {
  return effectiveStage(lead, converted) === "Won";
}

export function isOpenLead(lead: MetricLead, converted: ReadonlySet<string>) {
  if (lead.isSpam) return false;
  const stage = effectiveStage(lead, converted);
  return stage !== "Won" && stage !== "Lost";
}

export type OwnerBreakdown = { all: number; won: number };

export type LeadMetrics = {
  all: number;
  open: number;
  won: number;
  lost: number;
  /** Hot leads that are still open — a hot flag on a closed lead is history. */
  hotOpen: number;
  /** Leads created on or after `since`, when given. */
  createdSince: number;
  /** Won / all, as a percentage with one decimal; 0 when there are no leads. */
  conversionRate: number;
  byStage: Record<Stage, number>;
  bySource: Record<string, number>;
  byOwner: Record<string, OwnerBreakdown>;
};

export function computeLeadMetrics(
  leads: readonly MetricLead[],
  convertedIds: Iterable<unknown>,
  opts: { since?: Date } = {}
): LeadMetrics {
  const converted = new Set([...convertedIds].map(String));

  const byStage = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  const bySource: Record<string, number> = {};
  const byOwner: Record<string, OwnerBreakdown> = {};
  let all = 0;
  let open = 0;
  let won = 0;
  let lost = 0;
  let hotOpen = 0;
  let createdSince = 0;

  for (const lead of leads) {
    // Belt and braces: the loaders already exclude spam, but a spam lead
    // must never count even if a caller forgets.
    if (lead.isSpam) continue;

    all += 1;
    const stage = effectiveStage(lead, converted);
    byStage[stage] += 1;

    if (stage === "Won") won += 1;
    else if (stage === "Lost") lost += 1;
    else {
      open += 1;
      if (lead.isHot) hotOpen += 1;
    }

    if (lead.source) bySource[lead.source] = (bySource[lead.source] ?? 0) + 1;

    const ownerKey = lead.owner ? String(lead.owner) : NO_OWNER_KEY;
    const entry = (byOwner[ownerKey] ??= { all: 0, won: 0 });
    entry.all += 1;
    if (stage === "Won") entry.won += 1;

    if (opts.since && lead.createdAt && new Date(lead.createdAt) >= opts.since) {
      createdSince += 1;
    }
  }

  return {
    all,
    open,
    won,
    lost,
    hotOpen,
    createdSince,
    conversionRate: all === 0 ? 0 : Math.round((won / all) * 1000) / 10,
    byStage,
    bySource,
    byOwner,
  };
}
