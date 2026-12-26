import { NextResponse } from "next/server";
import type { QueryFilter } from "mongoose";
import { connectDB } from "@/lib/db";
import { Lead, type LeadDoc } from "@/models/Lead";
import { getSessionUser, leadScopeFilter } from "@/lib/session";
import { excludeConverted } from "@/lib/convertedLeads";
import { NOT_SPAM } from "@/lib/spamFilter";

/**
 * Cards for the board: every stage, Won and Lost included, because dropping
 * a card there is half the point. Converted leads are left out as they are
 * everywhere else — they are customers now. Scope is the caller's own.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();
  const filter = await excludeConverted({ ...(await leadScopeFilter(user)), ...NOT_SPAM });
  const leads = await Lead.find(
    filter as QueryFilter<LeadDoc>,
    "name phone stage city cityOther sector sectorOther owner quotationValue finalDealValue nextFollowUpDate isHot createdAt updatedAt"
  )
    .sort({ isHot: -1, updatedAt: -1 })
    .populate("owner", "name email")
    .lean();
  return NextResponse.json({ leads });
}
