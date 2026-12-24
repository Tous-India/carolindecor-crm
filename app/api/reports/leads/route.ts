import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { User } from "@/models/User";
import { getSessionUser, leadScopeFilter } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { loadLeadMetrics } from "@/lib/leadMetrics.server";
import { NO_OWNER_KEY } from "@/lib/leadMetrics";
import { STAGES, UNASSIGNED_LABEL } from "@/lib/constants";

/**
 * Lead report figures.
 *
 * Counted on the server, by the same function as the Dashboard, so the two
 * agree. Reports used to reuse the All Leads list, which hides Won and
 * converted leads — so it could never show a win, and its conversion rate was
 * always 0%.
 *
 * Needs reports.view. Breadth follows leads.view_all like everywhere else:
 * without it, the report covers the member's own leads only.
 */
export async function GET() {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "reports.view");
  if (denied) return denied;

  await connectDB();
  const metrics = await loadLeadMetrics(await leadScopeFilter(user!));

  const ownerIds = Object.keys(metrics.byOwner).filter((k) => k !== NO_OWNER_KEY);
  const owners = ownerIds.length ? await User.find({ _id: { $in: ownerIds } }, "name").lean() : [];
  const ownerNames = new Map(owners.map((o) => [String(o._id), o.name]));

  return NextResponse.json({
    totals: {
      all: metrics.all,
      open: metrics.open,
      won: metrics.won,
      lost: metrics.lost,
      conversionRate: metrics.conversionRate,
    },
    byStage: STAGES.map((stage) => ({ stage, count: metrics.byStage[stage] ?? 0 })),
    bySource: Object.entries(metrics.bySource)
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count),
    byOwner: Object.entries(metrics.byOwner)
      .map(([id, { all, won }]) => ({
        owner: id === NO_OWNER_KEY ? UNASSIGNED_LABEL : (ownerNames.get(id) ?? "Removed member"),
        count: all,
        won,
      }))
      .sort((a, b) => b.count - a.count),
  });
}
