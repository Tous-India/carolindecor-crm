import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Customer } from "@/models/Customer";
import { Project } from "@/models/Project";
import { getSessionUser, customerScopeFilter } from "@/lib/session";
import { createNotification } from "@/lib/notifications";
import { hasPermission, requirePermission } from "@/lib/permissions.server";
import type { QueryFilter } from "mongoose";
import type { CustomerDoc } from "@/models/Customer";
import { UNASSIGNED_OWNER } from "@/lib/constants";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();

  const searchParams = request.nextUrl.searchParams;
  const filter: Record<string, unknown> = { ...(await customerScopeFilter(user)) };

  const clientType = searchParams.get("clientType");
  if (clientType) filter.clientType = clientType;

  // Matches if the array contains the value — same semantics as the leads
  // route, where Mongo treats an equality test on an array as "contains".
  const interestedIn = searchParams.get("interestedIn");
  if (interestedIn) filter.interestedIn = interestedIn;

  // Only meaningful for someone who can see other people's customers.
  if (await hasPermission(user, "customers.view_all")) {
    const owner = searchParams.get("owner");
    // See the same block in the leads route: "unassigned" is a sentinel for
    // records whose owner was removed from the team, and a null match covers
    // both the explicit null and rows predating the nullable schema.
    if (owner === UNASSIGNED_OWNER) filter.owner = null;
    else if (owner) filter.owner = owner;
  }

  // Created-date window, from the same picker the Projects page uses.
  //
  // The bounds arrive as YYYY-MM-DD. Projects compares them against
  // `projectDate`, which is stored as UTC midnight, so a bare `$lte: to`
  // includes the whole of that day. `createdAt` is a full timestamp, so the
  // same bound would cut the last day off at 00:00:00 and "Today" would
  // return nothing. The upper bound is widened to the end of that UTC day.
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  if (from || to) {
    const range: Record<string, Date> = {};
    if (from) range.$gte = new Date(`${from}T00:00:00.000Z`);
    if (to) range.$lte = new Date(`${to}T23:59:59.999Z`);
    filter.createdAt = range;
  }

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

  // Creating on someone else's behalf is an assignment — see the leads route.
  const owner =
    body.owner && (await hasPermission(user, "team.reassign")) ? body.owner : user.id;

  const customer = await Customer.create({
    name: body.name,
    phone: body.phone,
    email: body.email,
    clientType: body.clientType,
    interestedIn: body.interestedIn ?? [],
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
