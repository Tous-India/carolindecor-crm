import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { ServiceRequest } from "@/models/ServiceRequest";
import { Customer } from "@/models/Customer";
import {
  getSessionUser,
  customerScopeFilter,
  requireRecordOwnership,
  type SessionUser,
} from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { SERVICE_REQUEST_STATUSES } from "@/lib/constants";
import { adminIds, createNotification, createNotifications } from "@/lib/notifications";
import { recordDeletions } from "@/lib/audit";

/** Returns the parent customer too — mutations need its owner. */
async function findScopedServiceRequest(id: string, user: SessionUser) {
  const serviceRequest = await ServiceRequest.findById(id);
  if (!serviceRequest) return null;

  const customer = await Customer.findOne(
    { _id: serviceRequest.customer, ...(await customerScopeFilter(user)) },
    "_id name owner"
  );
  if (!customer) return null;

  return { serviceRequest, customer };
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await requirePermission(user, "service_requests.manage");
  if (denied) return denied;

  const { id } = await params;
  await connectDB();

  const found = await findScopedServiceRequest(id, user);
  if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { serviceRequest, customer } = found;

  const notMine = await requireRecordOwnership(user, customer.owner, "customers.edit_any");
  if (notMine) return notMine;

  const body = await request.json();

  if (body.status && !SERVICE_REQUEST_STATUSES.includes(body.status)) {
    return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  }

  const previousAssignee = String(serviceRequest.assignedTo);
  const previousStatus = serviceRequest.status;

  const allowedFields = ["type", "status", "requestDate", "completedDate", "notes", "assignedTo"] as const;
  for (const field of allowedFields) {
    if (field in body) {
      // @ts-expect-error dynamic field assignment across a known-safe allowlist
      serviceRequest[field] = body[field];
    }
  }

  if (body.status === "Completed" && !serviceRequest.completedDate) {
    serviceRequest.completedDate = new Date();
  }

  await serviceRequest.save();

  const link = `/customers?customer=${serviceRequest.customer}`;

  if (serviceRequest.assignedTo && String(serviceRequest.assignedTo) !== previousAssignee) {
    await createNotification({
      recipient: serviceRequest.assignedTo,
      type: "service_request_assigned",
      title: "Service request assigned to you",
      body: `${serviceRequest.type} for ${customer?.name ?? "a customer"}.`,
      link,
      createdBy: user.id,
    });
  }

  // Fires on the transition into Completed only, so repeated PATCHes to an
  // already-completed request don't re-notify.
  if (serviceRequest.status === "Completed" && previousStatus !== "Completed") {
    await createNotifications(await adminIds(), {
      type: "service_request_completed",
      title: "Service request completed",
      body: `${serviceRequest.type} for ${customer?.name ?? "a customer"} was completed.`,
      link,
      createdBy: user.id,
    });
  }

  return NextResponse.json({ serviceRequest });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await requirePermission(user, "service_requests.manage");
  if (denied) return denied;

  const { id } = await params;
  await connectDB();

  const found = await findScopedServiceRequest(id, user);
  if (!found) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const notMine = await requireRecordOwnership(user, found.customer.owner, "customers.edit_any");
  if (notMine) return notMine;

  const sr = found.serviceRequest;
  await recordDeletions({
    kind: "service_request",
    actor: { id: user.id, email: user.email },
    records: [
      {
        id: sr._id,
        label: `${sr.type} for ${found.customer.name ?? "customer"}`,
        detail: `Status: ${sr.status}`,
      },
    ],
  });
  await found.serviceRequest.deleteOne();

  return NextResponse.json({ ok: true });
}
