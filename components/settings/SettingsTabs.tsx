"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Briefcase, KeyRound, ListChecks, Mail, ShieldCheck, UserRound, SlidersHorizontal } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { ProfileSection } from "@/components/settings/ProfileSection";
import { PasswordSection } from "@/components/settings/PasswordSection";
import { TwoFactorSection } from "@/components/settings/TwoFactorSection";
import { EmailPreferencesSection } from "@/components/settings/EmailPreferencesSection";
import { BusinessSection } from "@/components/settings/BusinessSection";
import { ListsSection } from "@/components/settings/ListsSection";
import { PermissionsSection } from "@/components/settings/PermissionsSection";
import type { Role } from "@/lib/constants";
import { DEFAULT_EMAIL_PREFERENCES, type EmailPreferences } from "@/lib/emailPreferences";

export type AccountProfile = {
  name: string;
  email: string;
  role: Role;
  twoFactorEnabled: boolean;
  emailPreferences: EmailPreferences;
};

const TABS = [
  { id: "profile", label: "Profile", icon: UserRound },
  { id: "password", label: "Password", icon: KeyRound },
  { id: "2fa", label: "Two-Factor Authentication", shortLabel: "Two-Factor", icon: ShieldCheck },
  { id: "email", label: "Email Preferences", shortLabel: "Email", icon: Mail },
  { id: "lists", label: "Lists", icon: ListChecks },
  { id: "business", label: "Business", icon: Briefcase },
  { id: "permissions", label: "Role templates", icon: SlidersHorizontal },
] as const;

/** Shown only to someone who holds permissions.manage. */
const ADMIN_TABS: readonly string[] = ["lists", "business", "permissions"];

type TabId = (typeof TABS)[number]["id"];

function TabButton({
  active,
  label,
  icon: Icon,
  onClick,
}: {
  active: boolean;
  label: string;
  icon: LucideIcon;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      // Mirrors the sidebar's active item: an outline in the brand green
      // rather than a filled slab. This is secondary nav inside a page, so it
      // stays lighter than the sidebar and never becomes a black band.
      className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-brand px-3 py-2 text-left text-sm transition-colors md:w-full ${
        active
          ? "border border-grad-blue bg-grad-blue/[0.06] font-medium text-grad-blue"
          : "border border-transparent text-ink-secondary hover:bg-primary/10 hover:text-ink"
      }`}
    >
      <Icon size={16} className="shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  );
}

export function SettingsTabs({
  canManagePermissions,
  initialTab,
}: {
  /** Resolved server-side; the Admin tabs are hidden AND guarded. */
  canManagePermissions: boolean;
  initialTab: TabId;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { update: updateSession } = useSession();

  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const visibleTabs = TABS.filter(
    (t) => !ADMIN_TABS.includes(t.id) || canManagePermissions
  );

  const param = searchParams.get("tab");
  const active: TabId =
    visibleTabs.find((t) => t.id === param)?.id ?? initialTab;

  useEffect(() => {
    fetch("/api/account/profile")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("load failed"))))
      .then(({ profile }: { profile: AccountProfile }) =>
        setProfile({
          ...profile,
          // Merge over defaults so a user created before a preference existed
          // still renders every toggle.
          emailPreferences: { ...DEFAULT_EMAIL_PREFERENCES, ...profile.emailPreferences },
        })
      )
      .catch(() =>
        setLoadError("Could not load your account settings. Refresh to try again.")
      );
  }, []);

  function selectTab(id: TabId) {
    // The tab lives in the URL so a section is linkable and survives refresh.
    router.replace(`/settings?tab=${id}`, { scroll: false });
  }

  const heading = TABS.find((t) => t.id === active)?.label ?? "Settings";

  return (
    // Desktop gets its own height boundary: 100vh minus the shell's md:py-6
    // (24px top + 24px bottom). Inside it only the right panel scrolls, so
    // the heading and tab column simply never move.
    //
    // This replaces an earlier position:sticky attempt, which could not work
    // here: the shell's <main> carries overflow-x-hidden, which makes it a
    // scroll container, so a sticky child sticks relative to main rather than
    // to the page scroll and slides away regardless of its offset.
    //
    // Below md there is no height bound at all — the page scrolls normally
    // and the tab row is sticky instead, so no nested scrolling is created.
    <div className="flex flex-col gap-5 md:h-[calc(100vh-3rem)] md:overflow-hidden">
      <div className="shrink-0">
        <h1 className="font-heading text-xl font-semibold text-ink">Settings</h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Manage your profile, password, and account security.
        </p>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-5 md:flex-row md:gap-6">
        {/* Below md the tabs become a horizontal scroll strip, the same
            pattern as the stage tabs on All Leads.

            On desktop it needs no sticky at all — the parent is height-bounded
            and only the content panel scrolls, so the column is simply static
            and always visible.

            On mobile it stays sticky at top-14 (clearing the 56px fixed top
            bar) with bg-background so content doesn't scroll through it, at
            --z-sticky: below the top bar, above page content. */}
        <nav
          aria-label="Settings sections"
          className="pipeline-scroll -mx-1 sticky top-14 z-[var(--z-sticky)] flex shrink-0 gap-1.5 overflow-x-auto bg-background px-1 py-2 md:static md:mx-0 md:w-[210px] md:flex-col md:gap-0.5 md:self-start md:overflow-visible md:bg-transparent md:px-0 md:py-0"
        >
          {visibleTabs.map((tab) => (
            <TabButton
              key={tab.id}
              active={active === tab.id}
              label={"shortLabel" in tab ? tab.shortLabel : tab.label}
              icon={tab.icon}
              onClick={() => selectTab(tab.id)}
            />
          ))}
        </nav>

        {/* The only scrolling region on desktop, using the same slim
            palette-matched scrollbar as the sidebar nav. pr-1 keeps content
            off the bar. On mobile it has no bound and scrolls with the page. */}
        <div className="nav-scroll min-w-0 flex-1 md:overflow-y-auto md:pr-1">
          <h2 className="sr-only">{heading}</h2>

          {loadError ? (
            <p className="text-sm text-danger">{loadError}</p>
          ) : !profile ? (
            <div className="h-64 animate-pulse rounded-brand border border-ink/5 bg-white shadow-sm" />
          ) : (
            <div className="max-w-2xl">
              {active === "profile" && (
                <ProfileSection
                  profile={profile}
                  onSaved={(name) => {
                    setProfile((p) => (p ? { ...p, name } : p));
                    // Keep the sidebar user card in sync with the new name.
                    void updateSession();
                  }}
                />
              )}

              {active === "password" && <PasswordSection />}

              {active === "2fa" && (
                <TwoFactorSection
                  enabled={profile.twoFactorEnabled}
                  onChanged={(enabled) =>
                    setProfile((p) => (p ? { ...p, twoFactorEnabled: enabled } : p))
                  }
                />
              )}

              {active === "email" && (
                <EmailPreferencesSection
                  preferences={profile.emailPreferences}
                  onChanged={(emailPreferences) =>
                    setProfile((p) => (p ? { ...p, emailPreferences } : p))
                  }
                />
              )}

              {active === "lists" && canManagePermissions && <ListsSection />}
              {active === "business" && canManagePermissions && <BusinessSection />}

              {/* Rendered only when the server said so. The matrix API
                  enforces permissions.manage independently, so a forced
                  ?tab=permissions gains nothing even if this slipped. */}
              {active === "permissions" && canManagePermissions && (
                <div className="max-w-none">
                  <PermissionsSection />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
