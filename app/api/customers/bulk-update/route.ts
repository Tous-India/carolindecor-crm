import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Customer } from "@/models/Customer";
import { Project } from "@/models/Project";
import { ServiceRequest } from "@/models/ServiceRequest";
import { getSessionUser, writableCustomerFilter } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { createNotification } from "@/lib/notifications";
import { recordDeletions } from "@/lib/audit";
import { markMessageSent } from "@/lib/messageSent.server";

type Operation =
  | { type: "owner"; owner: string }
  | { type: "messageSent"; sent: boolean }
  | { type: "delete" };

/**
 * Bulk customer actions. Deliberately narrower than leads: customers have no
 * stage, and their meaningful data (projects, service requests) is
 * per-record, so owner, the message-sent mark and delete are the only
 * operations that generalise.
 *
 * Scoping works the same way as leads — the id list is filtered by
 * writableCustomerFilter rather than trusted.
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.ids)
    ? body.ids.filter((i: unknown) => typeof i === "string")
    : [];
  const operation = body.operation as Operation | undefined;

  if (!ids.length) {
    return NextResponse.json({ error: "No records selected" }, { status: 400 });
  }
  if (!operation || typeof operation.type !== "string") {
    return NextResponse.json({ error: "An operation is required" }, { status: 400 });
  }

  await connectDB();
  const scope = { _id: { $in: ids }, ...(await writableCustomerFilter(user)) };

  if (operation.type === "owner") {
    const denied = await requirePermission(user, "team.reassign");
    if (denied) return denied;
    if (!operation.owner) {
      return NextResponse.json({ error: "An owner is required" }, { status: 400 });
    }

    const moving = await Customer.find(
      { ...scope, owner: { $ne: operation.owner } },
      "name"
    ).lean();

    const res = await Customer.updateMany(scope, { $set: { owner: operation.owner } });

    // One summary per recipient, never one per customer.
    if (moving.length === 1) {
      await createNotification({
        recipient: operation.owner,
        type: "customer_assigned",
        title: "Customer reassigned to you",
        body: `${moving[0].name} is now assigned to you.`,
        link: `/customers?customer=${moving[0]._id}`,
        createdBy: user.id,
      });
    } else if (moving.length > 1) {
      await createNotification({
        recipient: operation.owner,
        type: "customer_assigned",
        title: `${moving.length} customers reassigned to you`,
        body: `${moving.length} customers are now assigned to you.`,
        link: "/customers",
        createdBy: user.id,
      });
    }

    return NextResponse.json({
      requested: ids.length,
      changed: res.modifiedCount,
      skipped: ids.length - res.matchedCount,
    });
  }

  if (operation.type === "messageSent") {
    if (typeof operation.sent !== "boolean") {
      return NextResponse.json({ error: "sent must be true or false" }, { status: 400 });
    }
    const { matched, changed } = await markMessageSent("customers", scope, operation.sent, user);
    return NextResponse.json({
      requested: ids.length,
      changed,
      skipped: ids.length - matched,
      unchanged: matched - changed,
    });
  }

  if (operation.type === "delete") {
    const denied = await requirePermission(user, "customers.delete");
    if (denied) return denied;

    const reachable = await Customer.find(scope, "_id name").lean();
    const reachableIds = reachable.map((c) => c._id);

    // The single-record delete refuses a customer with linked projects or
    // service requests. Applying that per record — rather than failing the
    // whole batch — means a mixed selection still deletes what it can, and
    // the response says exactly what it didn't.
    const [withProjects, withRequests] = await Promise.all([
      Project.distinct("customer", { customer: { $in: reachableIds } }),
      ServiceRequest.distinct("customer", { customer: { $in: reachableIds } }),
    ]);
    const blocked = new Set(
      [...withProjects, ...withRequests].map((id) => String(id))
    );

    const deletable = reachable.filter((c) => !blocked.has(String(c._id)));
    await recordDeletions({
      kind: "customer",
      actor: { id: user.id, email: user.email },
      records: deletable.map((c) => ({ id: c._id, label: c.name, detail: "Bulk delete" })),
    });
    const res = deletable.length
      ? await Customer.deleteMany({ _id: { $in: deletable.map((c) => c._id) } })
      : { deletedCount: 0 };

    return NextResponse.json({
      requested: ids.length,
      changed: res.deletedCount,
      // Out of scope entirely (not yours / not visible).
      skipped: ids.length - reachable.length,
      // In scope but protected by the linked-records guard.
      blocked: blocked.size,
      blockedNames: reachable
        .filter((c) => blocked.has(String(c._id)))
        .map((c) => c.name),
    });
  }

  return NextResponse.json({ error: "Unknown operation" }, { status: 400 });
}
