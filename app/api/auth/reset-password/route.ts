import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";

export async function POST(request: NextRequest) {
  const body = await request.json();
  const token: string = body.token ?? "";
  const password: string = body.password ?? "";

  if (!token || password.length < 8) {
    return NextResponse.json(
      { error: "A valid token and a password of at least 8 characters are required" },
      { status: 400 }
    );
  }

  await connectDB();
  const user = await User.findOne({
    resetToken: token,
    resetTokenExpiry: { $gt: new Date() },
  });

  if (!user) {
    return NextResponse.json({ error: "This reset link is invalid or has expired" }, { status: 400 });
  }

  user.passwordHash = await bcrypt.hash(password, 10);
  user.mustChangePassword = false;
  user.status = "active";
  user.resetToken = undefined;
  user.resetTokenExpiry = undefined;
  await user.save();

  return NextResponse.json({ ok: true });
}
