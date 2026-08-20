import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Customer } from "@/models/Customer";
import { getSessionUser, customerScopeFilter, requireRecordOwnership } from "@/lib/session";
import { ACTIVITY_TYPES } from "@/lib/constants";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  await connectDB();

  const customer = await Customer.findOne({ _id: id, ...(await customerScopeFilter(user)) });
  if (!customer) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const notMine = await requireRecordOwnership(user, customer.owner, "customers.edit_any");
  if (notMine) return notMine;

  const body = await request.json();

  if (!ACTIVITY_TYPES.includes(body.type) || !body.text) {
    return NextResponse.json({ error: "Invalid activity" }, { status: 400 });
  }

  customer.activityLog.push({
    type: body.type,
    text: body.text,
    date: new Date(),
    by: user.id,
  });

  await customer.save();

  return NextResponse.json({ customer });
}
