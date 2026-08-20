import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { sendPasswordResetEmail } from "@/lib/email";

const GENERIC_MESSAGE = "If an account with that email exists, we've sent a reset link.";

export async function POST(request: NextRequest) {
  const body = await request.json();
  const email = (body.email ?? "").toLowerCase().trim();

  if (!email) {
    return NextResponse.json({ error: "Email is required" }, { status: 400 });
  }

  await connectDB();
  const user = await User.findOne({ email });

  if (user) {
    const token = crypto.randomBytes(32).toString("hex");
    user.resetToken = token;
    user.resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000);
    await user.save();

    const baseUrl = process.env.NEXTAUTH_URL ?? request.nextUrl.origin;
    const resetLink = `${baseUrl}/reset-password/${token}`;
    await sendPasswordResetEmail(user.email, resetLink);
  }

  return NextResponse.json({ message: GENERIC_MESSAGE });
}
