import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ServiceRequest } from "@/models/ServiceRequest";
import { Customer } from "@/models/Customer";
import {
  getSessionUser,
  ownedCustomerFilter,
  customerScopeFilter,
  requireRecordOwnership,
} from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { SERVICE_REQUEST_TYPES } from "@/lib/constants";
import { createNotification } from "@/lib/notifications";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();

  const searchParams = request.nextUrl.searchParams;
  const filter: Record<string, unknown> = { ...(await ownedCustomerFilter(user)) };

  const customerId = searchParams.get("customer");
  if (customerId) filter.customer = customerId;

  const status = searchParams.get("status");
  if (status) filter.status = status;

  const serviceRequests = await ServiceRequest.find(filter)
    .sort({ createdAt: -1 })
    .populate("customer", "name owner")
    .populate("assignedTo", "name email")
    .lean();

  return NextResponse.json({ serviceRequests });
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await requirePermission(user, "service_requests.manage");
  if (denied) return denied;

  await connectDB();

  const body = await request.json();

  if (!body.customer || !SERVICE_REQUEST_TYPES.includes(body.type)) {
    return NextResponse.json(
      { error: "customer and a valid type are required" },
      { status: 400 }
    );
  }

  const customer = await Customer.findOne({
    _id: body.customer,
    ...(await customerScopeFilter(user)),
  });
  if (!customer) return NextResponse.json({ error: "Customer not found" }, { status: 404 });

  const notMine = await requireRecordOwnership(user, customer.owner, "customers.edit_any");
  if (notMine) return notMine;

  const serviceRequest = await ServiceRequest.create({
    customer: customer._id,
    type: body.type,
    status: "Open",
    requestDate: body.requestDate ?? new Date(),
    notes: body.notes,
    assignedTo: body.assignedTo || user.id,
    createdBy: user.id,
  });

  // assignedTo is optional on the schema, so an unassigned request has
  // nobody to notify.
  if (serviceRequest.assignedTo) {
    await createNotification({
      recipient: serviceRequest.assignedTo,
      type: "service_request_assigned",
      title: "Service request assigned to you",
      body: `${serviceRequest.type} for ${customer.name}.`,
      // Service requests are surfaced inside the customer detail view rather
      // than on a page of their own, so that's where the link lands.
      link: `/customers?customer=${customer._id}`,
      createdBy: user.id,
    });
  }

  return NextResponse.json({ serviceRequest }, { status: 201 });
}
