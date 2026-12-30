import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { getLists } from "@/lib/settings.server";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import { getSessionUser, leadScopeFilter, requireRecordOwnership } from "@/lib/session";
import { convertLeadToCustomer } from "@/lib/convertLead";
import { requirePermission } from "@/lib/permissions.server";
import { checkStageChange, lastWonEntryDate, stageChangeText, stageTimestamps } from "@/lib/leadStage";
import { moneyChangeNotes } from "@/lib/recordFields";

const NO_MOBILE_TO_CONVERT = "Add a mobile number to this lead before converting it to a customer.";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // Conversion produces a Customer record, so it's gated on customers.create.
  const denied = await requirePermission(user, "customers.create");
  if (denied) return denied;

  const { id } = await params;
  await connectDB();

  const lead = await Lead.findOne({ _id: id, ...(await leadScopeFilter(user)) });
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Converting mutates the lead's stage, so it needs write access to it.
  const notMine = await requireRecordOwnership(user, lead.owner, "leads.edit_any");
  if (notMine) return notMine;

  // A spam enquiry has to be cleared with "Not spam" first. Converting it
  // straight from the Spam view would create a customer nobody vetted.
  if (lead.isSpam) {
    return NextResponse.json(
      { error: "This lead is marked as spam. Mark it as not spam before converting it." },
      { status: 409 }
    );
  }

  // Converting IS winning, so it follows the same rule as moving to Won and
  // can't be used to skip the deal value. Checked before anything is created:
  // a refused conversion must leave no customer behind. An already converted
  // lead skips it and gets the 409 below, which carries the customer's id.
  const body = await request.json().catch(() => ({}));
  const alreadyConverted = await Customer.exists({ convertedFromLead: lead._id });
  if (!alreadyConverted) {
    if (!lead.phone) {
      return NextResponse.json({ error: NO_MOBILE_TO_CONVERT }, { status: 400 });
    }
    const check = checkStageChange({
      previous: null,
      next: "Won",
      given: body && typeof body === "object" ? body : {},
      stored: { finalDealValue: lead.finalDealValue },
      lists: await getLists(),
    });
    if (!check.ok) {
      return NextResponse.json({ error: check.error, needs: check.needs }, { status: 400 });
    }
    if (check.set.finalDealValue !== undefined) {
      const before = { quotationValue: lead.quotationValue, finalDealValue: lead.finalDealValue };
      lead.finalDealValue = check.set.finalDealValue;
      for (const text of moneyChangeNotes(before, lead)) {
        lead.activityLog.push({ type: "note", text, date: new Date(), by: user.id });
      }
    }
  }

  const { customerId, created } = await convertLeadToCustomer(lead, user.id);

  if (!created) {
    return NextResponse.json(
      { error: "This lead has already been converted to a customer.", customerId },
      { status: 409 }
    );
  }

  const previousStage = lead.stage;
  if (previousStage !== "Won") {
    lead.stage = "Won";
    lead.activityLog.push({
      type: "stage_change",
      text: stageChangeText(previousStage, "Won"),
      date: new Date(),
      by: user.id,
    });
  }
  const { lostAt, wonAt } = stageTimestamps({
    previous: previousStage,
    next: "Won",
    current: { lostAt: lead.lostAt, wonAt: lead.wonAt },
    isConverted: true,
  });
  lead.lostAt = lostAt;
  // Already Won but missing a date (marked Won before dates were kept): take
  // it from the timeline, and only fall back to now if there is none.
  lead.wonAt = wonAt ?? lastWonEntryDate(lead.activityLog) ?? new Date();
  await lead.save();

  const customer = await Customer.findById(customerId);

  return NextResponse.json(
    { customer, lead: { ...lead.toObject(), convertedCustomerId: customerId } },
    { status: 201 }
  );
}
