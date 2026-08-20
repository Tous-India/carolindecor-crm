import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Project } from "@/models/Project";
import { Customer } from "@/models/Customer";
import {
  getSessionUser,
  ownedCustomerFilter,
  customerScopeFilter,
  requireRecordOwnership,
} from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { PROJECT_STATUSES } from "@/lib/constants";

export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();

  const searchParams = request.nextUrl.searchParams;
  const filter: Record<string, unknown> = { ...(await ownedCustomerFilter(user)) };

  const customerId = searchParams.get("customer");
  if (customerId) filter.customer = customerId;

  // Validated against the enum rather than passed through, so a hand-crafted
  // value can't silently return an empty list that reads as "no projects".
  const status = searchParams.get("status");
  if (status && (PROJECT_STATUSES as readonly string[]).includes(status)) {
    filter.status = status;
  }

  const from = searchParams.get("from");
  const to = searchParams.get("to");
  if (from || to) {
    const range: Record<string, Date> = {};
    if (from) range.$gte = new Date(from);
    if (to) range.$lte = new Date(to);
    filter.projectDate = range;
  }

  const projects = await Project.find(filter)
    .sort({ projectDate: -1 })
    .populate({
      path: "customer",
      select: "name owner",
      populate: { path: "owner", select: "name email" },
    })
    .lean();

  return NextResponse.json({ projects });
}

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await requirePermission(user, "projects.manage");
  if (denied) return denied;

  await connectDB();

  const body = await request.json();

  if (!body.customer || !body.type || !body.amount || !body.projectDate) {
    return NextResponse.json(
      { error: "customer, type, amount, and projectDate are required" },
      { status: 400 }
    );
  }

  const customer = await Customer.findOne({
    _id: body.customer,
    ...(await customerScopeFilter(user)),
  });
  if (!customer) return NextResponse.json({ error: "Customer not found" }, { status: 404 });

  // Adding a record against someone else's customer is a write to that
  // customer's book, so it needs customers.edit_any.
  const notMine = await requireRecordOwnership(user, customer.owner, "customers.edit_any");
  if (notMine) return notMine;

  // An unrecognised status falls back to the schema default rather than
  // failing the write: the status is a secondary field on a form whose point
  // is the order, and rejecting the whole project over it would lose the
  // amount and the customer along with it.
  const status = (PROJECT_STATUSES as readonly string[]).includes(body.status)
    ? body.status
    : undefined;

  const project = await Project.create({
    customer: customer._id,
    type: body.type,
    material: body.material || null,
    amount: body.amount,
    ...(status ? { status } : {}),
    completedDate: status === "Completed" ? new Date() : null,
    projectDate: body.projectDate,
    notes: body.notes,
    createdBy: user.id,
  });

  return NextResponse.json({ project }, { status: 201 });
}
