import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { getSessionUser } from "@/lib/session";
import {
  EMAIL_PREFERENCE_KEYS,
  DEFAULT_EMAIL_PREFERENCES,
  type EmailPreferenceKey,
} from "@/lib/emailPreferences";

export async function PATCH(request: NextRequest) {
  const sessionUser = await getSessionUser();
  if (!sessionUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const incoming = body.emailPreferences;

  if (!incoming || typeof incoming !== "object") {
    return NextResponse.json({ error: "emailPreferences object is required" }, { status: 400 });
  }

  await connectDB();
  const user = await User.findById(sessionUser.id, "emailPreferences");
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const current = {
    ...DEFAULT_EMAIL_PREFERENCES,
    ...((user.emailPreferences as Record<string, boolean> | undefined) ?? {}),
  };

  // Whitelist known keys and coerce to boolean — ignore anything else so a
  // malformed payload can't write arbitrary fields.
  for (const key of EMAIL_PREFERENCE_KEYS) {
    if (key in incoming) {
      current[key as EmailPreferenceKey] = !!incoming[key];
    }
  }

  user.set("emailPreferences", current);
  await user.save();

  return NextResponse.json({ emailPreferences: current });
}
