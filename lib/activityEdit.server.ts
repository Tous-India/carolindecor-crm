import "server-only";
import { NextRequest, NextResponse } from "next/server";
import mongoose, { type Model } from "mongoose";
import { connectDB } from "@/lib/db";
import { Customer } from "@/models/Customer";
import { Lead } from "@/models/Lead";
import { recordActivityChange } from "@/lib/audit";
import {
  callText,
  isManualEntry,
  lastContactAfter,
  MAX_ENTRY_LENGTH,
  parseCallMinutes,
} from "@/lib/activityEntries";
import { CALL_OUTCOMES, type CallOutcome } from "@/lib/constants";
import { hasPermission } from "@/lib/permissions.server";
import { customerScopeFilter, getSessionUser, leadScopeFilter, requireRecordOwnership } from "@/lib/session";

type Entry = {
  _id: unknown;
  type: string;
  text: string;
  date: Date;
  by: unknown;
  outcome?: string | null;
  durationMinutes?: number | null;
  manual?: boolean | null;
};
type Timeline = {
  _id: unknown;
  name: string;
  owner?: unknown;
  activityLog: Entry[];
  lastContactedAt?: Date | null;
};

const refuse = (status: number, error: string) => NextResponse.json({ error }, { status });

/**
 * Edits or deletes one note or call.
 *
 * Admin (permissions.manage) may do it to anyone's. Everyone else only to
 * their own, and only on a record they may change. Entries the CRM wrote are
 * refused for everybody. The old text goes to the audit log in the same
 * transaction, so nothing disappears without a trace.
 */
export async function handleActivityChange(
  request: NextRequest,
  kind: "leads" | "customers",
  id: string,
  entryId: string
) {
  const user = await getSessionUser();
  if (!user) return refuse(401, "Unauthorized");
  const body = await request.json().catch(() => ({}));
  const deleting = request.method === "DELETE";

  await connectDB();
  if (!mongoose.isValidObjectId(id) || !mongoose.isValidObjectId(entryId)) return refuse(404, "Not found");
  const isAdmin = await hasPermission(user, "permissions.manage");
  const model = (kind === "leads" ? Lead : Customer) as unknown as Model<Timeline>;
  const scope = kind === "leads" ? await leadScopeFilter(user) : await customerScopeFilter(user);

  return mongoose.connection.transaction(async (session) => {
    const record = await model
      .findOne({ _id: id, ...scope } as never, "name owner activityLog lastContactedAt")
      .session(session)
      .lean<Timeline>();
    const entry = record?.activityLog.find((e) => String(e._id) === entryId);
    if (!record || !entry) return refuse(404, "This entry is no longer there. Reload to see the latest.");

    if (!isAdmin) {
      if (String(entry.by) !== user.id) return refuse(403, "You can only change your own notes and calls.");
      const notMine = await requireRecordOwnership(
        user,
        record.owner,
        kind === "leads" ? "leads.edit_any" : "customers.edit_any"
      );
      if (notMine) return notMine;
    }
    if (!isManualEntry(entry)) return refuse(403, "This entry was written by the CRM, so it can't be changed.");
    // Sent by the form: the text it opened with.
    if (body.previousText !== entry.text) {
      return refuse(409, "Someone else changed this entry. Reload to see the latest.");
    }

    let after: Entry | null = null;
    if (!deleting) {
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (text.length > MAX_ENTRY_LENGTH) return refuse(400, `This is too long (${MAX_ENTRY_LENGTH} characters at most).`);
      if (entry.type === "call") {
        const minutes = parseCallMinutes(body.durationMinutes);
        if (!(CALL_OUTCOMES as readonly string[]).includes(body.outcome)) return refuse(400, "A valid outcome is required");
        if (minutes === undefined) return refuse(400, "Duration must be a number of minutes between 0 and 1440");
        const outcome = body.outcome as CallOutcome;
        after = { ...entry, outcome, durationMinutes: minutes, text: callText(outcome, minutes, text) };
      } else {
        if (!text) return refuse(400, "Write the note, or delete it.");
        after = { ...entry, text };
      }
      if (after.text === entry.text) return refuse(400, "Nothing was changed.");
    }

    const contacted =
      kind === "leads" && entry.type === "call"
        ? lastContactAfter(
            record.lastContactedAt,
            entry,
            after,
            record.activityLog.filter((e) => e !== entry)
          )
        : undefined;
    const alsoSet = contacted === undefined ? {} : { lastContactedAt: contacted };

    const updated = await model
      .findOneAndUpdate(
        // The text again, so a change made this very moment isn't overwritten.
        { _id: record._id, activityLog: { $elemMatch: { _id: entry._id, text: entry.text } } } as never,
        (after
          ? {
              $set: {
                "activityLog.$.text": after.text,
                ...(entry.type === "call"
                  ? { "activityLog.$.outcome": after.outcome, "activityLog.$.durationMinutes": after.durationMinutes }
                  : // Its new text may no longer look typed; it still is.
                    { "activityLog.$.manual": true }),
                "activityLog.$.editedAt": new Date(),
                "activityLog.$.editedBy": user.id,
                "activityLog.$.editedByName": user.name || user.email || "(unknown)",
                ...alsoSet,
              },
            }
          : {
              $pull: { activityLog: { _id: entry._id } },
              ...(contacted === undefined ? {} : { $set: alsoSet }),
            }) as never,
        { session, returnDocument: "after", projection: "activityLog lastContactedAt" }
      )
      .lean<Timeline>();
    if (!updated) return refuse(409, "Someone else changed this entry. Reload to see the latest.");

    const what = entry.type === "call" ? "Call" : "Note";
    const when = entry.date.toLocaleString("en-GB", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    await recordActivityChange(
      {
        action: after ? "activity_edited" : "activity_deleted",
        actor: { id: user.id, email: user.email },
        kind: kind === "leads" ? "lead" : "customer",
        record: { id: record._id, label: record.name },
        detail: after
          ? `${what} of ${when} changed from "${entry.text}" to "${after.text}"`
          : `${what} of ${when} deleted. It said: "${entry.text}"`,
      },
      session
    );
    return NextResponse.json({
      activityLog: updated.activityLog,
      ...(kind === "leads" ? { lastContactedAt: updated.lastContactedAt ?? null } : {}),
    });
  }) as Promise<NextResponse>;
}
