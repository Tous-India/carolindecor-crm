"use client";

import { useState } from "react";
import { Check, Copy, ShieldCheck } from "lucide-react";
import { RequiredMark } from "@/components/RequiredMark";
import {
  SettingsSection,
  StatusLine,
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/settings/SettingsSection";

type Step =
  | { kind: "idle" }
  | { kind: "setup"; secret: string; qrDataUrl: string }
  | { kind: "codes"; codes: string[] }
  | { kind: "disabling" };

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          /* clipboard blocked — the value is visible on screen anyway */
        }
      }}
      className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:text-primary/80"
    >
      {copied ? <Check size={13} /> : <Copy size={13} />}
      {copied ? "Copied" : label}
    </button>
  );
}

export function TwoFactorSection({
  enabled,
  onChanged,
}: {
  enabled: boolean;
  onChanged: (enabled: boolean) => void;
}) {
  const [step, setStep] = useState<Step>({ kind: "idle" });
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  function reset() {
    setStep({ kind: "idle" });
    setToken("");
    setPassword("");
    setError(null);
  }

  async function startSetup() {
    setError(null);
    setSuccess(null);
    setBusy(true);
    const res = await fetch("/api/account/2fa/setup", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not start setup");
      return;
    }
    setStep({ kind: "setup", secret: data.secret, qrDataUrl: data.qrDataUrl });
  }

  async function confirmSetup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const res = await fetch("/api/account/2fa/enable", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: token.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not enable two-factor authentication");
      return;
    }
    setToken("");
    onChanged(true);
    setStep({ kind: "codes", codes: data.backupCodes ?? [] });
  }

  async function confirmDisable(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const res = await fetch("/api/account/2fa/disable", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error ?? "Could not turn off two-factor authentication");
      return;
    }
    onChanged(false);
    reset();
    setSuccess("Two-factor authentication is off.");
  }

  return (
    <SettingsSection
      title="Two-factor authentication"
      description="Require a code from your authenticator app when you sign in."
      icon={ShieldCheck}
      action={
        <span
          className={`shrink-0 rounded-brand px-2 py-1 text-[11px] font-semibold uppercase tracking-wide ${
            enabled ? "bg-success/15 text-success" : "bg-ink/5 text-ink-secondary"
          }`}
        >
          {enabled ? "On" : "Off"}
        </span>
      }
    >
      {step.kind === "idle" && (
        <div className="space-y-3">
          <p className="text-sm text-ink-secondary">
            {enabled
              ? "Your account is protected by an authenticator app. You'll be asked for a 6-digit code after your password."
              : "Add a second step to sign-in using any authenticator app — Google Authenticator, Authy, or 1Password."}
          </p>
          <div className="flex items-center gap-3">
            {enabled ? (
              <button
                type="button"
                onClick={() => {
                  setSuccess(null);
                  setStep({ kind: "disabling" });
                }}
                className={secondaryButtonClass}
              >
                Turn off
              </button>
            ) : (
              <button
                type="button"
                onClick={startSetup}
                disabled={busy}
                className={primaryButtonClass}
              >
                {busy ? "Preparing..." : "Set up"}
              </button>
            )}
            <StatusLine error={error} success={success} />
          </div>
        </div>
      )}

      {step.kind === "setup" && (
        <form onSubmit={confirmSetup} className="space-y-4">
          <ol className="space-y-4 text-sm text-ink-secondary">
            <li>
              <span className="font-medium text-ink">1. Scan this code</span> in your
              authenticator app.
              <div className="mt-2 inline-block rounded-brand border border-ink/10 bg-white p-2">
                {/* eslint-disable-next-line @next/next/no-img-element -- inline
                    data: URI generated server-side; nothing for the optimizer to do */}
                <img src={step.qrDataUrl} alt="Two-factor QR code" width={180} height={180} />
              </div>
            </li>
            <li>
              <span className="font-medium text-ink">Can&apos;t scan?</span> Enter this
              key manually:
              <div className="mt-1.5 flex flex-wrap items-center gap-3">
                <code className="break-all rounded-brand bg-background px-2.5 py-1.5 font-mono text-xs text-ink">
                  {step.secret}
                </code>
                <CopyButton text={step.secret} label="Copy key" />
              </div>
            </li>
          </ol>

          <div>
            <label htmlFor="totp" className="block text-sm font-medium text-ink">
              2. Enter the 6-digit code
              <RequiredMark />
            </label>
            <input
              id="totp"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className={`mt-1 max-w-[180px] font-mono tracking-[0.3em] ${inputClass}`}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy} className={primaryButtonClass}>
              {busy ? "Verifying..." : "Verify and turn on"}
            </button>
            <button type="button" onClick={reset} className={secondaryButtonClass}>
              Cancel
            </button>
            <StatusLine error={error} />
          </div>
        </form>
      )}

      {step.kind === "codes" && (
        <div className="space-y-3">
          <div className="rounded-brand bg-butter/60 px-3 py-2.5">
            <p className="text-sm font-medium text-ink">
              Two-factor authentication is on. Save your backup codes.
            </p>
            <p className="mt-1 text-xs text-ink-secondary">
              Each code works once, and they&apos;re shown only this time. Use one if
              you lose access to your authenticator app.
            </p>
          </div>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {step.codes.map((c) => (
              <li
                key={c}
                className="rounded-brand border border-ink/10 bg-background px-2 py-1.5 text-center font-mono text-xs text-ink"
              >
                {c}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-4">
            <CopyButton text={step.codes.join("\n")} label="Copy all codes" />
            <button type="button" onClick={reset} className={primaryButtonClass}>
              I&apos;ve saved them
            </button>
          </div>
        </div>
      )}

      {step.kind === "disabling" && (
        <form onSubmit={confirmDisable} className="space-y-4">
          <div>
            <label htmlFor="disable-password" className="block text-sm font-medium text-ink">
              Confirm your password to turn 2FA off
              <RequiredMark />
            </label>
            <input
              id="disable-password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={`mt-1 max-w-xs ${inputClass}`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy || !password} className={primaryButtonClass}>
              {busy ? "Turning off..." : "Turn off"}
            </button>
            <button type="button" onClick={reset} className={secondaryButtonClass}>
              Cancel
            </button>
            <StatusLine error={error} />
          </div>
        </form>
      )}
    </SettingsSection>
  );
}
