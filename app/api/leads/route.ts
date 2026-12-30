import { NextRequest, NextResponse } from "next/server";
import { parseClientType } from "@/lib/clientType";
import { hasPhone, parseLeadSource, parsePastDay, parseSiteFields } from "@/lib/recordFields";
import { connectDB } from "@/lib/db";
import { parseInterestedIn } from "@/lib/lists";
import { getLists } from "@/lib/settings.server";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import { getSessionUser } from "@/lib/session";
import { hasPermission, requirePermission } from "@/lib/permissions.server";
import { createNotification } from "@/lib/notifications";
import type { QueryFilter } from "mongoose";
import type { LeadDoc } from "@/models/Lead";
import { buildLeadListFilter } from "@/lib/listFilters";
import { findDuplicatesForUser } from "@/lib/duplicates.server";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();

  // Scope, filters, search, the spam view and the converted/Won exclusion
  // all come from one builder shared with the export — see lib/listFilters.
  //
  // The converted exclusion is one distinct() on Customer.convertedFromLead
  // followed by `$nin`, rather than a `$lookup` per lead. Measured in dev on
  // 2,000 leads with 500 converted, median of 5 runs: 200ms for the two
  // queries against 674ms for the aggregation — 3.4x.
  const filter = await buildLeadListFilter(user, request.nextUrl.searchParams);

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

  if (!body.name || !hasPhone(body.phone)) {
    return NextResponse.json({ error: "name and phone are required" }, { status: 400 });
  }

  // "Select" arrives as "" — see lib/clientType. Checked before anything
  // else so a bad value is a 400 with a reason, never a 500.
  const clientType = parseClientType(body.clientType);
  if (!clientType.ok) {
    return NextResponse.json({ error: clientType.error }, { status: 400 });
  }

  const lists = await getLists();
  const source = parseLeadSource(body.source, lists);
  if (!source.ok) return NextResponse.json({ error: source.error }, { status: 400 });

  const site = parseSiteFields(body, lists);
  if (!site.ok) return NextResponse.json({ error: site.error }, { status: 400 });
  const interested = parseInterestedIn(body.interestedIn, lists);
  if (!interested.ok) return NextResponse.json({ error: interested.error }, { status: 400 });
  const enquiryDate = parsePastDay(body.enquiryDate, "Enquiry date");
  if (!enquiryDate.ok) return NextResponse.json({ error: enquiryDate.error }, { status: 400 });

  // A known number is a warning, not a refusal. The form shows the matches
  // and resends with allowDuplicate once the user has seen them — so the
  // check can't be skipped by a client that never asks.
  if (!body.allowDuplicate) {
    const duplicates = await findDuplicatesForUser(user, body.phone);
    if (duplicates.length) {
      return NextResponse.json(
        { error: "This mobile number is already in the CRM.", duplicates },
        { status: 409 }
      );
    }
  }

  // Creating a lead for someone else is an assignment, so it needs
  // team.reassign on top of leads.create. Without it the lead falls to the
  // creator rather than failing the request.
  const owner =
    body.owner && (await hasPermission(user, "team.reassign")) ? body.owner : user.id;


  const lead = await Lead.create({
    name: body.name,
    phone: body.phone,
    email: body.email,
    clientType: clientType.value,
    interestedIn: interested.value,
    ...site.value,
    source: source.value,
    stage: "New",
    enquiryDate: enquiryDate.value,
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
