import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/session";
import { Sidebar } from "@/components/nav/Sidebar";
import { MobileNav } from "@/components/nav/MobileNav";
import { PageTransition } from "@/components/PageTransition";
import { NotificationsProvider } from "@/components/notifications/NotificationsProvider";
import { PermissionsProvider } from "@/components/permissions/PermissionsProvider";
import { ConfirmDialogProvider } from "@/components/ConfirmDialog";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  return (
    <PermissionsProvider>
      <ConfirmDialogProvider>
        <NotificationsProvider>
        <div className="flex min-h-screen">
          <Sidebar />
          <MobileNav />
          <main className="min-h-screen min-w-0 flex-1 overflow-x-hidden bg-background px-4 pb-6 pt-18 md:ml-64 md:px-8 md:py-6 md:pt-6">
            <PageTransition>{children}</PageTransition>
          </main>
        </div>
        </NotificationsProvider>
      </ConfirmDialogProvider>
    </PermissionsProvider>
  );
}
