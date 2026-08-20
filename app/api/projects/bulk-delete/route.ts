import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Project } from "@/models/Project";
import { getSessionUser, ownedCustomerFilter } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import type { QueryFilter } from "mongoose";
import type { ProjectDoc } from "@/models/Project";

/**
 * Deletes several projects in one request.
 *
 * The id list is never trusted. It is intersected with what the caller can
 * actually reach — ownedCustomerFilter, the same scope the list itself uses,
 * since projects inherit ownership from their customer — and anything
 * outside that is silently skipped rather than refused. Reporting the split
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

  // Which of those ids are genuinely in scope.
  const scope = await ownedCustomerFilter(user!);
  const reachable = await Project.find(
    { _id: { $in: ids }, ...scope } as QueryFilter<ProjectDoc>,
    "_id"
  ).lean();

  const reachableIds = reachable.map((i) => String(i._id));
  const skipped = ids.length - reachableIds.length;

  if (reachableIds.length === 0) {
    return NextResponse.json({ deleted: 0, skipped });
  }

  const result = await Project.deleteMany({ _id: { $in: reachableIds } });

  return NextResponse.json({ deleted: result.deletedCount ?? 0, skipped });
}
