import { requirePagePermission } from "@/lib/pageGuard";

/** The API enforces payments.view on its own; this avoids landing on an empty page. */
export default async function PaymentsLayout({ children }: { children: React.ReactNode }) {
  await requirePagePermission(["payments.view"]);
  return <>{children}</>;
}
