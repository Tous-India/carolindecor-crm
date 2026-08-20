import { requirePagePermission } from "@/lib/pageGuard";

/**
 * Gate for /team. Anyone holding a team-management permission can open the
 * page; the individual actions inside are gated separately by their own
 * API routes.
 */
export default async function TeamLayout({ children }: { children: React.ReactNode }) {
  await requirePagePermission([
    "team.invite",
    "team.edit_role",
    "team.remove",
    "team.reassign",
  ]);
  return <>{children}</>;
}
