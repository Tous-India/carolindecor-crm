import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import {
  getSessionUser,
  leadScopeFilter,
  customerScopeFilter,
  requireRecordOwnership,
  type SessionUser,
} from "@/lib/session";
import { CALL_OUTCOMES, type CallOutcome } from "@/lib/constants";
import { callText, MAX_ENTRY_LENGTH, parseCallMinutes } from "@/lib/activityEntries";
import { formatDateUTC } from "@/lib/formatDate";

export type CallRecordKind = "leads" | "customers";

/**
 * Logs a call against a Lead or Customer.
 *
 * The call becomes an activityLog entry of type "call" — the timeline is
 * already the record's chronological history, and a parallel Call model
 * would mean merging two ordered streams everywhere it's displayed. The
 * outcome and duration ride on the entry so the timeline can render them
 * without re-parsing the text.
 *
 * For leads the follow-up date is updated in the same write: a call that
 * ends with "call me back Tuesday" is one action, and splitting it into two
 * requests would let the note land without the date.
 */
export async function handleCallLog(
  request: NextRequest,
  kind: CallRecordKind,
  id: string
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();

  const body = await request.json().catch(() => ({}));
  const outcome = body.outcome as CallOutcome;
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";

  if (!(CALL_OUTCOMES as readonly string[]).includes(outcome)) {
    return NextResponse.json({ error: "A valid outcome is required" }, { status: 400 });
  }

  const durationMinutes = parseCallMinutes(body.durationMinutes);
  if (durationMinutes === undefined) {
    return NextResponse.json(
      { error: "Duration must be a number of minutes between 0 and 1440" },
      { status: 400 }
    );
  }
  if (notes.length > MAX_ENTRY_LENGTH) {
    return NextResponse.json({ error: `The notes are too long (${MAX_ENTRY_LENGTH} characters at most).` }, { status: 400 });
  }

  const record = await findScoped(kind, id, user);
  if (!record) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const editAnyKey = kind === "leads" ? "leads.edit_any" : "customers.edit_any";
  const notMine = await requireRecordOwnership(user, record.owner, editAnyKey);
  if (notMine) return notMine;

  // The outcome leads the text so the entry still reads correctly anywhere
  // the raw string is shown (dashboard recent activity, for instance).
  record.activityLog.push({
    type: "call",
    text: callText(outcome, durationMinutes, notes),
    date: new Date(),
    by: user.id as never,
    outcome,
    durationMinutes,
  } as never);

  // Only a call that got through counts as contact. "No answer" is an attempt.
  if (kind === "leads" && outcome === "Connected") {
    (record as unknown as { lastContactedAt: Date }).lastContactedAt = new Date();
  }

  let followUpUpdated = false;
  if (kind === "leads" && "nextFollowUpDate" in body) {
    const lead = record as unknown as {
      nextFollowUpDate: Date | null;
      activityLog: { push: (entry: unknown) => void };
    };
    const previous = lead.nextFollowUpDate
      ? new Date(lead.nextFollowUpDate).toISOString().slice(0, 10)
      : null;
    const next = body.nextFollowUpDate || null;

    if (next !== previous) {
      lead.nextFollowUpDate = next ? new Date(next) : null;
      followUpUpdated = true;
      lead.activityLog.push({
        type: "note",
        text: `Follow-up date changed from ${previous ? formatDateUTC(previous) : "none"} to ${
          next ? formatDateUTC(next) : "none"
        }`,
        date: new Date(),
        by: user.id,
      });
    }
  }

  await record.save();

  return NextResponse.json({
    [kind === "leads" ? "lead" : "customer"]: record,
    followUpUpdated,
  });
}

async function findScoped(kind: CallRecordKind, id: string, user: SessionUser) {
  if (kind === "leads") {
    return Lead.findOne({ _id: id, ...(await leadScopeFilter(user)) });
  }
  return Customer.findOne({ _id: id, ...(await customerScopeFilter(user)) });
}
