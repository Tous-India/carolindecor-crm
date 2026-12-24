import { NextResponse } from "next/server";
import type { QueryFilter } from "mongoose";
import { connectDB } from "@/lib/db";
import { Lead, type LeadDoc } from "@/models/Lead";
import { getSessionUser, leadScopeFilter } from "@/lib/session";
import { ONLY_SPAM } from "@/lib/spamFilter";

/**
 * How many leads in this user's scope are in the Spam view.
 *
 * Shown on the Spam tab so wrongly flagged enquiries get noticed — a spam
 * folder nobody opens is the same as deleting. Website spam arrives
 * unassigned, so this is zero for anyone without leads.view_all.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();
  const count = await Lead.countDocuments({
    ...(await leadScopeFilter(user)),
    ...ONLY_SPAM,
  } as QueryFilter<LeadDoc>);

  return NextResponse.json({ count });
}
