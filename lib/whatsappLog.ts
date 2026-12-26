import "server-only";
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import {
  customerScopeFilter,
  getSessionUser,
  leadScopeFilter,
  requireRecordOwnership,
} from "@/lib/session";
import { whatsappUrl, WHATSAPP_OPENED_TEXT } from "@/lib/whatsapp";

/**
 * Records that a WhatsApp chat was opened from a lead or customer. Same
 * access rule as logging a call: see it, and own it or hold edit_any.
 *
 * It claims nothing about a message being sent, so it does not count as
 * contact and does not touch updatedAt — otherwise opening a chat and closing
 * it again would take a neglected lead off the Stuck list.
 */
export async function handleWhatsAppLog(kind: "leads" | "customers", id: string) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await connectDB();

  const record =
    kind === "leads"
      ? await Lead.findOne({ _id: id, ...(await leadScopeFilter(user)) }, "owner phone").lean()
      : await Customer.findOne({ _id: id, ...(await customerScopeFilter(user)) }, "owner phone").lean();
  if (!record) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const notMine = await requireRecordOwnership(
    user,
    record.owner,
    kind === "leads" ? "leads.edit_any" : "customers.edit_any"
  );
  if (notMine) return notMine;

  if (!whatsappUrl(record.phone)) {
    return NextResponse.json({ error: "This isn't a valid Indian mobile number." }, { status: 400 });
  }

  const update = {
    $push: { activityLog: { type: "note", text: WHATSAPP_OPENED_TEXT, date: new Date(), by: user.id } },
  } as never;
  if (kind === "leads") await Lead.updateOne({ _id: record._id }, update, { timestamps: false });
  else await Customer.updateOne({ _id: record._id }, update, { timestamps: false });

  return NextResponse.json({ ok: true });
}
