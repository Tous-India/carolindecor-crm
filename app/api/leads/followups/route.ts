import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { getBusinessSettings } from "@/lib/settings.server";
import { Lead } from "@/models/Lead";
import { getSessionUser, leadScopeFilter } from "@/lib/session";
import {
  FOLLOW_UP_WINDOWS,
  followUpRange,
  type FollowUpWindow,
} from "@/lib/followupDates";
import type { QueryFilter } from "mongoose";
import type { LeadDoc } from "@/models/Lead";
import { excludeConverted } from "@/lib/convertedLeads";
import { NOT_SPAM } from "@/lib/spamFilter";
import { lastTouched, NO_FOLLOW_UP_FILTER, stuckFilter } from "@/lib/attention";

function rangeToFilter(window: FollowUpWindow, stuckDays: number) {
  if (window === "nodate") return NO_FOLLOW_UP_FILTER;
  if (window === "stuck") return stuckFilter(stuckDays);
  const { gte, lt } = followUpRange(window);
  return {
    nextFollowUpDate: {
      $ne: null,
      ...(gte ? { $gte: gte } : {}),
      ...(lt ? { $lt: lt } : {}),
    },
    // The Hot tab filters by flag rather than by date range.
    ...(window === "hot" ? { isHot: true } : {}),
  };
}

/**
 * Follow-ups, filtered server-side by window.
 *
 * Filtering here rather than in the client keeps the tab counts honest — a
 * count derived from a client-side slice of an unfiltered list would drift
 * the moment the list is paginated or capped.
 *
 * Every stage is included, except under No date and Stuck, which are about
 * open leads only. Won leads used to be excluded because they had
 * become customers and left the pipeline; "Won" is now a label with no side
 * effects, so a Won lead with a follow-up date still has a follow-up worth
 * surfacing.
 */
export async function GET(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();

  const requested = request.nextUrl.searchParams.get("window");
  const window: FollowUpWindow = (FOLLOW_UP_WINDOWS as readonly string[]).includes(
    requested ?? ""
  )
    ? (requested as FollowUpWindow)
    : // Matches the page's initial state — see the comment there.
      "today";

  // You don't follow up with someone who is already a customer, so the
  // converted exclusion applies here too — and because the counts are built
  // from this same base, the tab numbers stay honest.
  const base = await excludeConverted({
    ...(await leadScopeFilter(user)),
    ...NOT_SPAM,
  });

  const { stuckDays } = await getBusinessSettings();
  const [leads, ...counts] = await Promise.all([
    Lead.find({ ...base, ...rangeToFilter(window, stuckDays) } as QueryFilter<LeadDoc>)
      // Hot first, then the page's own ordering within each group.
      .sort({ isHot: -1, nextFollowUpDate: 1 })
      .populate("owner", "name email")
      .lean(),
    ...FOLLOW_UP_WINDOWS.map((w) =>
      Lead.countDocuments({ ...base, ...rangeToFilter(w, stuckDays) } as QueryFilter<LeadDoc>)
    ),
  ]);

  // Stuck leads: the longest wait first, whichever of the two dates it runs from.
  if (window === "stuck") leads.sort((a, b) => (lastTouched(a) ?? 0) - (lastTouched(b) ?? 0));

  return NextResponse.json({
    window,
    leads,
    counts: Object.fromEntries(
      FOLLOW_UP_WINDOWS.map((w, i) => [w, counts[i] as number])
    ),
  });
}
