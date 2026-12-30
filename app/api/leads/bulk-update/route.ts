import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { getLists } from "@/lib/settings.server";
import { Lead } from "@/models/Lead";
import { getSessionUser, writableLeadFilter } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { adminIds, createNotification, createNotifications } from "@/lib/notifications";
import { STAGES, type Stage } from "@/lib/constants";
import { convertedLeadIds } from "@/lib/convertedLeads";
import { checkStageChange, stageChangeText, stageTimestamps } from "@/lib/leadStage";
import { recordDeletions } from "@/lib/audit";
import { markMessageSent } from "@/lib/messageSent.server";
import { MARKED_SPAM_TEXT, NOT_SPAM, notSpamText, ONLY_SPAM } from "@/lib/spamFilter";

type Operation =
  | { type: "stage"; stage: Stage; lostReason?: string; lostNote?: string }
  | { type: "owner"; owner: string }
  | { type: "followUpDate"; date: string | null }
  | { type: "hot"; isHot: boolean }
  | { type: "spam"; spam: boolean }
  | { type: "messageSent"; sent: boolean }
  | { type: "delete" };

/**
 * One endpoint for every bulk lead action.
 *
 * Two things are deliberate:
 *
 *  - The id list is never trusted. Every operation runs against
 *    `{ _id: { $in: ids }, ...writableLeadFilter(user) }`, so a Sales
 *    Executive who posts someone else's ids simply doesn't match them. The
 *    response reports `skipped` so the UI can say what didn't happen rather
 *    than silently doing less than asked.
 *
 *  - Permissions are checked per operation, not per request: changing a
 *    stage needs nothing beyond ownership, reassigning needs team.reassign,
 *    deleting needs leads.delete.
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.ids) ? body.ids.filter((i: unknown) => typeof i === "string") : [];
  const operation = body.operation as Operation | undefined;

  if (!ids.length) {
    return NextResponse.json({ error: "No records selected" }, { status: 400 });
  }
  if (!operation || typeof operation.type !== "string") {
    return NextResponse.json({ error: "An operation is required" }, { status: 400 });
  }

  await connectDB();
  const scope = { _id: { $in: ids }, ...(await writableLeadFilter(user)) };

  switch (operation.type) {
    case "stage": {
      if (!(STAGES as readonly string[]).includes(operation.stage)) {
        return NextResponse.json({ error: "Invalid stage" }, { status: 400 });
      }
      // Every stage is settable in bulk. Each lead still gets its own
      // timeline entry naming the stage it came FROM, and its own lostAt /
      // wonAt — the same as an edit of one lead (lib/leadStage). That needs
      // the previous stages, so this reads before it writes; leads already
      // in the target stage are left untouched rather than re-stamped.
      //
      // Lost takes one reason for the whole selection. Won takes no value
      // here: one figure can't be right for several leads, so any without a
      // deal value of its own is left alone and reported as needing one.
      const given = { lostReason: operation.lostReason, lostNote: operation.lostNote };
      const lists = await getLists();
      if (operation.stage === "Lost") {
        const check = checkStageChange({ previous: null, next: "Lost", given, lists });
        if (!check.ok) return NextResponse.json({ error: check.error, needs: check.needs }, { status: 400 });
      }

      const [current, converted] = await Promise.all([
        Lead.find(scope, "stage lostAt wonAt finalDealValue").lean(),
        convertedLeadIds(),
      ]);
      const convertedSet = new Set(converted.map(String));
      const now = new Date();
      const moving = current.filter((l) => l.stage !== operation.stage);
      const changes = moving.flatMap((l) => {
        const check = checkStageChange({
          previous: l.stage,
          next: operation.stage,
          given: operation.stage === "Lost" ? given : {},
          stored: { finalDealValue: l.finalDealValue },
          lists,
        });
        return check.ok ? [{ ...l, set: check.set }] : [];
      });

      if (changes.length) {
        // Cast: Mongoose's bulkWrite types expect a hydrated subdocument in
        // $push, but it casts a plain object (and adds its _id) at runtime.
        await Lead.bulkWrite(
          changes.map((l) => {
            const { lostAt, wonAt } = stageTimestamps({
              previous: l.stage,
              next: operation.stage,
              current: { lostAt: l.lostAt, wonAt: l.wonAt },
              isConverted: convertedSet.has(String(l._id)),
              now,
            });
            return {
              updateOne: {
                filter: { _id: l._id },
                update: {
                  $set: { stage: operation.stage, lostAt, wonAt, ...l.set },
                  $push: {
                    activityLog: {
                      type: "stage_change",
                      text: `${stageChangeText(l.stage, operation.stage)} (bulk update)${
                        l.set.lostReason
                          ? ` — ${l.set.lostReason}${l.set.lostNote ? `: ${l.set.lostNote}` : ""}`
                          : ""
                      }`,
                      date: now,
                      by: user.id,
                    },
                  },
                },
              },
            };
          }) as unknown as Parameters<typeof Lead.bulkWrite>[0]
        );
      }
      return summarize(ids.length, changes.length, current.length, {
        needsValue: moving.length - changes.length,
      });
    }

    case "owner": {
      const denied = await requirePermission(user, "team.reassign");
      if (denied) return denied;
      if (!operation.owner) {
        return NextResponse.json({ error: "An owner is required" }, { status: 400 });
      }

      // Read the names before the write so the notification can name a
      // single lead, and so leads already owned by the target aren't
      // announced as newly assigned.
      const moving = await Lead.find(
        { ...scope, owner: { $ne: operation.owner } },
        "name"
      ).lean();

      const res = await Lead.updateMany(scope, { $set: { owner: operation.owner } });

      // One summary notification per recipient, matching the single-record
      // and legacy bulk behaviour — never one per lead.
      if (moving.length === 1) {
        await createNotification({
          recipient: operation.owner,
          type: "lead_reassigned",
          title: "Lead reassigned to you",
          body: `${moving[0].name} is now assigned to you.`,
          link: `/leads?lead=${moving[0]._id}`,
          createdBy: user.id,
        });
      } else if (moving.length > 1) {
        await createNotification({
          recipient: operation.owner,
          type: "lead_reassigned",
          title: `${moving.length} leads reassigned to you`,
          body: `${moving.length} leads are now assigned to you.`,
          link: "/leads",
          createdBy: user.id,
        });
      }

      return summarize(ids.length, res.modifiedCount, res.matchedCount);
    }

    case "followUpDate": {
      const date = operation.date ? new Date(operation.date) : null;
      if (operation.date && Number.isNaN(date!.getTime())) {
        return NextResponse.json({ error: "Invalid date" }, { status: 400 });
      }
      const res = await Lead.updateMany(scope, { $set: { nextFollowUpDate: date } });
      return summarize(ids.length, res.modifiedCount, res.matchedCount);
    }

    case "hot": {
      const res = await Lead.updateMany(scope, { $set: { isHot: !!operation.isHot } });
      return summarize(ids.length, res.modifiedCount, res.matchedCount);
    }

    case "messageSent": {
      if (typeof operation.sent !== "boolean") {
        return NextResponse.json({ error: "sent must be true or false" }, { status: 400 });
      }
      const { matched, changed } = await markMessageSent("leads", scope, operation.sent, user);
      return summarize(ids.length, changed, matched, { unchanged: matched - changed });
    }

    case "spam": {
      if (typeof operation.spam !== "boolean") {
        return NextResponse.json({ error: "spam must be true or false" }, { status: 400 });
      }
      return setSpam(user.id, ids.length, scope, operation.spam);
    }

    case "delete": {
      const denied = await requirePermission(user, "leads.delete");
      if (denied) return denied;
      // Read first: after the delete there is nothing left to name in the
      // audit trail. Only what the scope actually matched is recorded.
      const doomed = await Lead.find(scope, "name stage").lean();
      await recordDeletions({
        kind: "lead",
        actor: { id: user.id, email: user.email },
        records: doomed.map((l) => ({
          id: l._id,
          label: l.name,
          detail: `Stage: ${l.stage} (bulk delete)`,
        })),
      });
      const res = await Lead.deleteMany({ _id: { $in: doomed.map((l) => l._id) } });
      return summarize(ids.length, res.deletedCount, res.deletedCount);
    }

    default:
      return NextResponse.json({ error: "Unknown operation" }, { status: 400 });
  }
}

/**
 * "Mark as spam" / "Not spam" for a selection, by the same rules as one lead
 * (app/api/leads/[id]/spam): a customer's lead is never spam, and each lead's
 * timeline says what changed.
 */
async function setSpam(
  userId: string,
  requested: number,
  scope: Record<string, unknown>,
  spam: boolean
) {
  const found = await Lead.find(scope, "name isSpam spamReasons source owner").lean();
  const different = found.filter((l) => !!l.isSpam !== spam);
  const converted = new Set(spam ? (await convertedLeadIds()).map(String) : []);
  const moving = different.filter((l) => !converted.has(String(l._id)));
  const now = new Date();

  if (moving.length) {
    // Cast for the same reason as the stage change above.
    await Lead.bulkWrite(
      moving.map((l) => ({
        updateOne: {
          filter: { _id: l._id, ...(spam ? NOT_SPAM : ONLY_SPAM) },
          update: {
            $set: { isSpam: spam, ...(spam ? {} : { spamReasons: [] }) },
            ...(spam ? { $addToSet: { spamReasons: "manual" } } : {}),
            $push: {
              activityLog: {
                type: "note",
                text: spam ? MARKED_SPAM_TEXT : notSpamText(l.spamReasons),
                date: now,
                by: userId,
              },
            },
          },
        },
      })) as unknown as Parameters<typeof Lead.bulkWrite>[0]
    );
  }

  // Flagged website enquiries never told anyone they had arrived. One notice
  // for the batch, after the write, and never a reason for it to fail.
  const restored = spam ? [] : moving.filter((l) => l.source === "Website" && !l.owner);
  if (restored.length) {
    try {
      const one = restored.length === 1;
      await createNotifications(await adminIds(), {
        type: "lead_from_website",
        title: one ? "Website enquiry restored from spam" : `${restored.length} website enquiries restored from spam`,
        body: one ? restored[0].name : "They have no owner yet.",
        link: one ? `/leads?lead=${restored[0]._id}` : "/leads?owner=unassigned",
        createdBy: userId,
      });
    } catch (err) {
      console.error("[spam] leads restored but notifying failed:", err);
    }
  }

  return summarize(requested, moving.length, found.length, {
    unchanged: found.length - different.length,
    converted: different.length - moving.length,
  });
}

/**
 * `matched` is what the caller was allowed to touch; anything short of the
 * requested count was filtered out by scope, not silently dropped.
 */
function summarize(
  requested: number,
  changed: number,
  matched: number,
  extra: {
    /** Not moved to Won because the lead has no final deal value. */
    needsValue?: number;
    /** Already as asked, so left alone. */
    unchanged?: number;
    /** Not marked as spam because the lead is a customer. */
    converted?: number;
  } = {}
) {
  return NextResponse.json({
    requested,
    changed,
    skipped: requested - matched,
    needsValue: 0,
    ...extra,
  });
}
