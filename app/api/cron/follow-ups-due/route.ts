import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Lead } from "@/models/Lead";
import { Notification } from "@/models/Notification";
import { adminIds, createNotification, createNotifications } from "@/lib/notifications";
import { excludeConverted } from "@/lib/convertedLeads";
import { startOfToday } from "@/lib/followupDates";
import { NOT_SPAM } from "@/lib/spamFilter";

/**
 * Notifies owners about follow-ups that are due.
 *
 * follow_up_due was defined as a notification type from the start but had
 * nothing to fire it: it is the one event in the app that isn't caused by
 * somebody clicking something, so it needs a clock rather than a request
 * hook. This is that clock.
 *
 * "Due" means today OR EARLIER, not strictly today. Two reasons: an overdue
 * follow-up is the one that most needs chasing, and it means the first run
 * picks up the existing backlog instead of only ever noticing leads that
 * happen to come due after this was deployed.
 *
 * Re-runs are safe — see the 20-hour guard below.
 */

/**
 * A lead is not notified about twice within this window.
 *
 * Hours rather than "same calendar day" on purpose. The day boundary the rest
 * of the app uses is UTC midnight of the local date, which in IST is 05:30
 * local — so a cron scheduled before that would compare against a boundary
 * still in the future and the guard would never match. A rolling window has
 * no such edge, and at 20 hours it still permits a genuine once-a-day run.
 */
const REPEAT_AFTER_HOURS = 20;

/**
 * Where a follow-up alert lands.
 *
 * /leads/followups, not /leads. Chasing an overdue follow-up is exactly what
 * that page is for — it opens on the Today window and carries the counts for
 * the rest — whereas All Leads drops you into the full list with none of that
 * context. Both pages read the ?lead= param and open the detail modal, so
 * either works; this one leaves you somewhere you can make the next call.
 */
function followUpLink(id: unknown) {
  return `/leads/followups?lead=${id}`;
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("CRON_SECRET is not configured — refusing to run.");
    return NextResponse.json({ error: "Server not configured" }, { status: 500 });
  }

  const auth = request.headers.get("authorization");
  if (auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectDB();

  // Won and Lost are excluded, and so is anything already converted. A
  // closed lead's leftover follow-up date is not work anybody still owes;
  // nagging about it would train people to ignore the bell. Spam likewise.
  const filter = await excludeConverted({
    nextFollowUpDate: { $ne: null, $lte: startOfToday() },
    stage: { $nin: ["Won", "Lost"] },
    ...NOT_SPAM,
  });

  const due = await Lead.find(filter, "name phone owner nextFollowUpDate stage").lean();

  const since = new Date(Date.now() - REPEAT_AFTER_HOURS * 60 * 60 * 1000);
  const links = due.map((lead) => followUpLink(lead._id));
  const alreadySent = await Notification.find(
    { type: "follow_up_due", link: { $in: links }, createdAt: { $gte: since } },
    "link"
  ).lean();
  const sentLinks = new Set(alreadySent.map((n) => n.link));

  const admins = await adminIds();
  let notified = 0;
  let skippedRecent = 0;
  let unassigned = 0;

  for (const lead of due) {
    const link = followUpLink(lead._id);
    if (sentLinks.has(link)) {
      skippedRecent += 1;
      continue;
    }

    const dueDate = new Date(lead.nextFollowUpDate as Date);
    const daysLate = Math.round((startOfToday().getTime() - dueDate.getTime()) / 86_400_000);
    const when =
      daysLate <= 0
        ? "due today"
        : daysLate === 1
          ? "1 day overdue"
          : `${daysLate} days overdue`;

    const payload = {
      type: "follow_up_due" as const,
      title: `Follow-up ${when}`,
      body: [lead.name, lead.phone, lead.stage].filter(Boolean).join(" · "),
      link,
      // No actor: nobody did this, a date passed. Leaving it null also stops
      // createNotification's "never notify the actor" rule from suppressing
      // a lead someone happens to own AND to have created.
      createdBy: null,
    };

    if (lead.owner) {
      await createNotification({ recipient: String(lead.owner), ...payload });
    } else {
      // Nobody owns it, so there is no one person to tell. Admins are the
      // only ones who can see and reassign it.
      unassigned += 1;
      await createNotifications(admins, {
        ...payload,
        title: `Unassigned follow-up ${when}`,
      });
    }
    notified += 1;
  }

  const summary = {
    due: due.length,
    notified,
    skippedRecent,
    unassigned,
  };
  console.log("[cron:follow-ups-due]", JSON.stringify(summary));

  return NextResponse.json({ ok: true, ...summary });
}
