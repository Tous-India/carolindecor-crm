import "server-only";
import { customerScopeFilter, leadScopeFilter, type SessionUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions.server";
import { NEEDS_DETAILS_FILTER } from "@/lib/attention";
import { excludeConverted } from "@/lib/convertedLeads";
import { buildSearchFilter, cleanSearch } from "@/lib/search";
import { indiaDayRange } from "@/lib/dateRange";
import { messageSentFilter } from "@/lib/messageSent";
import { leadIdsSharingMobile } from "@/lib/sharedMobile.server";
import { NOT_SPAM, ONLY_SPAM } from "@/lib/spamFilter";
import { findOption, type ListKey } from "@/lib/lists";
import { getLists } from "@/lib/settings.server";
import { UNASSIGNED_OWNER } from "@/lib/constants";

/**
 * The filters behind each list, built once and used by both the list route
 * and the "Current view" export. They had already drifted apart — the export
 * kept Won leads the list hid, and ignored the customers date range — and
 * search and the spam view would have widened the gap.
 *
 * Scope always comes first and is never loosened: search and filters narrow
 * what a user can see, they can't reach past it.
 */

function andInto(filter: Record<string, unknown>, clause: Record<string, unknown> | null) {
  if (!clause) return;
  filter.$and = [...((filter.$and as unknown[]) ?? []), clause];
}

/** Which of these a filter can be, and the list each comes from. */
const LIST_FILTERS = ["source", "interestedIn", "city", "sector", "lostReason"] as const satisfies ListKey[];

/**
 * The values asked for. One since renamed, from a tab or a bookmark opened
 * before, finds the records under their new name.
 */
async function listFilterValues(params: URLSearchParams) {
  const asked = LIST_FILTERS.filter((key) => params.get(key));
  if (!asked.length) return {};
  const lists = await getLists();
  const out: Partial<Record<(typeof LIST_FILTERS)[number], string>> = {};
  for (const key of asked) out[key] = findOption(lists, key, params.get(key)!)?.value ?? params.get(key)!;
  return out;
}

/** "spam" for the Spam view, otherwise the normal working list. */
export function leadView(params: URLSearchParams): "spam" | "list" {
  return params.get("view") === "spam" ? "spam" : "list";
}

export async function buildLeadListFilter(user: SessionUser, params: URLSearchParams) {
  const filter: Record<string, unknown> = { ...(await leadScopeFilter(user)) };
  const view = leadView(params);
  const q = cleanSearch(params.get("q"));

  const stage = params.get("stage");
  if (stage) filter.stage = stage;
  const clientType = params.get("clientType");
  if (clientType) filter.clientType = clientType;
  const { lostReason, ...fromLists } = await listFilterValues(params);
  Object.assign(filter, fromLists);

  // A reopened lead keeps its old reason (see lib/leadStage), so the reason
  // only counts on a lead that is Lost now.
  if (lostReason) {
    filter.lostReason = lostReason;
    if (!stage) filter.stage = "Lost";
    else if (stage !== "Lost") andInto(filter, { stage: "Lost" });
  }

  const needsDetails = params.get("needsDetails") === "1";
  if (needsDetails) andInto(filter, NEEDS_DETAILS_FILTER);

  andInto(filter, messageSentFilter(params.get("messageSent")));

  // Pairs are found among everything the user may see, before the other
  // filters narrow the result. In $and because the converted exclusion below
  // sets _id itself.
  const sharedMobile = params.get("sharedMobile") === "1";
  if (sharedMobile) {
    andInto(filter, { _id: { $in: await leadIdsSharingMobile(await leadScopeFilter(user)) } });
  }

  // The enquiry date, or the day it was typed in for a lead without one:
  // the same rule as enquiryDateOf() and Reports.
  const enquired = indiaDayRange(params.get("from"), params.get("to"));
  if (enquired) {
    andInto(filter, { $or: [{ enquiryDate: enquired }, { enquiryDate: null, createdAt: enquired }] });
  }

  // Filtering by owner is only meaningful for someone who can see other
  // people's leads; without view_all the scope filter above already pins
  // owner to the current user and this would be a way to probe it.
  if (await hasPermission(user, "leads.view_all")) {
    const owner = params.get("owner");
    // "unassigned" is a sentinel, not an id. Matching null covers both an
    // explicit null and rows predating the nullable schema.
    if (owner === UNASSIGNED_OWNER) filter.owner = null;
    else if (owner) filter.owner = owner;
  }

  Object.assign(filter, view === "spam" ? ONLY_SPAM : NOT_SPAM);
  andInto(filter, buildSearchFilter(q));

  // The working list hides leads that are done: converted ones (by the
  // customer LINK — see lib/convertedLeads) and ones marked Won. Four
  // exceptions keep them findable:
  //  - a search. Looking someone up by name or number has to find them
  //    whether or not they've closed, or the search lies.
  //  - an explicit ?stage=, which no tab sends for Won but which is honoured
  //    rather than walled off.
  //  - "Needs details". A Won lead with no source still needs one.
  //  - "Shared mobile". Hiding one half of a pair would leave the other
  //    looking like a mistake, and the dashboard count wouldn't match.
  // The Spam view skips this too: a spam lead can't be converted or won.
  if (view === "list" && !q && !sharedMobile) {
    Object.assign(filter, await excludeConverted(filter));
    if (!stage && !lostReason && !needsDetails) filter.stage = { $ne: "Won" };
  }

  return filter;
}

export async function buildCustomerListFilter(user: SessionUser, params: URLSearchParams) {
  const filter: Record<string, unknown> = { ...(await customerScopeFilter(user)) };

  const clientType = params.get("clientType");
  if (clientType) filter.clientType = clientType;

  // Matches if the array contains the value — Mongo treats an equality test
  // on an array as "contains".
  const { interestedIn, city, sector } = await listFilterValues(params);
  if (interestedIn) filter.interestedIn = interestedIn;
  if (city) filter.city = city;
  if (sector) filter.sector = sector;

  if (await hasPermission(user, "customers.view_all")) {
    const owner = params.get("owner");
    if (owner === UNASSIGNED_OWNER) filter.owner = null;
    else if (owner) filter.owner = owner;
  }

  // Created-date window. The bounds arrive as YYYY-MM-DD; `createdAt` is a
  // full timestamp, so the upper bound is widened to the end of that UTC day
  // or "Today" would return nothing.
  const from = params.get("from");
  const to = params.get("to");
  if (from || to) {
    const range: Record<string, Date> = {};
    if (from) range.$gte = new Date(`${from}T00:00:00.000Z`);
    if (to) range.$lte = new Date(`${to}T23:59:59.999Z`);
    filter.createdAt = range;
  }

  andInto(filter, messageSentFilter(params.get("messageSent")));
  andInto(filter, buildSearchFilter(params.get("q")));
  return filter;
}
