"use client";

import { useState } from "react";
import { Info, Mail } from "lucide-react";
import { SettingsSection, StatusLine } from "@/components/settings/SettingsSection";
import {
  EMAIL_PREFERENCE_KEYS,
  EMAIL_PREFERENCE_LABELS,
  type EmailPreferenceKey,
  type EmailPreferences,
} from "@/lib/emailPreferences";

export function EmailPreferencesSection({
  preferences,
  onChanged,
}: {
  preferences: EmailPreferences;
  onChanged: (prefs: EmailPreferences) => void;
}) {
  const [pending, setPending] = useState<EmailPreferenceKey | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(key: EmailPreferenceKey) {
    const next = { ...preferences, [key]: !preferences[key] };
    // Optimistic — a toggle should feel instant; revert if the save fails.
    onChanged(next);
    setError(null);
    setPending(key);

    const res = await fetch("/api/account/preferences", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ emailPreferences: { [key]: next[key] } }),
    });
    setPending(null);

    if (!res.ok) {
      onChanged(preferences);
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not save that preference");
    }
  }

  return (
    <SettingsSection
      title="Email notifications"
      description="Choose which events should email you."
      icon={Mail}
    >
      <div className="mb-4 flex items-start gap-2 rounded-brand bg-sky/60 px-3 py-2.5">
        <Info size={15} className="mt-0.5 shrink-0 text-ink-secondary" />
        <p className="text-xs text-ink-secondary">
          Email delivery isn&apos;t active yet — nothing is sent for any of these
          events. Your choices are saved now and will apply once delivery is
          switched on.
        </p>
      </div>

      <ul className="divide-y divide-ink/5">
        {EMAIL_PREFERENCE_KEYS.map((key) => (
          <li key={key} className="flex items-center justify-between gap-4 py-2.5">
            <label htmlFor={`pref-${key}`} className="text-sm text-ink">
              {EMAIL_PREFERENCE_LABELS[key]}
            </label>
            <button
              id={`pref-${key}`}
              type="button"
              role="switch"
              aria-checked={preferences[key]}
              aria-label={EMAIL_PREFERENCE_LABELS[key]}
              disabled={pending === key}
              onClick={() => toggle(key)}
              className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-60 ${
                preferences[key] ? "bg-primary" : "bg-ink/15"
              }`}
            >
              <span
                className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-all ${
                  preferences[key] ? "left-[18px]" : "left-0.5"
                }`}
              />
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-3">
        <StatusLine error={error} />
      </div>
    </SettingsSection>
  );
}
