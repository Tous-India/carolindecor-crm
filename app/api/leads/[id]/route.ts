import { UNASSIGNED_LABEL } from "@/lib/constants";
import { NextRequest, NextResponse } from "next/server";
import { parseClientType } from "@/lib/clientType";
import { hasPhone, parseLeadSource, moneyChangeNotes, parsePastDay, parseSiteFields } from "@/lib/recordFields";
import { connectDB } from "@/lib/db";
import { parseInterestedIn } from "@/lib/lists";
import { getLists } from "@/lib/settings.server";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import { getSessionUser, leadScopeFilter, requireRecordOwnership } from "@/lib/session";
import { hasPermission, requirePermission } from "@/lib/permissions.server";
import { createNotification } from "@/lib/notifications";
import { formatDateUTC } from "@/lib/formatDate";
import { User } from "@/models/User";
import { findDuplicatesForUser, resolveDuplicateOf } from "@/lib/duplicates.server";
import { normalisePhone } from "@/lib/phone";
import { checkStageChange, stageChangeText, stageTimestamps } from "@/lib/leadStage";
import { recordDeletions } from "@/lib/audit";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  await connectDB();

  const lead = await Lead.findOne({ _id: id, ...(await leadScopeFilter(user)) }).populate(
    "owner",
    "name email"
  );
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Resolved through this viewer's scope — a duplicate owned by someone else
  // is reported as existing, with no name or link.
  const [duplicate, customer] = await Promise.all([
    resolveDuplicateOf(user, lead.duplicateOf),
    Customer.findOne({ convertedFromLead: lead._id }, "_id").lean(),
  ]);

  return NextResponse.json({
    lead: {
      ...lead.toObject(),
      duplicate,
      // Same field the list carries, so the detail view offers "View linked
      // customer" rather than "Convert" on a lead that's already converted.
      convertedCustomerId: customer ? String(customer._id) : null,
    },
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

  const lead = await Lead.findOne({ _id: id, ...(await leadScopeFilter(user)) });
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Being able to SEE this lead (leads.view_all) doesn't mean being able to
  // change it. Editing someone else's lead needs leads.edit_any.
  const notMine = await requireRecordOwnership(user, lead.owner, "leads.edit_any");
  if (notMine) return notMine;

  const body = await request.json();

  // "Select" arrives as "" and means "no client type": assigning undefined
  // below clears the field. A value outside the list is a 400, not a 500.
  if ("clientType" in body) {
    const clientType = parseClientType(body.clientType);
    if (!clientType.ok) {
      return NextResponse.json({ error: clientType.error }, { status: 400 });
    }
    body.clientType = clientType.value;
  }

  // The edit form must give a mobile, even for an imported lead without one.
  // Stage, follow-up and note changes don't send the field.
  if ("phone" in body && !hasPhone(body.phone)) {
    return NextResponse.json({ error: "Enter a mobile number." }, { status: 400 });
  }

  const lists = await getLists();
  if ("source" in body) {
    const source = parseLeadSource(body.source, lists, { stored: lead.source, isEdit: true });
    if (!source.ok) return NextResponse.json({ error: source.error }, { status: 400 });
    body.source = source.value;
  }

  if ("interestedIn" in body) {
    const interested = parseInterestedIn(body.interestedIn, lists, { stored: lead.interestedIn });
    if (!interested.ok) return NextResponse.json({ error: interested.error }, { status: 400 });
    body.interestedIn = interested.value;
  }

  const site = parseSiteFields(body, lists, lead);
  if (!site.ok) return NextResponse.json({ error: site.error }, { status: 400 });

  const dates: { enquiryDate?: Date | null; lastContactedAt?: Date | null } = {};
  for (const [key, label] of [
    ["enquiryDate", "Enquiry date"],
    ["lastContactedAt", "Last contacted date"],
  ] as const) {
    if (!(key in body)) continue;
    const parsed = parsePastDay(body[key], label);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    // The form sends the day back on every save. The same day again must not
    // wipe the time a logged call recorded.
    const stored = lead[key] ? lead[key].toISOString().slice(0, 10) : null;
    if ((parsed.value?.toISOString().slice(0, 10) ?? null) !== stored) dates[key] = parsed.value;
  }

  // Changing the stage never creates a Customer: that is only ever the
  // explicit Convert action. The link is needed here because a converted
  // lead counts as Won whatever its stage says.
  const existing = await Customer.findOne({ convertedFromLead: lead._id }, "_id");

  const stageCheck = checkStageChange({
    previous: lead.stage,
    next: "stage" in body ? body.stage : (lead.stage ?? "New"),
    given: body,
    stored: { lostReason: lead.lostReason, finalDealValue: lead.finalDealValue },
    isConverted: !!existing,
    lists,
  });
  if (!stageCheck.ok) {
    return NextResponse.json({ error: stageCheck.error, needs: stageCheck.needs }, { status: 400 });
  }

  // Only when the number actually changes. The form always sends `phone`,
  // and re-warning about the same match on every save would teach people to
  // click through the warning without reading it.
  //
  // The lead's own customer shares its number by construction, so it is
  // excluded along with the lead itself.
  const phoneChanged =
    "phone" in body &&
    normalisePhone(body.phone) !== (lead.phoneNormalized ?? normalisePhone(lead.phone));
  if (phoneChanged && !body.allowDuplicate) {
    const linked = await Customer.find({ convertedFromLead: lead._id }, "_id").lean();
    const duplicates = await findDuplicatesForUser(user, body.phone, {
      leadIds: [lead._id],
      customerIds: linked.map((c) => c._id),
    });
    if (duplicates.length) {
      return NextResponse.json(
        { error: "This mobile number is already in the CRM.", duplicates },
        { status: 409 }
      );
    }
  }

  const allowedFields = [
    "name",
    "phone",
    "email",
    "clientType",
    "interestedIn",
    "source",
    "stage",
    "estimatedBudget",
    "isHot",
    "nextFollowUpDate",
    "tags",
  ] as const;

  const previousStage = lead.stage;
  const previousIsHot = !!lead.isHot;
  const previousFollowUp = lead.nextFollowUpDate
    ? new Date(lead.nextFollowUpDate).toISOString().slice(0, 10)
    : null;

  for (const field of allowedFields) {
    if (field in body) {
      // @ts-expect-error dynamic field assignment across a known-safe allowlist
      lead[field] = body[field];
    }
  }

  const previousMoney = { quotationValue: lead.quotationValue, finalDealValue: lead.finalDealValue };
  const previousLost = { reason: lead.lostReason, note: lead.lostNote };
  Object.assign(lead, site.value, dates, stageCheck.set);

  // null, not "null". An unassigned lead has no owner, and String(null) gives
  // the literal string "null", which Mongoose then tries to cast to an
  // ObjectId in the findById below — a 500 on exactly the record the picker
  // exists to fix.
  const previousOwner = lead.owner ? String(lead.owner) : null;
  let reassignedTo: string | null = null;

  if ("owner" in body && (await hasPermission(user, "team.reassign"))) {
    lead.owner = body.owner;
    if (String(lead.owner) !== String(previousOwner)) reassignedTo = String(lead.owner);
  }


  // The reassignment gets its own trail. The notification tells the new owner
  // it happened; the record itself has to say so too, or a lead quietly
  // changing hands leaves nothing behind on the record to explain it.
  if (reassignedTo) {
    const [from, to] = await Promise.all([
      previousOwner ? User.findById(previousOwner, "name").lean() : null,
      User.findById(reassignedTo, "name").lean(),
    ]);
    lead.activityLog.push({
      type: "note",
      text: `Owner changed from ${from?.name ?? (previousOwner ? "someone" : UNASSIGNED_LABEL)} to ${to?.name ?? "someone"}`,
      date: new Date(),
      by: user.id,
    });
  }

  if (body.stage && body.stage !== previousStage) {
    lead.activityLog.push({
      type: "stage_change",
      text: stageChangeText(previousStage, body.stage),
      date: new Date(),
      by: user.id,
    });
  }

  for (const text of moneyChangeNotes(previousMoney, lead)) {
    lead.activityLog.push({ type: "note", text, date: new Date(), by: user.id });
  }
  const { lostReason, lostNote } = stageCheck.set;
  if (
    lostReason &&
    (previousStage !== "Lost" ||
      lostReason !== previousLost.reason ||
      (lostNote || "") !== (previousLost.note || ""))
  ) {
    lead.activityLog.push({
      type: "note",
      text: `Lost reason: ${lostReason}${lostNote ? ` — ${lostNote}` : ""}`,
      date: new Date(),
      by: user.id,
    });
  }

  if ("isHot" in body && !!lead.isHot !== previousIsHot) {
    lead.activityLog.push({
      type: "note",
      text: lead.isHot ? "Marked as hot" : "Unmarked as hot",
      date: new Date(),
      by: user.id,
    });
  }

  // The follow-up date is now editable inline from the table, so a change
  // needs its own trail — otherwise a date could move with nothing to show
  // who moved it or when.
  if ("nextFollowUpDate" in body) {
    const nextFollowUp = lead.nextFollowUpDate
      ? new Date(lead.nextFollowUpDate).toISOString().slice(0, 10)
      : null;
    if (nextFollowUp !== previousFollowUp) {
      // ISO above is for comparing; the sentence a user reads is DD/MM/YYYY.
      const describe = (value: string | null) => (value ? formatDateUTC(value) : "none");
      lead.activityLog.push({
        type: "note",
        text: `Follow-up date changed from ${describe(previousFollowUp)} to ${describe(nextFollowUp)}`,
        date: new Date(),
        by: user.id,
      });
    }
  }


  // The UI needs an earlier conversion to render "view linked customer"
  // instead of "convert".
  const conversion = existing ? { customerId: String(existing._id), created: false } : null;

  // lostAt / wonAt follow the stage — see lib/leadStage. A converted lead
  // keeps its win date even if its stage is edited afterwards.
  const { lostAt, wonAt } = stageTimestamps({
    previous: previousStage,
    next: lead.stage ?? "New",
    current: { lostAt: lead.lostAt, wonAt: lead.wonAt },
    isConverted: !!existing,
  });
  lead.lostAt = lostAt;
  lead.wonAt = wonAt;

  await lead.save();

  // Send the owner back populated. The list merges this response straight
  // into its row, and a bare ObjectId there leaves the Owner cell with no
  // name to render — the reassignment lands in the database but the cell
  // goes blank until a refetch.
  await lead.populate("owner", "name email");

  // Notify after the write lands, so a failed save never produces a
  // notification about a change that didn't happen.
  if (reassignedTo) {
    await createNotification({
      recipient: reassignedTo,
      type: "lead_reassigned",
      title: "Lead reassigned to you",
      body: `${lead.name} is now assigned to you.`,
      link: `/leads?lead=${lead._id}`,
      createdBy: user.id,
    });
  }

  return NextResponse.json({
    lead: { ...lead.toObject(), convertedCustomerId: conversion?.customerId ?? null },
    convertedCustomerId: conversion?.customerId ?? null,
    customerCreated: conversion?.created ?? false,
  });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // This route previously had no role check at all — the scope filter alone
  // let anyone delete a lead they owned, even though the UI hid the button.
  const denied = await requirePermission(user, "leads.delete");
  if (denied) return denied;

  const { id } = await params;
  await connectDB();

  const lead = await Lead.findOne(
    { _id: id, ...(await leadScopeFilter(user)) },
    "owner name phone stage"
  );
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const notMine = await requireRecordOwnership(user, lead.owner, "leads.edit_any");
  if (notMine) return notMine;

  // Written first: if the trail can't be recorded, the delete doesn't happen.
  await recordDeletions({
    kind: "lead",
    actor: { id: user.id, email: user.email },
    records: [{ id: lead._id, label: lead.name, detail: `Stage: ${lead.stage}` }],
  });
  await Lead.deleteOne({ _id: lead._id });

  return NextResponse.json({ ok: true });
}
