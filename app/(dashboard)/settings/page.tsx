import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSessionUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions.server";
import { SettingsTabs } from "@/components/settings/SettingsTabs";

/**
 * Server component so the Admin tabs (Lists, Business, Role templates) have a
 * real server-side guard.
 *
 * Hiding the tab is presentation; the guard is this: the permission is
 * resolved from the live matrix here, a forced tab without it redirects before
 * any markup is sent, and /api/permissions and /api/settings/* enforce the
 * same key independently.
 */
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  const canManagePermissions = await hasPermission(user, "permissions.manage");
  const { tab } = await searchParams;

  const adminTab = tab === "permissions" || tab === "lists" || tab === "business";
  if (adminTab && !canManagePermissions) {
    redirect("/settings");
  }

  const initialTab = adminTab || tab === "password" || tab === "2fa" || tab === "email" ? tab : "profile";

  return (
    // SettingsTabs reads the tab from useSearchParams so switching sections
    // doesn't round-trip to the server.
    <Suspense>
      <SettingsTabs canManagePermissions={canManagePermissions} initialTab={initialTab} />
    </Suspense>
  );
}
