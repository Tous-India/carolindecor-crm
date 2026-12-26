import "server-only";
import type { QueryFilter } from "mongoose";
import { Lead, type LeadDoc } from "@/models/Lead";
import { convertedLeadIds } from "@/lib/convertedLeads";
import { computeLeadMetrics, type MetricLead } from "@/lib/leadMetrics";
import { NOT_SPAM } from "@/lib/spamFilter";

/**
 * Loads what computeLeadMetrics() needs for a scope and runs it.
 *
 * One small projection of every non-spam lead in scope, plus the converted
 * ids, counted in memory. Both the Dashboard and Reports come through here,
 * which is what keeps their numbers identical.
 */
export async function loadLeadMetrics(
  scope: QueryFilter<LeadDoc>,
  opts: { since?: Date } = {}
) {
  const [leads, converted] = await Promise.all([
    Lead.find({ ...scope, ...NOT_SPAM } as QueryFilter<LeadDoc>, "stage isHot isSpam source owner createdAt").lean(),
    convertedLeadIds(),
  ]);
  return computeLeadMetrics(leads as unknown as MetricLead[], converted, opts);
}
