import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Notification } from "@/models/Notification";
import { getSessionUser } from "@/lib/session";

/** Marks all of the signed-in user's unread notifications read. */
export async function POST() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();

  const result = await Notification.updateMany(
    { recipient: user.id, read: false },
    { $set: { read: true } }
  );

  return NextResponse.json({ ok: true, updated: result.modifiedCount, unreadCount: 0 });
}
