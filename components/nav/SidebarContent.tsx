"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { signOut, useSession } from "next-auth/react";
import { clearResourceCache } from "@/lib/useCachedResource";
import {
  Users,
  Clock,
  IndianRupee,
  CircleCheckBig,
  SquareKanban,
  UserPlus,
  UserCheck,
  TrendingUp,
  BarChart3,
  LayoutDashboard,
  Settings,
  LogOut,
  type LucideIcon,
} from "lucide-react";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { BrandLockup } from "@/components/nav/BrandLockup";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { ROLE_LABELS } from "@/lib/constants";

const LEAD_TABS = [
  { href: "/leads", label: "All Leads", icon: Users },
  { href: "/leads/board", label: "Board", icon: SquareKanban },
  { href: "/leads/followups", label: "Follow-ups", icon: Clock },
];

/** Shown only to holders of reports.view — mirrors the page's layout guard. */
const REPORTS_TAB = { href: "/leads/reports", label: "Reports", icon: BarChart3 };

const CUSTOMER_TABS = [
  { href: "/customers", label: "All Customers", icon: UserCheck },
  { href: "/customers/projects", label: "Projects", icon: TrendingUp },
  { href: "/customers/completed", label: "Completed", icon: CircleCheckBig },
];

/** Shown only to holders of payments.view — mirrors the page's layout guard. */
const PAYMENTS_TAB = { href: "/customers/payments", label: "Payments", icon: IndianRupee };

function NavPill({
  href,
  label,
  icon: Icon,
  active,
  pillLayoutId,
  onNavigate,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  pillLayoutId: string;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className={`relative flex items-center gap-2.5 rounded-brand px-3 py-2.5 text-sm font-medium transition-colors ${
        active ? "" : "hover:bg-primary/10"
      }`}
    >
      {active && (
        // Outline, not a filled gradient. The border and the label both carry
        // the flat green stop rather than the ramp — a gradient can't be drawn
        // on a 1px border, and the green end is the one that reads as the
        // brand hue on its own (the same reason focus rings use it).
        //
        // The faint tint is what keeps the active item findable at a glance
        // once the solid fill is gone; at 6% it stays an outline rather than
        // becoming a second fill.
        <motion.span
          layoutId={pillLayoutId}
          className="absolute inset-0 rounded-brand border border-grad-blue bg-grad-blue/[0.06]"
          transition={{ type: "spring", stiffness: 420, damping: 34 }}
        />
      )}
      {/* Green on the white sidebar measures 5.39:1 — the same value the
          white-on-green fill had, so legibility is unchanged by the swap. */}
      <Icon
        size={18}
        className={`relative z-10 shrink-0 ${active ? "text-grad-blue" : "text-ink-secondary"}`}
      />
      <span className={`relative z-10 ${active ? "text-grad-blue" : "text-ink-secondary"}`}>
        {label}
      </span>
    </Link>
  );
}

export function SidebarContent({
  pillLayoutId,
  showLogo = true,
  // The mobile drawer suppresses this — the mobile top bar carries its own
  // bell, and two visible bells would be confusing.
  showBell = true,
  onNavigate,
}: {
  pillLayoutId: string;
  showLogo?: boolean;
  showBell?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const { canAny } = usePermissions();
  // Mirrors the /team layout guard.
  const canSeeTeam = canAny(["team.invite", "team.edit_role", "team.remove", "team.reassign"]);
  const leadTabs = canAny(["reports.view"]) ? [...LEAD_TABS, REPORTS_TAB] : LEAD_TABS;
  const customerTabs = canAny(["payments.view"]) ? [...CUSTOMER_TABS, PAYMENTS_TAB] : CUSTOMER_TABS;
  const initial = session?.user?.name?.trim()?.[0]?.toUpperCase() ?? "?";
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    // The page cache is module-scoped and outlives the session, so it has to
    // go before the next user can reach a dashboard page. The hard navigation
    // below drops it too; this covers the interval before that lands.
    clearResourceCache();
    try {
      await signOut({ redirect: false });
    } catch (err) {
      console.error("Sign out request failed:", err);
    } finally {
      // Force a hard navigation regardless of how the request above went,
      // so the button always has a visible effect and any in-memory client
      // session state is fully discarded rather than soft-navigated.
      window.location.href = "/login";
    }
  }

  return (
    <div className="flex h-full w-full flex-col">
      {showLogo && (
        <div className="mb-5 flex shrink-0 items-center justify-between gap-2 border-b border-ink/10 px-2 pb-5">
          <Link href="/dashboard" onClick={onNavigate} className="min-w-0">
            {/* Sized so the full name fits beside the bell rather than
                ellipsing to "Carol InD…". The rail is 256px; padding, the
                bell and the mark leave about 130px for the wordmark, and
                "Carol InDecor" needs ~114px at this size. */}
            <BrandLockup markSize="h-8 w-8" textSize="text-base" />
          </Link>
          {showBell && <NotificationBell onNavigate={onNavigate} />}
        </div>
      )}

      {/* Middle region: the only part that scrolls. `min-h-0` is what makes
          that work — without it a flex child refuses to shrink below its
          content height, so the nav grew instead and pushed the user card
          off the bottom of the viewport. pb-3 keeps the last item off the
          separator above the card. */}
      <nav className="nav-scroll min-h-0 flex-1 space-y-5 overflow-y-auto pb-3">
        {/* Standalone item above the sectioned nav — the default landing page. */}
        <div className="space-y-0.5">
          <NavPill
            href="/dashboard"
            label="Dashboard"
            icon={LayoutDashboard}
            active={pathname === "/dashboard"}
            pillLayoutId={pillLayoutId}
            onNavigate={onNavigate}
          />
        </div>

        <div>
          <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-widest text-ink-secondary/70">
            Leads
          </p>
          <div className="space-y-0.5">
            {leadTabs.map((tab) => (
              <NavPill
                key={tab.href}
                href={tab.href}
                label={tab.label}
                icon={tab.icon}
                active={pathname === tab.href}
                pillLayoutId={pillLayoutId}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        </div>

        <div className="mt-6">
          <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-widest text-ink-secondary/70">
            Customers
          </p>
          <div className="space-y-0.5">
            {customerTabs.map((tab) => (
              <NavPill
                key={tab.href}
                href={tab.href}
                label={tab.label}
                icon={tab.icon}
                active={pathname === tab.href}
                pillLayoutId={pillLayoutId}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        </div>

        {canSeeTeam && (
          <div className="mt-6">
            <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-widest text-ink-secondary/70">
              Admin
            </p>
            <div className="space-y-0.5">
              <NavPill
                href="/team"
                label="Team"
                icon={UserPlus}
                active={pathname?.startsWith("/team") ?? false}
                pillLayoutId={pillLayoutId}
                onNavigate={onNavigate}
              />
            </div>
          </div>
        )}

        {/* Own unlabelled group at the end. /settings itself isn't
            permission-gated, so every signed-in user sees this;
            the Permissions tab keeps its own server-side guard. Active on
            sub-page too, so the pill doesn't vanish on the matrix screen. */}
        <div className="mt-6 space-y-0.5">
          <NavPill
            href="/settings"
            label="Settings"
            icon={Settings}
            active={pathname?.startsWith("/settings") ?? false}
            pillLayoutId={pillLayoutId}
            onNavigate={onNavigate}
          />
        </div>
      </nav>

      {/* Bottom region: pinned, never scrolls out of view. */}
      <div className="shrink-0 border-t border-ink/10 pt-3">
        {/* Avatar, identity, and sign-out on one row. The identity block is
            min-w-0 + flex-1 so a long name truncates instead of pushing the
            icon button out of the card; both flanking elements are shrink-0. */}
        <div className="flex items-center gap-2.5 rounded-brand bg-white p-3 shadow-sm">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary">
            {initial}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-ink">{session?.user?.name}</p>
            <p className="truncate text-xs text-ink-secondary">
              {session?.user?.role ? ROLE_LABELS[session.user.role] : null}
            </p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            title="Sign out"
            aria-label="Sign out"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-brand text-ink-secondary transition-colors hover:bg-sidebar/70 hover:text-ink disabled:opacity-60"
          >
            <LogOut size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
