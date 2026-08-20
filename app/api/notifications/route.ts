import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Notification } from "@/models/Notification";
import { getSessionUser } from "@/lib/session";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

/**
 * The signed-in user's own notifications, newest first.
 *
 * Scoping is by `recipient: user.id` and is not overridable by any query
 * parameter — there is no way to read another user's notifications through
 * this route, for admins included.
 */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();

  const searchParams = request.nextUrl.searchParams;
  const limit = Math.min(
    Math.max(Number(searchParams.get("limit")) || DEFAULT_LIMIT, 1),
    MAX_LIMIT
  );
  const page = Math.max(Number(searchParams.get("page")) || 1, 1);
  const skip = (page - 1) * limit;

  const filter = { recipient: user.id };

  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("createdBy", "name")
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ ...filter, read: false }),
  ]);

  return NextResponse.json({
    notifications,
    unreadCount,
    page,
    limit,
    total,
    hasMore: skip + notifications.length < total,
  });
}
