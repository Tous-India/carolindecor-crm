import "server-only";
import { NextResponse } from "next/server";
import type { Model } from "mongoose";
import { connectDB } from "@/lib/db";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import {
  customerScopeFilter,
  getSessionUser,
  leadScopeFilter,
  requireRecordOwnership,
} from "@/lib/session";
import { MESSAGE_NOT_SENT_TEXT, MESSAGE_SENT_TEXT, messageSentFilter } from "@/lib/messageSent";

type Actor = { id: string; name?: string | null; email?: string | null };

/**
 * Marks, or unmarks, every record the filter reaches. The caller's filter
 * carries the permission check; this only adds "not already so", which keeps
 * the first person and date when something is marked twice.
 */
export async function markMessageSent(
  kind: "leads" | "customers",
  filter: Record<string, unknown>,
  sent: boolean,
  actor: Actor
): Promise<{ matched: number; changed: number }> {
  const model = (kind === "leads" ? Lead : Customer) as unknown as Model<Record<string, unknown>>;
  const now = new Date();
  const matched = await model.countDocuments(filter);
  const res = await model.updateMany(
    { $and: [filter, messageSentFilter(sent ? "no" : "yes")!] },
    {
      $set: sent
        ? {
            messageSentAt: now,
            messageSentBy: actor.id,
            messageSentByName: actor.name || actor.email || "(unknown)",
          }
        : { messageSentAt: null, messageSentBy: null, messageSentByName: null },
      $push: {
        activityLog: {
          type: "note",
          text: sent ? MESSAGE_SENT_TEXT : MESSAGE_NOT_SENT_TEXT,
          date: now,
          by: actor.id,
        },
      },
    }
  );
  return { matched, changed: res.modifiedCount };
}

/** POST { sent: boolean } for one record. Same access rule as logging a call. */
export async function handleMessageSent(
  kind: "leads" | "customers",
  id: string,
  request: { json: () => Promise<unknown> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { sent?: unknown } | null;
  if (typeof body?.sent !== "boolean") {
    return NextResponse.json({ error: "sent must be true or false" }, { status: 400 });
  }

  await connectDB();
  const find = async (fields: string) =>
    kind === "leads"
      ? Lead.findOne({ _id: id, ...(await leadScopeFilter(user)) }, fields).lean()
      : Customer.findOne({ _id: id, ...(await customerScopeFilter(user)) }, fields).lean();

  const record = await find("owner");
  if (!record) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const notMine = await requireRecordOwnership(
    user,
    record.owner,
    kind === "leads" ? "leads.edit_any" : "customers.edit_any"
  );
  if (notMine) return notMine;

  await markMessageSent(kind, { _id: record._id }, body.sent, user);
  const saved = await find("messageSentAt messageSentBy messageSentByName");
  return NextResponse.json({
    mark: {
      messageSentAt: saved?.messageSentAt ?? null,
      messageSentBy: saved?.messageSentBy ?? null,
      messageSentByName: saved?.messageSentByName ?? null,
    },
  });
}
