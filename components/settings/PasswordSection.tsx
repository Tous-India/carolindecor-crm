"use client";

import { useState } from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { RequiredMark } from "@/components/RequiredMark";
import {
  SettingsSection,
  StatusLine,
  inputClass,
  primaryButtonClass,
} from "@/components/settings/SettingsSection";

function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
        <RequiredMark />
      </label>
      <div className="relative mt-1">
        <input
          id={id}
          type={show ? "text" : "password"}
          required
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`${inputClass} pr-10`}
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          className="absolute inset-y-0 right-0 flex items-center pr-3 text-ink-secondary hover:text-ink"
          tabIndex={-1}
          aria-label={show ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
    </div>
  );
}

export function PasswordSection() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (next.length < 8) {
      setError("New password must be at least 8 characters");
      return;
    }
    if (next !== confirm) {
      setError("The new passwords don't match");
      return;
    }

    setSaving(true);
    const res = await fetch("/api/account/change-password", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ currentPassword: current, password: next }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);

    if (!res.ok) {
      setError(data.error ?? "Could not change your password");
      return;
    }
    setSuccess("Password changed.");
    setCurrent("");
    setNext("");
    setConfirm("");
  }

  return (
    <SettingsSection
      title="Password"
      description="Use at least 8 characters."
      icon={KeyRound}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <PasswordField
          id="current-password"
          label="Current password"
          value={current}
          onChange={(v) => {
            setCurrent(v);
            setSuccess(null);
          }}
          autoComplete="current-password"
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <PasswordField
            id="new-password"
            label="New password"
            value={next}
            onChange={(v) => {
              setNext(v);
              setSuccess(null);
            }}
            autoComplete="new-password"
          />
          <PasswordField
            id="confirm-password"
            label="Confirm new password"
            value={confirm}
            onChange={(v) => {
              setConfirm(v);
              setSuccess(null);
            }}
            autoComplete="new-password"
          />
        </div>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={saving || !current || !next || !confirm}
            className={primaryButtonClass}
          >
            {saving ? "Changing..." : "Change password"}
          </button>
          <StatusLine error={error} success={success} />
        </div>
      </form>
    </SettingsSection>
  );
}
