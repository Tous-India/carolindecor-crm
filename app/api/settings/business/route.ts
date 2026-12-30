import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/lib/db";
import { AuditLog } from "@/models/AuditLog";
import { Setting } from "@/models/Setting";
import { recordSettingsChange } from "@/lib/audit";
import { businessChanges, parseBusinessSettings, readSavedBusiness } from "@/lib/businessSettings";
import { getSessionUser } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { isStale, readSetting, StaleSetting, writeSetting } from "@/lib/settings.server";

/** The business settings and their recent changes. Fails rather than showing defaults as if saved. */
export async function GET() {
  const denied = await requirePermission(await getSessionUser(), "permissions.manage");
  if (denied) return denied;
  await connectDB();
  const saved = await readSetting("business");
  const changes = await AuditLog.find({ action: "business_settings_changed" }, "actorEmail detail createdAt")
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();
  return NextResponse.json({
    version: saved.version,
    settings: readSavedBusiness(saved.value),
    changes: changes.map((c) => ({ _id: String(c._id), by: c.actorEmail, detail: c.detail, at: c.createdAt })),
  });
}

export async function PUT(request: NextRequest) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "permissions.manage");
  if (denied) return denied;

  const body = await request.json().catch(() => ({}));
  const parsed = parseBusinessSettings(body.settings);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (!Number.isInteger(body.version)) {
    return NextResponse.json({ error: "Reload the page and try again." }, { status: 400 });
  }

  await connectDB();
  await Setting.init();
  try {
    return (await mongoose.connection.transaction(async (session) => {
      const saved = await readSetting("business", session);
      if (saved.version !== body.version) throw new StaleSetting();
      const changes = businessChanges(readSavedBusiness(saved.value), parsed.value);
      if (!changes.length) return NextResponse.json({ error: "Nothing was changed." }, { status: 400 });
      const id = await writeSetting(
        { key: "business", value: parsed.value, version: saved.version, userId: user!.id },
        session
      );
      await recordSettingsChange(
        { action: "business_settings_changed", actor: user!, setting: id, detail: `${changes.join(". ")}.` },
        session
      );
      return NextResponse.json({ version: saved.version + 1, settings: parsed.value });
    })) as NextResponse;
  } catch (err) {
    if (!isStale(err)) throw err;
    return NextResponse.json(
      { code: "STALE", error: "Someone else changed these settings. Reload to see the latest, then try again." },
      { status: 409 }
    );
  }
}
