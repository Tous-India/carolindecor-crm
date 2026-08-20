import { UNASSIGNED_LABEL } from "@/lib/constants";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Customer } from "@/models/Customer";
import { Project } from "@/models/Project";
import { ServiceRequest } from "@/models/ServiceRequest";
import { getSessionUser, customerScopeFilter, requireRecordOwnership } from "@/lib/session";
import { createNotification } from "@/lib/notifications";
import { hasPermission, requirePermission } from "@/lib/permissions.server";
import { User } from "@/models/User";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  await connectDB();

  const customer = await Customer.findOne({ _id: id, ...(await customerScopeFilter(user)) }).populate(
    "owner",
    "name email"
  );
  if (!customer) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const totalProjectValue = await Project.aggregate([
    { $match: { customer: customer._id } },
    { $group: { _id: null, total: { $sum: "$amount" } } },
  ]);

  return NextResponse.json({
    customer: { ...customer.toObject(), totalProjectValue: totalProjectValue[0]?.total ?? 0 },
  });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  await connectDB();

  const customer = await Customer.findOne({ _id: id, ...(await customerScopeFilter(user)) });
  if (!customer) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Seeing this customer doesn't imply being able to change it.
  const notMine = await requireRecordOwnership(user, customer.owner, "customers.edit_any");
  if (notMine) return notMine;

  const body = await request.json();

  const allowedFields = ["name", "phone", "email", "clientType", "interestedIn"] as const;

  for (const field of allowedFields) {
    if (field in body) {
      customer[field] = body[field];
    }
  }

  // null, not "null" — see the identical guard in the leads route. An
  // unassigned customer would otherwise cast "null" to an ObjectId and 500.
  const previousOwner = customer.owner ? String(customer.owner) : null;
  let reassignedTo: string | null = null;

  if ("owner" in body && (await hasPermission(user, "team.reassign"))) {
    customer.owner = body.owner;
    if (String(customer.owner) !== String(previousOwner)) reassignedTo = String(customer.owner);
  }


  // The reassignment gets its own trail. The notification tells the new owner
  // it happened; the record itself has to say so too, or a lead quietly
  // changing hands leaves nothing behind on the record to explain it.
  if (reassignedTo) {
    const [from, to] = await Promise.all([
      previousOwner ? User.findById(previousOwner, "name").lean() : null,
      User.findById(reassignedTo, "name").lean(),
    ]);
    customer.activityLog.push({
      type: "note",
      text: `Owner changed from ${from?.name ?? (previousOwner ? "someone" : UNASSIGNED_LABEL)} to ${to?.name ?? "someone"}`,
      date: new Date(),
      by: user.id,
    });
  }

  await customer.save();

  // Send the owner back populated. The list merges this response straight
  // into its row, and a bare ObjectId there leaves the Owner cell with no
  // name to render — the reassignment lands in the database but the cell
  // goes blank until a refetch.
  await customer.populate("owner", "name email");

  if (reassignedTo) {
    await createNotification({
      recipient: reassignedTo,
      type: "customer_assigned",
      title: "Customer reassigned to you",
      body: `${customer.name} is now assigned to you.`,
      link: `/customers?customer=${customer._id}`,
      createdBy: user.id,
    });
  }

  return NextResponse.json({ customer });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await requirePermission(user, "customers.delete");
  if (denied) return denied;

  const { id } = await params;
  await connectDB();

  // Scoped lookup: without customers.view_all this only finds own records,
  // so a role with delete rights can't reach someone else's customer.
  const existing = await Customer.findOne(
    { _id: id, ...(await customerScopeFilter(user)) },
    "_id owner"
  );
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const notMine = await requireRecordOwnership(user, existing.owner, "customers.edit_any");
  if (notMine) return notMine;

  const [projectCount, serviceRequestCount] = await Promise.all([
    Project.countDocuments({ customer: id }),
    ServiceRequest.countDocuments({ customer: id }),
  ]);

  if (projectCount > 0 || serviceRequestCount > 0) {
    return NextResponse.json(
      {
        error: `This customer has ${projectCount} project${projectCount === 1 ? "" : "s"} and ${serviceRequestCount} service request${serviceRequestCount === 1 ? "" : "s"}. Remove them before deleting this customer.`,
      },
      { status: 409 }
    );
  }

  await Customer.deleteOne({ _id: id });

  return NextResponse.json({ ok: true });
}
