"use client";

import { useState } from "react";
import { UserRound } from "lucide-react";
import { RequiredMark } from "@/components/RequiredMark";
import {
  SettingsSection,
  StatusLine,
  inputClass,
  primaryButtonClass,
} from "@/components/settings/SettingsSection";
import type { AccountProfile } from "@/components/settings/SettingsTabs";

export function ProfileSection({
  profile,
  onSaved,
}: {
  profile: AccountProfile;
  onSaved: (name: string) => void;
}) {
  const [name, setName] = useState(profile.name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const dirty = name.trim() !== profile.name;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSaving(true);

    const res = await fetch("/api/account/profile", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: name.trim() }),
    });
    const data = await res.json().catch(() => ({}));

    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "Could not save your profile");
      return;
    }
    setSuccess("Profile updated.");
    onSaved(data.profile?.name ?? name.trim());
  }

  return (
    <SettingsSection
      title="Profile"
      description="How your name appears across the app."
      icon={UserRound}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="profile-name" className="block text-sm font-medium text-ink">
            Name
            <RequiredMark />
          </label>
          <input
            id="profile-name"
            required
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setSuccess(null);
            }}
            className={`mt-1 ${inputClass}`}
          />
        </div>

        {/* Email and role are identity/permission fields — changing them here
            would bypass the team-management flow, so they're read-only. */}
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <span className="block text-sm font-medium text-ink">Email</span>
            <p className="mt-1 truncate rounded-brand bg-background px-3 py-2 text-sm text-ink-secondary">
              {profile.email}
            </p>
          </div>
          <div>
            <span className="block text-sm font-medium text-ink">Role</span>
            <p className="mt-1 rounded-brand bg-background px-3 py-2 text-sm capitalize text-ink-secondary">
              {profile.role.replace("_", " ")}
            </p>
          </div>
        </div>
        <p className="text-xs text-ink-secondary">
          Your email and role are managed by an administrator.
        </p>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={saving || !dirty || !name.trim()}
            className={primaryButtonClass}
          >
            {saving ? "Saving..." : "Save changes"}
          </button>
          <StatusLine error={error} success={success} />
        </div>
      </form>
    </SettingsSection>
  );
}
