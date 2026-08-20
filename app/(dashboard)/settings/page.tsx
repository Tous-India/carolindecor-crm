import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getSessionUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions.server";
import { SettingsTabs } from "@/components/settings/SettingsTabs";

/**
 * Server component so the Permissions section keeps a real server-side
 * guard after being folded in as a tab.
 *
 * Hiding the tab is presentation; the guard is this: the permission is
 * resolved from the live matrix here, a forced `?tab=permissions` without it
 * redirects before any matrix markup is sent, and /api/permissions enforces
 * the same key independently.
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

  if (tab === "permissions" && !canManagePermissions) {
    redirect("/settings");
  }

  const initialTab =
    tab === "password" || tab === "2fa" || tab === "email" || tab === "permissions"
      ? tab
      : "profile";

  return (
    // SettingsTabs reads the tab from useSearchParams so switching sections
    // doesn't round-trip to the server.
    <Suspense>
      <SettingsTabs canManagePermissions={canManagePermissions} initialTab={initialTab} />
    </Suspense>
  );
}
