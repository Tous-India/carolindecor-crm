import { requirePagePermission } from "@/lib/pageGuard";

/**
 * Gate for /leads/reports. The API route enforces reports.view on its own;
 * this keeps someone without it from landing on an empty page.
 */
export default async function ReportsLayout({ children }: { children: React.ReactNode }) {
  await requirePagePermission(["reports.view"]);
  return <>{children}</>;
}
