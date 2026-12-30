import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getClientSettings } from "@/lib/settings.server";
import { getUserPermissions } from "@/lib/permissions.server";
import { AuthSessionProvider } from "@/components/providers/AuthSessionProvider";
import { SettingsProvider } from "@/components/providers/SettingsProvider";
import { Sidebar } from "@/components/nav/Sidebar";
import { MobileNav } from "@/components/nav/MobileNav";
import { PageTransition } from "@/components/PageTransition";
import { NotificationsProvider } from "@/components/notifications/NotificationsProvider";
import { PermissionsProvider } from "@/components/permissions/PermissionsProvider";
import { ConfirmDialogProvider } from "@/components/ConfirmDialog";
import { StageOutcomeProvider } from "@/components/leads/StageOutcomeDialog";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Read once here and handed down, so the sidebar's name and links and every
  // permission-gated button are right in the first HTML the browser gets.
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  const settings = await getClientSettings();

  return (
    <AuthSessionProvider session={session}>
      <PermissionsProvider permissions={[...getUserPermissions(session.user)]}>
        <SettingsProvider initial={settings}>
        <ConfirmDialogProvider>
          <StageOutcomeProvider>
          <NotificationsProvider>
            <div className="flex min-h-screen">
              <Sidebar />
              <MobileNav />
              <main className="min-h-screen min-w-0 flex-1 overflow-x-hidden bg-background px-4 pb-6 pt-18 md:ml-64 md:px-8 md:py-6 md:pt-6">
                <PageTransition>{children}</PageTransition>
              </main>
            </div>
          </NotificationsProvider>
          </StageOutcomeProvider>
        </ConfirmDialogProvider>
        </SettingsProvider>
      </PermissionsProvider>
    </AuthSessionProvider>
  );
}
