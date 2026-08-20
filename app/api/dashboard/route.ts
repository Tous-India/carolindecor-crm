import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import { Project } from "@/models/Project";
import { ServiceRequest } from "@/models/ServiceRequest";
import {
  getSessionUser,
  leadScopeFilter,
  customerScopeFilter,
  ownedCustomerFilter,
} from "@/lib/session";
import { startOfToday } from "@/lib/followupDates";
import { FILTERABLE_STAGES } from "@/lib/constants";
import { excludeConverted } from "@/lib/convertedLeads";
import { hasPermission } from "@/lib/permissions.server";

const RECENT_ACTIVITY_LIMIT = 10;
const FOLLOWUPS_LIMIT = 10;
const MONTHS_BACK = 6;

/** First-of-month UTC keys for the last N months, oldest first. */
function recentMonths(count: number) {
  const now = new Date();
  const months: { key: string; label: string; start: Date; end: Date }[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const start = new Date(Date.UTC(now.getFullYear(), now.getMonth() - i, 1));
    const end = new Date(Date.UTC(now.getFullYear(), now.getMonth() - i + 1, 1));
    months.push({
      key: `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, "0")}`,
      label: start.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
      start,
      end,
    });
  }
  return months;
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();

  const leadFilter = await leadScopeFilter(user);
  const custFilter = await customerScopeFilter(user);

  // Unassigned records are, by construction, outside every scoped user's
  // reach — so the count is gated on the permission rather than the filter.
  const canSeeUnassigned = await hasPermission(user, "leads.view_all");

/**
   * Two kinds of lead metric, split by whether they mirror a list.
   *
   * Converted leads are hidden from All Leads and Follow-ups now — the test
   * being the customer link, not the stage. So anything the user could read
   * off one of those pages has to agree with it, or the card says 50 and the
   * list shows 45 with nothing to explain the gap:
   *
   *  - Total Leads, Hot Leads, Leads by Stage, Follow-ups Due Today (and the
   *    due list beneath it) use activeLeadFilter, which excludes converted.
   *
   * The rest measure acquisition, not the working list, and a lead that
   * converted was still acquired — excluding it would make the number shrink
   * as leads succeed, which is exactly backwards:
   *
   *  - Leads This Month and Leads by Source keep counting every lead. For
   *    source in particular the converted ones are the most informative:
   *    they are the channel's successes.
   *
   * Won and Lost stay counted throughout. Won is a label; it is conversion,
   * not the stage, that removes a lead from the working list.
   */
  const activeLeadFilter = await excludeConverted(leadFilter);
  // Projects/ServiceRequests inherit ownership from their Customer.
  const relatedFilter = await ownedCustomerFilter(user);

  const today = startOfToday();
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const months = recentMonths(MONTHS_BACK);
  const projectsSince = months[0].start;

  const [
    totalLeads,
    hotLeads,
    leadsThisMonth,
    totalCustomers,
    projectValueAgg,
    followUpsDueCount,
    openServiceRequests,
    stageAgg,
    sourceAgg,
    projectsByMonthAgg,
    followUpsDue,
    leadActivity,
    customerActivity,
    unassignedLeads,
    unassignedCustomers,
  ] = await Promise.all([
    Lead.countDocuments(activeLeadFilter),
    // Hot follows Total Leads.
    Lead.countDocuments({ ...activeLeadFilter, isHot: true }),
    Lead.countDocuments({ ...leadFilter, createdAt: { $gte: monthStart } }),
    Customer.countDocuments(custFilter),

    Project.aggregate([
      { $match: relatedFilter },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),

    Lead.countDocuments({
      ...activeLeadFilter,
      nextFollowUpDate: { $ne: null, $lte: today },
    }),

    ServiceRequest.countDocuments({
      ...relatedFilter,
      status: { $in: ["Open", "In Progress"] },
    }),

    Lead.aggregate([
      { $match: activeLeadFilter },
      { $group: { _id: "$stage", count: { $sum: 1 } } },
    ]),

    Lead.aggregate([
      { $match: leadFilter },
      { $group: { _id: "$source", count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),

    Project.aggregate([
      { $match: { ...relatedFilter, projectDate: { $gte: projectsSince } } },
      {
        $group: {
          _id: {
            y: { $year: "$projectDate" },
            m: { $month: "$projectDate" },
          },
          total: { $sum: "$amount" },
        },
      },
    ]),

    Lead.find(
      { ...activeLeadFilter, nextFollowUpDate: { $ne: null, $lte: today } },
      "name phone stage nextFollowUpDate"
    )
      .sort({ nextFollowUpDate: 1 })
      .limit(FOLLOWUPS_LIMIT)
      .lean(),

    // Unwind activity logs so the DB does the sorting/limiting rather than
    // pulling every lead and its full history into memory.
    Lead.aggregate([
      { $match: leadFilter },
      { $unwind: "$activityLog" },
      { $sort: { "activityLog.date": -1 } },
      { $limit: RECENT_ACTIVITY_LIMIT },
      {
        $project: {
          recordId: "$_id",
          recordName: "$name",
          text: "$activityLog.text",
          type: "$activityLog.type",
          date: "$activityLog.date",
          by: "$activityLog.by",
        },
      },
    ]),

    Customer.aggregate([
      { $match: custFilter },
      { $unwind: "$activityLog" },
      { $sort: { "activityLog.date": -1 } },
      { $limit: RECENT_ACTIVITY_LIMIT },
      {
        $project: {
          recordId: "$_id",
          recordName: "$name",
          text: "$activityLog.text",
          type: "$activityLog.type",
          date: "$activityLog.date",
          by: "$activityLog.by",
        },
      },
    ]),

    // Records orphaned by a team removal. Last two, matching the tail of the
    // destructuring above.
    //
    // NOT scoped by activeLeadFilter/custFilter: those pin owner to the
    // current user for anyone without view_all, and an unassigned record
    // matches no user — so scoping would always return 0. The response
    // withholds these from callers lacking view_all instead, which is the
    // only audience that can act on them anyway.
    Lead.countDocuments({ ...(await excludeConverted({})), owner: null }),
    Customer.countDocuments({ owner: null }),
  ]);

  // Merge the two activity streams, then re-sort/trim across both.
  const mergedActivity = [
    ...leadActivity.map((a) => ({ ...a, recordKind: "lead" as const })),
    ...customerActivity.map((a) => ({ ...a, recordKind: "customer" as const })),
  ]
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, RECENT_ACTIVITY_LIMIT);

  // Resolve actor names in one query rather than per-entry.
  const actorIds = [...new Set(mergedActivity.map((a) => String(a.by)).filter(Boolean))];
  const { User } = await import("@/models/User");
  const actors = actorIds.length
    ? await User.find({ _id: { $in: actorIds } }, "name").lean()
    : [];
  const actorNames = new Map(actors.map((u) => [String(u._id), u.name]));

  const stageCounts = new Map(stageAgg.map((s) => [s._id as string, s.count as number]));
  const monthTotals = new Map(
    projectsByMonthAgg.map((m) => [
      `${m._id.y}-${String(m._id.m).padStart(2, "0")}`,
      m.total as number,
    ])
  );

  return NextResponse.json({
    metrics: {
      totalLeads,
      hotLeads,
      leadsThisMonth,
      totalCustomers,
      totalProjectValue: projectValueAgg[0]?.total ?? 0,
      followUpsDueToday: followUpsDueCount,
      openServiceRequests,
      // null rather than 0 for callers without leads.view_all — the card is
      // hidden entirely for them, and 0 would read as "nothing to do" to
      // someone who simply isn't allowed to see it.
      unassignedLeads: canSeeUnassigned ? unassignedLeads : null,
      unassignedCustomers: canSeeUnassigned ? unassignedCustomers : null,
    },
    // Always emit every stage so the chart axis is stable even at zero.
    // FILTERABLE_STAGES is now every stage, so Won and Lost get bars too —
    // they're counted in the aggregate above, so omitting them would make the
    // bars disagree with Total Leads.
    leadsByStage: FILTERABLE_STAGES.map((stage) => ({
      stage,
      count: stageCounts.get(stage) ?? 0,
    })),
    leadsBySource: sourceAgg
      .filter((s) => s._id)
      .map((s) => ({ source: s._id as string, count: s.count as number })),
    projectsByMonth: months.map((m) => ({
      month: m.label,
      total: monthTotals.get(m.key) ?? 0,
    })),
    followUpsDue: followUpsDue.map((l) => ({
      _id: String(l._id),
      name: l.name,
      phone: l.phone,
      stage: l.stage,
      nextFollowUpDate: l.nextFollowUpDate,
    })),
    recentActivity: mergedActivity.map((a) => ({
      recordKind: a.recordKind,
      recordId: String(a.recordId),
      recordName: a.recordName,
      text: a.text,
      type: a.type,
      date: a.date,
      by: actorNames.get(String(a.by)) ?? null,
    })),
  });
}
