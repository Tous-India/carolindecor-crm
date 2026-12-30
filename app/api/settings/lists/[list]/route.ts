import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { getSessionUser } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { LIST_KEYS, readListAction, type ListKey } from "@/lib/lists";
import { editList, listForEditing } from "@/lib/lists.server";

type Params = { params: Promise<{ list: string }> };

const keyOf = (text: string) => LIST_KEYS.find((k): k is ListKey => k === text);

/** One list with how many records use each option. */
export async function GET(_request: NextRequest, { params }: Params) {
  const denied = await requirePermission(await getSessionUser(), "permissions.manage");
  if (denied) return denied;
  const key = keyOf((await params).list);
  if (!key) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await connectDB();
  return NextResponse.json(await listForEditing(key));
}

/**
 * One edit: add, rename, hide, reorder or delete. `version` is the one the
 * page loaded. A rename that touches records comes back as CONFIRM_RENAME
 * with the count, and is sent again with `confirmed`.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "permissions.manage");
  if (denied) return denied;
  const key = keyOf((await params).list);
  if (!key) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const body = await request.json().catch(() => ({}));
  const action = readListAction(body.action);
  if (!action || !Number.isInteger(body.version)) {
    return NextResponse.json({ error: "That change isn't valid." }, { status: 400 });
  }
  await connectDB();
  const { status, ...result } = await editList({
    key,
    version: body.version,
    action,
    confirmed: body.confirmed === true,
    actor: { id: user!.id, email: user!.email },
  });
  return NextResponse.json(result, { status });
}
