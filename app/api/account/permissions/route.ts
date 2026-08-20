import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/session";
import { getUserPermissions } from "@/lib/permissions.server";

/**
 * The signed-in user's own effective permissions, for UI gating only.
 *
 * Purely cosmetic — it decides which buttons render. Every action is
 * enforced independently server-side, so a client that lies about this list
 * gains nothing.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const permissions = getUserPermissions(user);
  return NextResponse.json({ role: user.role, permissions: [...permissions] });
}
