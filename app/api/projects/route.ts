import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { getSettings } from "@/lib/settings.server";
import { Project } from "@/models/Project";
import { Customer } from "@/models/Customer";
import {
  getSessionUser,
  ownedCustomerFilter,
  customerScopeFilter,
  requireRecordOwnership,
} from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { PAYMENT_STAGES, PROJECT_STATUSES } from "@/lib/constants";
import { parseProjectFields } from "@/lib/projectFields";
import { todayInIndia } from "@/lib/payments";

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
      select: "name phone owner",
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

  const body = await request.json().catch(() => ({}));

  // An unrecognised status falls back to the schema default rather than
  // failing the write: the status is a secondary field on a form whose point
  // is the order, and rejecting the whole project over it would lose the
  // amount and the customer along with it.
  if (!(PROJECT_STATUSES as readonly string[]).includes(body.status)) delete body.status;

  const { lists, business } = await getSettings();
  const parsed = parseProjectFields(body, lists);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { completedDate, ...fields } = parsed.value;
  if (!mongoose.isValidObjectId(body.customer) || !fields.type || !fields.amount || !fields.projectDate) {
    return NextResponse.json(
      { error: "Customer, type, contract value and order date are required." },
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

  const project = await Project.create({
    customer: customer._id,
    ...fields,
    // Saved on the project even when nobody typed a schedule, so changing the
    // default later never moves this project's stages.
    stagePlan:
      fields.stagePlan ??
      PAYMENT_STAGES.map((stage) => ({ stage, percent: business.stagePercents[stage], dueDate: null })),
    completedDate: fields.status === "Completed" ? (completedDate ?? todayInIndia()) : null,
    createdBy: user.id,
  });

  return NextResponse.json({ project }, { status: 201 });
}
