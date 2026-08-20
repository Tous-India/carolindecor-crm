import "server-only";
import { Customer } from "@/models/Customer";
import type { Types } from "mongoose";

/**
 * Leads that already have a Customer linked back to them.
 *
 * The working lists hide these: once someone is a customer, they should not
 * also be sitting in the pipeline waiting to be worked. The test is the LINK,
 * not the stage — a lead marked Won that nobody converted is still a lead and
 * still appears, and a converted lead is hidden whatever its stage says.
 * Stage and conversion were coupled once and are not any more, so keying off
 * stage here would quietly resurrect that coupling.
 *
 * Nothing is deleted. The lead keeps its row and its history; this is a
 * display filter, and the export deliberately ignores it.
 *
 * One `distinct` per request rather than a per-lead lookup — see the
 * benchmark note in the leads route.
 */
export async function convertedLeadIds(): Promise<Types.ObjectId[]> {
  return Customer.distinct("convertedFromLead", {
    convertedFromLead: { $ne: null },
  });
}

/** Merges the exclusion into a query filter, skipping it when empty. */
export async function excludeConverted(filter: Record<string, unknown>) {
  const ids = await convertedLeadIds();
  if (ids.length === 0) return filter;
  return { ...filter, _id: { $nin: ids } };
}
