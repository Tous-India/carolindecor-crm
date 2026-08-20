import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { getSessionUser } from "@/lib/session";

export async function POST(request: NextRequest) {
  const sessionUser = await getSessionUser();
  if (!sessionUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const newPassword: string = body.password ?? "";
  const currentPassword: string = body.currentPassword ?? "";

  if (newPassword.length < 8) {
    return NextResponse.json(
      { error: "Password must be at least 8 characters" },
      { status: 400 }
    );
  }

  await connectDB();
  const user = await User.findById(sessionUser.id);
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Two contexts share this endpoint:
  //  - Forced change (mustChangePassword): the user just authenticated with
  //    their temp password to get here, and /change-password doesn't collect
  //    a current password — so don't require one, or they'd be locked out.
  //  - Voluntary change from Settings: require the current password so a
  //    hijacked session can't silently change the credential.
  if (!user.mustChangePassword) {
    if (!currentPassword) {
      return NextResponse.json(
        { error: "Your current password is required" },
        { status: 400 }
      );
    }
    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) {
      return NextResponse.json({ error: "Current password is incorrect" }, { status: 400 });
    }
    if (currentPassword === newPassword) {
      return NextResponse.json(
        { error: "New password must be different from your current password" },
        { status: 400 }
      );
    }
  }

  user.passwordHash = await bcrypt.hash(newPassword, 10);
  user.mustChangePassword = false;
  user.status = "active";
  await user.save();

  return NextResponse.json({ ok: true });
}
