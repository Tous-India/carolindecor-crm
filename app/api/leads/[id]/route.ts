import { UNASSIGNED_LABEL } from "@/lib/constants";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import { getSessionUser, leadScopeFilter, requireRecordOwnership } from "@/lib/session";
import { hasPermission, requirePermission } from "@/lib/permissions.server";
import { createNotification } from "@/lib/notifications";
import { formatDateUTC } from "@/lib/formatDate";
import { User } from "@/models/User";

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

  return NextResponse.json({ lead });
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
      text: `Stage changed from ${previousStage} to ${body.stage}`,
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

  // Track when a lead entered the Lost stage — the 15-day document cleanup
  // measures from here. Cleared if it moves back out of Lost.
  if (lead.stage === "Lost" && !lead.lostAt) {
    lead.lostAt = new Date();
  } else if (lead.stage !== "Lost" && lead.lostAt) {
    lead.lostAt = null;
  }

  // Changing the stage has NO side effects. "Won" used to auto-create a
  // Customer from here; it doesn't any more. It is a label like every other
  // stage, and the explicit Convert action (POST /api/leads/[id]/convert) is
  // the only thing that creates a Customer.
  //
  // The lookup below stays: a lead may already be linked to a customer from
  // an earlier conversion, and the UI needs that to render the "view linked
  // customer" action instead of "convert".
  let conversion: { customerId: string; created: boolean } | null = null;
  const existing = await Customer.findOne({ convertedFromLead: lead._id }, "_id");
  if (existing) conversion = { customerId: String(existing._id), created: false };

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

  const lead = await Lead.findOne({ _id: id, ...(await leadScopeFilter(user)) }, "owner");
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const notMine = await requireRecordOwnership(user, lead.owner, "leads.edit_any");
  if (notMine) return notMine;

  await Lead.deleteOne({ _id: lead._id });

  return NextResponse.json({ ok: true });
}
