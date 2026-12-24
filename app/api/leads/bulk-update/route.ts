import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Lead } from "@/models/Lead";
import { getSessionUser, writableLeadFilter } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { createNotification } from "@/lib/notifications";
import { STAGES, type Stage } from "@/lib/constants";
import { convertedLeadIds } from "@/lib/convertedLeads";
import { stageChangeText, stageTimestamps } from "@/lib/leadStage";
import { recordDeletions } from "@/lib/audit";

type Operation =
  | { type: "stage"; stage: Stage }
  | { type: "owner"; owner: string }
  | { type: "followUpDate"; date: string | null }
  | { type: "hot"; isHot: boolean }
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
      const [current, converted] = await Promise.all([
        Lead.find(scope, "stage lostAt wonAt").lean(),
        convertedLeadIds(),
      ]);
      const convertedSet = new Set(converted.map(String));
      const now = new Date();
      const changes = current.filter((l) => l.stage !== operation.stage);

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
                  $set: { stage: operation.stage, lostAt, wonAt },
                  $push: {
                    activityLog: {
                      type: "stage_change",
                      text: `${stageChangeText(l.stage, operation.stage)} (bulk update)`,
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
      return summarize(ids.length, changes.length, current.length);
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
 * `matched` is what the caller was allowed to touch; anything short of the
 * requested count was filtered out by scope, not silently dropped.
 */
function summarize(requested: number, changed: number, matched: number) {
  return NextResponse.json({
    requested,
    changed,
    skipped: requested - matched,
  });
}
