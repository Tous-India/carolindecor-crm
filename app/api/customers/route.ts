import { NextRequest, NextResponse } from "next/server";
import { parseClientType } from "@/lib/clientType";
import { parseSiteFields } from "@/lib/recordFields";
import { connectDB } from "@/lib/db";
import { parseInterestedIn } from "@/lib/lists";
import { getLists } from "@/lib/settings.server";
import { Customer } from "@/models/Customer";
import { Project } from "@/models/Project";
import { getSessionUser } from "@/lib/session";
import { createNotification } from "@/lib/notifications";
import { hasPermission, requirePermission } from "@/lib/permissions.server";
import type { QueryFilter } from "mongoose";
import type { CustomerDoc } from "@/models/Customer";
import { buildCustomerListFilter } from "@/lib/listFilters";
import { findDuplicatesForUser } from "@/lib/duplicates.server";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();

  // Scope, filters, date window and search — shared with the export so the
  // two can't drift. See lib/listFilters.
  const filter = await buildCustomerListFilter(user, request.nextUrl.searchParams);

  const customers = await Customer.find(filter as QueryFilter<CustomerDoc>)
    .sort({ createdAt: -1 })
    .populate("owner", "name email")
    .lean();

  const totals = await Project.aggregate([
    { $match: { customer: { $in: customers.map((c) => c._id) } } },
    { $group: { _id: "$customer", total: { $sum: "$amount" } } },
  ]);
  const totalsByCustomer = new Map(totals.map((t) => [String(t._id), t.total as number]));

  const customersWithTotals = customers.map((c) => ({
    ...c,
    totalProjectValue: totalsByCustomer.get(String(c._id)) ?? 0,
  }));

  return NextResponse.json({ customers: customersWithTotals });
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await requirePermission(user, "customers.create");
  if (denied) return denied;

  await connectDB();

  const body = await request.json();

  if (!body.name || !body.phone) {
    return NextResponse.json({ error: "name and phone are required" }, { status: 400 });
  }

  // "Select" arrives as "" — see lib/clientType. Checked before anything
  // else so a bad value is a 400 with a reason, never a 500.
  const clientType = parseClientType(body.clientType);
  if (!clientType.ok) {
    return NextResponse.json({ error: clientType.error }, { status: 400 });
  }

  const lists = await getLists();
  const site = parseSiteFields(body, lists);
  if (!site.ok) return NextResponse.json({ error: site.error }, { status: 400 });
  const interested = parseInterestedIn(body.interestedIn, lists);
  if (!interested.ok) return NextResponse.json({ error: interested.error }, { status: 400 });

  // Same warn-then-confirm flow as leads: a known number returns the matches,
  // and the form resends with allowDuplicate once they've been seen.
  if (!body.allowDuplicate) {
    const duplicates = await findDuplicatesForUser(user, body.phone);
    if (duplicates.length) {
      return NextResponse.json(
        { error: "This mobile number is already in the CRM.", duplicates },
        { status: 409 }
      );
    }
  }

  // Creating on someone else's behalf is an assignment — see the leads route.
  const owner =
    body.owner && (await hasPermission(user, "team.reassign")) ? body.owner : user.id;

  const customer = await Customer.create({
    name: body.name,
    phone: body.phone,
    email: body.email,
    clientType: clientType.value,
    interestedIn: interested.value,
    ...site.value,
    owner,
    createdBy: user.id,
  });

  await createNotification({
    recipient: owner,
    type: "customer_assigned",
    title: "New customer assigned to you",
    body: `${customer.name} was assigned to you.`,
    link: `/customers?customer=${customer._id}`,
    createdBy: user.id,
  });

  return NextResponse.json({ customer }, { status: 201 });
}
