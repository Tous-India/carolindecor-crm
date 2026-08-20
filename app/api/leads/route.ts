import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import { getSessionUser, leadScopeFilter } from "@/lib/session";
import { hasPermission, requirePermission } from "@/lib/permissions.server";
import { createNotification } from "@/lib/notifications";
import type { QueryFilter } from "mongoose";
import type { LeadDoc } from "@/models/Lead";
import { excludeConverted } from "@/lib/convertedLeads";
import { UNASSIGNED_OWNER } from "@/lib/constants";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();

  const searchParams = request.nextUrl.searchParams;
  const filter: Record<string, unknown> = { ...(await leadScopeFilter(user)) };

  const stage = searchParams.get("stage");
  if (stage) filter.stage = stage;

  const source = searchParams.get("source");
  if (source) filter.source = source;

  const clientType = searchParams.get("clientType");
  if (clientType) filter.clientType = clientType;

  const interestedIn = searchParams.get("interestedIn");
  if (interestedIn) filter.interestedIn = interestedIn;

  // Filtering by owner is only meaningful for someone who can see other
  // people's leads; without view_all the scope filter above already pins
  // owner to the current user and this would be a way to probe it.
  if (await hasPermission(user, "leads.view_all")) {
    const owner = searchParams.get("owner");
    // "unassigned" is a sentinel, not an id — records whose owner was cleared
    // when their owner was removed from the team. Matching null explicitly
    // rather than {$exists:false}: the removal sets the field to null, and
    // older rows that predate the nullable schema simply have no field, so
    // both shapes have to match.
    if (owner === UNASSIGNED_OWNER) filter.owner = null;
    else if (owner) filter.owner = owner;
  }

  // Leads that became customers drop out of the working list. The test is
  // the customer LINK, not the stage — see lib/convertedLeads.
  //
  // One distinct() on Customer.convertedFromLead followed by `$nin`, rather
  // than a `$lookup` per lead. Measured in dev on 2,000 leads with 500
  // converted, median of 5 runs: 200ms for the two queries against 674ms for
  // the aggregation — 3.4x. `$nin` on _id rides the primary index, while the
  // lookup materialises a joined array for every lead only to filter it away.
  // Both returned the same 1,500 rows.
  //
  // includeConverted is for the export, which is a data dump rather than a
  // working list and should not silently omit records.
  if (searchParams.get("includeConverted") !== "1") {
    Object.assign(filter, await excludeConverted(filter));

    // Won leads drop out too. Conversion already removed most of them via the
    // link test above; this catches the rest — the ones marked Won that
    // nobody converted, which until now sat in the working list forever with
    // no tab to isolate them by, because STAGE_TABS has no Won tab.
    //
    // Only when no stage is explicitly requested. `?stage=Won` is not
    // reachable from the UI, so honouring it costs nothing here and leaves
    // the records findable rather than walled off; the export ignores this
    // filter entirely for the same reason.
    if (!stage) filter.stage = { $ne: "Won" };
  }

  const leads = await Lead.find(filter as QueryFilter<LeadDoc>)
    .sort({ createdAt: -1 })
    .populate("owner", "name email")
    .lean();

  // Surface the linked customer (if any) so the UI can show a link to it
  // instead of a Convert button, guarding against double-conversion.
  const converted = await Customer.find(
    { convertedFromLead: { $in: leads.map((l) => l._id) } },
    "convertedFromLead"
  ).lean();
  const customerByLead = new Map(
    converted.map((c) => [String(c.convertedFromLead), String(c._id)])
  );

  const leadsWithConversion = leads.map((l) => ({
    ...l,
    convertedCustomerId: customerByLead.get(String(l._id)) ?? null,
  }));

  return NextResponse.json({ leads: leadsWithConversion });
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await requirePermission(user, "leads.create");
  if (denied) return denied;

  await connectDB();

  const body = await request.json();

  // Creating a lead for someone else is an assignment, so it needs
  // team.reassign on top of leads.create. Without it the lead falls to the
  // creator rather than failing the request.
  const owner =
    body.owner && (await hasPermission(user, "team.reassign")) ? body.owner : user.id;


  const lead = await Lead.create({
    name: body.name,
    phone: body.phone,
    email: body.email,
    clientType: body.clientType,
    interestedIn: body.interestedIn ?? [],
    source: body.source,
    stage: "New",
    owner,
    estimatedBudget: body.estimatedBudget,
    nextFollowUpDate: body.nextFollowUpDate,
    tags: body.tags ?? [],
    createdBy: user.id,
  });

  // Creating a lead for someone else is an assignment.
  // createNotification drops the self-notify case (owner === creator).
  await createNotification({
    recipient: owner,
    type: "lead_assigned",
    title: "New lead assigned to you",
    body: `${lead.name} was assigned to you.`,
    link: `/leads?lead=${lead._id}`,
    createdBy: user.id,
  });

  return NextResponse.json({ lead }, { status: 201 });
}
