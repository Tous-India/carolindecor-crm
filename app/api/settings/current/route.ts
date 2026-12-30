import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { getClientSettings } from "@/lib/settings.server";

/** The lists and settings the forms use. For everyone signed in: they need the lists to fill in a form. */
export async function GET() {
  if (!(await getSessionUser())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await getClientSettings());
}
