import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Project } from "@/models/Project";
import { getSessionUser, writableOwnedCustomerFilter } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import type { QueryFilter } from "mongoose";
import type { ProjectDoc } from "@/models/Project";
import { recordDeletions } from "@/lib/audit";

/**
 * Deletes several projects in one request.
 *
 * The id list is never trusted. It is intersected with what the caller may
 * MODIFY — writableOwnedCustomerFilter, the same rule as the single delete
 * (projects inherit ownership from their customer, and deleting someone
 * else's needs customers.edit_any). It used to use the read scope, which let
 * a role with customers.view_all but no edit_any delete anyone's projects in
 * bulk while the single delete refused. Anything outside is skipped rather
 * than refused. Reporting the split
 * back means a Sales Executive who somehow submits someone else's id sees
 * "3 deleted, 1 skipped" instead of a 403 that tells them the record exists.
 *
 * Customer totals are not stored, so nothing needs recalculating: the
 * customers route sums Project rows on read, and the figures follow from
 * the deletion on the next fetch.
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "projects.manage");
  if (denied) return denied;

  await connectDB();

  const body = await request.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.ids) ? body.ids.map(String) : [];

  if (ids.length === 0) {
    return NextResponse.json({ error: "No projects selected." }, { status: 400 });
  }

  // Which of those ids this user may actually delete.
  const scope = await writableOwnedCustomerFilter(user!);
  const reachable = await Project.find(
    { _id: { $in: ids }, ...scope } as QueryFilter<ProjectDoc>,
    "_id type amount customer"
  )
    .populate("customer", "name")
    .lean();

  const reachableIds = reachable.map((i) => String(i._id));
  const skipped = ids.length - reachableIds.length;

  if (reachableIds.length === 0) {
    return NextResponse.json({ deleted: 0, skipped });
  }

  await recordDeletions({
    kind: "project",
    actor: { id: user!.id, email: user!.email },
    records: reachable.map((p) => ({
      id: p._id,
      label: `${p.type} for ${(p.customer as unknown as { name?: string } | null)?.name ?? "customer"}`,
      detail: `Amount: ${p.amount} (bulk delete)`,
    })),
  });
  const result = await Project.deleteMany({ _id: { $in: reachableIds } });

  return NextResponse.json({ deleted: result.deletedCount ?? 0, skipped });
}
