import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { getSessionUser } from "@/lib/session";
import { DEFAULT_EMAIL_PREFERENCES } from "@/lib/emailPreferences";

/** Current user's own profile + security/preference state. */
export async function GET() {
  const sessionUser = await getSessionUser();
  if (!sessionUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();
  const user = await User.findById(
    sessionUser.id,
    "name email role twoFactorEnabled emailPreferences"
  ).lean();
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({
    profile: {
      name: user.name,
      email: user.email,
      role: user.role,
      twoFactorEnabled: !!user.twoFactorEnabled,
      // Users created before this field existed have no object stored.
      emailPreferences: { ...DEFAULT_EMAIL_PREFERENCES, ...(user.emailPreferences ?? {}) },
    },
  });
}

export async function PATCH(request: NextRequest) {
  const sessionUser = await getSessionUser();
  if (!sessionUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const name = typeof body.name === "string" ? body.name.trim() : "";

  if (!name) {
    return NextResponse.json({ error: "Display name is required" }, { status: 400 });
  }
  if (name.length > 80) {
    return NextResponse.json(
      { error: "Display name must be 80 characters or fewer" },
      { status: 400 }
    );
  }

  await connectDB();
  // Only the display name is editable — email is the login identifier and
  // role is an admin-controlled field, so neither is accepted here.
  const user = await User.findByIdAndUpdate(
    sessionUser.id,
    { name },
    { new: true, projection: "name email role" }
  );
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({
    profile: { name: user.name, email: user.email, role: user.role },
  });
}
