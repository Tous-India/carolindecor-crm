import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import { getSessionUser, leadScopeFilter, requireRecordOwnership } from "@/lib/session";
import { adminIds, createNotifications } from "@/lib/notifications";
import { SPAM_REASON_LABELS, type SpamReason } from "@/lib/constants";

/**
 * "Mark as spam" and "Not spam".
 *
 * Body: `{ spam: boolean }`. Needs the same write access as editing the lead:
 * its owner, or leads.edit_any. Website enquiries arrive unassigned, so in
 * practice that means a manager or admin — the people who can see them.
 *
 * Both directions are written to the lead's timeline, with the reasons that
 * were cleared, so a lead that went in and out of the Spam view shows why.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const body = await request.json().catch(() => ({}));
  if (typeof body.spam !== "boolean") {
    return NextResponse.json({ error: "spam must be true or false" }, { status: 400 });
  }

  await connectDB();

  const lead = await Lead.findOne({ _id: id, ...(await leadScopeFilter(user)) });
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const notMine = await requireRecordOwnership(user, lead.owner, "leads.edit_any");
  if (notMine) return notMine;

  if (body.spam === !!lead.isSpam) {
    return NextResponse.json({ lead }, { status: 200 });
  }

  if (body.spam) {
    // A customer is not spam. Converting was a deliberate act on a vetted
    // lead; hiding it now would leave a customer whose lead has vanished.
    const converted = await Customer.exists({ convertedFromLead: lead._id });
    if (converted) {
      return NextResponse.json(
        { error: "This lead has been converted to a customer and can't be marked as spam." },
        { status: 409 }
      );
    }
    lead.isSpam = true;
    if (!lead.spamReasons.includes("manual")) lead.spamReasons.push("manual");
    lead.activityLog.push({ type: "note", text: "Marked as spam", date: new Date(), by: user.id });
  } else {
    const cleared = (lead.spamReasons as SpamReason[])
      .map((r) => SPAM_REASON_LABELS[r] ?? r)
      .join(", ");
    lead.isSpam = false;
    lead.spamReasons = [];
    lead.activityLog.push({
      type: "note",
      text: cleared ? `Marked as not spam (was flagged: ${cleared})` : "Marked as not spam",
      date: new Date(),
      by: user.id,
    });
  }

  await lead.save();
  await lead.populate("owner", "name email");

  // A website enquiry that was flagged on arrival never notified anyone. If
  // it turns out to be real, tell the admins now — otherwise it re-enters the
  // list as an unassigned lead nobody knows about. Best-effort, after the
  // write, like the intake itself.
  if (!body.spam && lead.source === "Website" && !lead.owner) {
    try {
      await createNotifications(await adminIds(), {
        type: "lead_from_website",
        title: "Website enquiry restored from spam",
        body: lead.name,
        link: `/leads?lead=${lead._id}`,
        createdBy: user.id,
      });
    } catch (err) {
      console.error("[spam] lead restored but notifying failed:", err);
    }
  }

  return NextResponse.json({ lead });
}
