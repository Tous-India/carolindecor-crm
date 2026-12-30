import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Lead } from "@/models/Lead";
import { getSessionUser, leadScopeFilter, requireRecordOwnership } from "@/lib/session";
import { MAX_ENTRY_LENGTH } from "@/lib/activityEntries";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  await connectDB();

  const lead = await Lead.findOne({ _id: id, ...(await leadScopeFilter(user)) });
  if (!lead) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Logging activity writes to the record, so it follows the same ownership
  // rule as any other edit — no separate permission key.
  const notMine = await requireRecordOwnership(user, lead.owner, "leads.edit_any");
  if (notMine) return notMine;

  const body = await request.json();

  // Only what a person writes. Stage changes come from the edit route and
  // calls from /calls; accepting them here would let anyone forge history.
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!["note", "email"].includes(body.type) || !text) {
    return NextResponse.json({ error: "Invalid activity" }, { status: 400 });
  }
  if (text.length > MAX_ENTRY_LENGTH) {
    return NextResponse.json({ error: `This is too long (${MAX_ENTRY_LENGTH} characters at most).` }, { status: 400 });
  }

  lead.activityLog.push({
    type: body.type,
    text,
    manual: true,
    date: new Date(),
    by: user.id,
  });

  await lead.save();

  return NextResponse.json({ lead });
}
