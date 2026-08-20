import "server-only";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { hasAnyPermission } from "@/lib/permissions.server";
import type { PermissionKey } from "@/lib/permissions";

/**
 * Page-level authorisation for server components.
 *
 * This replaces the role check that used to live in proxy.ts. Middleware
 * can't reach the database, so it could only ever check the role frozen into
 * the JWT — which contradicts the matrix as soon as an Admin edits it. A
 * layout guard reads the live permissions on every request instead.
 *
 * Note this is defence in depth for navigation, not the security boundary:
 * the API routes enforce the same permissions independently, so reaching a
 * page without the rights behind it still yields no data.
 */
export async function requirePagePermission(keys: PermissionKey[]) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!(await hasAnyPermission(user, keys))) redirect("/dashboard");
  return user;
}
