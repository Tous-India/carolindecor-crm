import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Notification } from "@/models/Notification";
import { getSessionUser } from "@/lib/session";

/**
 * Marks one notification read.
 *
 * `recipient` is part of the update filter rather than checked afterwards, so
 * another user's notification simply doesn't match — it 404s without ever
 * being loaded, and cannot be flipped.
 */
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  await connectDB();

  const body = await request.json().catch(() => ({}));
  // Defaults to marking read; `read: false` allows undoing it.
  const read = typeof body.read === "boolean" ? body.read : true;

  const notification = await Notification.findOneAndUpdate(
    { _id: id, recipient: user.id },
    { $set: { read } },
    { new: true }
  ).lean();

  if (!notification) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const unreadCount = await Notification.countDocuments({
    recipient: user.id,
    read: false,
  });

  return NextResponse.json({ notification, unreadCount });
}
