import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { getSessionUser } from "@/lib/session";
import { buildOtpAuthUri, createSecret } from "@/lib/twoFactor";

/**
 * Begins 2FA setup: generates (and stores) a fresh secret, returning the
 * QR code and manual key. The secret is inert until /enable confirms it
 * with a valid code, so an abandoned setup leaves 2FA off.
 */
export async function POST() {
  const sessionUser = await getSessionUser();
  if (!sessionUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();
  const user = await User.findById(sessionUser.id);
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (user.twoFactorEnabled) {
    return NextResponse.json(
      { error: "Two-factor authentication is already enabled." },
      { status: 400 }
    );
  }

  const secret = createSecret();
  user.twoFactorSecret = secret;
  await user.save();

  const uri = buildOtpAuthUri(secret, user.email);
  const qrDataUrl = await QRCode.toDataURL(uri, { margin: 1, width: 240 });

  return NextResponse.json({ secret, qrDataUrl });
}
