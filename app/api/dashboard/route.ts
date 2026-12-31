import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { getBusinessSettings } from "@/lib/settings.server";
import type { QueryFilter } from "mongoose";
import { Lead, type LeadDoc } from "@/models/Lead";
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
import { loadLeadMetrics } from "@/lib/leadMetrics.server";
import { NOT_SPAM } from "@/lib/spamFilter";
import { NO_FOLLOW_UP_FILTER, NOT_LOST_FILTER, stuckFilter } from "@/lib/attention";
import { leadIdsSharingMobile } from "@/lib/sharedMobile.server";
import { projectsWithPayments } from "@/lib/paymentList.server";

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
  const canSeePayments = await hasPermission(user, "payments.view");
  const canSeeUnassigned = await hasPermission(user, "leads.view_all");

  /**
   * Lead counts come from lib/leadMetrics — the same function Reports uses,
   * so the two pages can't disagree:
   *
   *  - All Leads: every non-spam lead in scope, converted ones included.
   *  - Open Leads: not Won, not Lost, not converted, not spam.
   *  - Hot Leads: hot AND open. A hot flag on a closed lead is history.
   *  - Leads This Month: acquisition, so converted leads count.
   *  - Leads by Stage: a converted lead counts as Won, so the bars add up to
   *    All Leads exactly.
   *
   * The follow-up boxes keep matching the Follow-ups page: converted, spam
   * and Lost leads are out, every other stage is in.
   */
  const activeLeadFilter = { ...(await excludeConverted(leadFilter)), ...NOT_SPAM };
  const followUpFilter = { ...activeLeadFilter, ...NOT_LOST_FILTER };
  // Projects/ServiceRequests inherit ownership from their Customer.
  const relatedFilter = await ownedCustomerFilter(user);

  const { stuckDays } = await getBusinessSettings();
  const today = startOfToday();
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const months = recentMonths(MONTHS_BACK);
  const projectsSince = months[0].start;

  const [
    leadMetrics,
    totalCustomers,
    projectValueAgg,
    followUpsDueCount,
    openServiceRequests,
    projectsByMonthAgg,
    followUpsDue,
    leadActivity,
    customerActivity,
    unassignedLeads,
    unassignedCustomers,
    stuckLeads,
    leadsWithoutFollowUp,
    overdueFollowUps,
    overduePayments,
    leadsSharingMobile,
  ] = await Promise.all([
    loadLeadMetrics(leadFilter, { since: monthStart }),
    Customer.countDocuments(custFilter),

    Project.aggregate([
      { $match: relatedFilter },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),

    Lead.countDocuments({
      ...followUpFilter,
      nextFollowUpDate: { $ne: null, $lte: today },
    }),

    ServiceRequest.countDocuments({
      ...relatedFilter,
      status: { $in: ["Open", "In Progress"] },
    }),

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
      { ...followUpFilter, nextFollowUpDate: { $ne: null, $lte: today } },
      "name phone stage nextFollowUpDate"
    )
      .sort({ nextFollowUpDate: 1 })
      .limit(FOLLOWUPS_LIMIT)
      .lean(),

    // Unwind activity logs so the DB does the sorting/limiting rather than
    // pulling every lead and its full history into memory.
    Lead.aggregate([
      { $match: { ...leadFilter, ...NOT_SPAM } },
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
    // Spam arrives unassigned too, and is not a lead anyone owes a call.
    Lead.countDocuments({ ...(await excludeConverted({})), ...NOT_SPAM, owner: null }),
    Customer.countDocuments({ owner: null }),

    // The same filters as the Follow-ups tabs these numbers link to.
    Lead.countDocuments({ ...activeLeadFilter, ...stuckFilter(stuckDays) } as QueryFilter<LeadDoc>),
    Lead.countDocuments({ ...activeLeadFilter, ...NO_FOLLOW_UP_FILTER } as QueryFilter<LeadDoc>),
    Lead.countDocuments({ ...followUpFilter, nextFollowUpDate: { $ne: null, $lt: today } }),
    // null, not 0, for someone who may not see payments.
    canSeePayments
      ? projectsWithPayments(relatedFilter).then((rows) => {
          const late = rows.filter((r) => r.summary.hasOverdue);
          return {
            count: late.length,
            amount: late.reduce((sum, r) => sum + Math.round(r.summary.overdueAmount * 100), 0) / 100,
          };
        })
      : null,
    leadIdsSharingMobile(leadFilter).then((ids) => ids.length),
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

  const monthTotals = new Map(
    projectsByMonthAgg.map((m) => [
      `${m._id.y}-${String(m._id.m).padStart(2, "0")}`,
      m.total as number,
    ])
  );

  return NextResponse.json({
    metrics: {
      allLeads: leadMetrics.all,
      openLeads: leadMetrics.open,
      wonLeads: leadMetrics.won,
      conversionRate: leadMetrics.conversionRate,
      hotLeads: leadMetrics.hotOpen,
      leadsThisMonth: leadMetrics.createdSince,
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
    attention: { stuckLeads, leadsWithoutFollowUp, overdueFollowUps, overduePayments, leadsSharingMobile },
    // Every stage, always, so the chart axis is stable even at zero. A
    // converted lead is counted under Won, so the bars sum to All Leads.
    leadsByStage: FILTERABLE_STAGES.map((stage) => ({
      stage,
      count: leadMetrics.byStage[stage] ?? 0,
    })),
    leadsBySource: Object.entries(leadMetrics.bySource)
      .map(([source, count]) => ({ source, count }))
      .sort((a, b) => b.count - a.count),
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
