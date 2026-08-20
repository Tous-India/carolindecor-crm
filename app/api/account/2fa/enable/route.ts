import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { getSessionUser } from "@/lib/session";
import { generateBackupCodes, hashBackupCodes, verifyTotp } from "@/lib/twoFactor";

/**
 * Confirms setup with a valid 6-digit code, then enables 2FA and issues
 * single-use backup codes. The plaintext codes are returned exactly once —
 * only hashes are stored.
 */
export async function POST(request: NextRequest) {
  const sessionUser = await getSessionUser();
  if (!sessionUser) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const token = typeof body.token === "string" ? body.token : "";

  await connectDB();
  const user = await User.findById(sessionUser.id);
  if (!user) return NextResponse.json({ error: "Not found" }, { status: 404 });

  if (user.twoFactorEnabled) {
    return NextResponse.json(
      { error: "Two-factor authentication is already enabled." },
      { status: 400 }
    );
  }
  if (!user.twoFactorSecret) {
    return NextResponse.json(
      { error: "Start setup again — no pending secret was found." },
      { status: 400 }
    );
  }
  if (!verifyTotp(token, user.twoFactorSecret)) {
    return NextResponse.json(
      { error: "That code isn't valid. Check your authenticator app and try again." },
      { status: 400 }
    );
  }

  const backupCodes = generateBackupCodes();
  user.twoFactorBackupCodes = await hashBackupCodes(backupCodes);
  user.twoFactorEnabled = true;
  await user.save();

  // Plaintext codes are shown once here and never retrievable again.
  return NextResponse.json({ ok: true, backupCodes });
}
