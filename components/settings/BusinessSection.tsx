"use client";

import { useState } from "react";
import { Briefcase } from "lucide-react";
import { LoadError } from "@/components/LoadError";
import { Skeleton } from "@/components/Skeleton";
import { useReloadSettings } from "@/components/providers/SettingsProvider";
import {
  inputClass,
  primaryButtonClass,
  SettingsSection,
  StatusLine,
} from "@/components/settings/SettingsSection";
import { COMPANY_FIELDS, FORECAST_STAGES, type BusinessSettings } from "@/lib/businessSettings";
import { PAYMENT_STAGES } from "@/lib/constants";
import { fetchJson } from "@/lib/fetchJson";
import { formatDateTime } from "@/lib/formatDate";
import { clearResourceCache, useCachedResource } from "@/lib/useCachedResource";

type Payload = {
  version: number;
  settings: BusinessSettings;
  changes: { _id: string; by: string; detail: string; at: string }[];
} | null;

/** Settings → Business. */
export function BusinessSection() {
  const { data, loadFailed, isRefreshing, refresh } = useCachedResource<Payload>(
    "settings:business",
    (signal) => fetchJson("/api/settings/business", signal),
    null
  );
  const [saved, setSaved] = useState(false);

  if (loadFailed) return <LoadError what="the business settings" onRetry={refresh} />;
  if (!data) {
    return (
      <div role="status" aria-label="Loading the business settings" className="space-y-4">
        <Skeleton className="h-52 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }
  return (
    <div className="space-y-5">
      {/* Keyed on the version: after a save the form starts from what was saved. */}
      <BusinessForm
        key={data.version}
        version={data.version}
        settings={data.settings}
        justSaved={saved}
        waiting={isRefreshing}
        onEdit={() => setSaved(false)}
        onSaved={() => {
          setSaved(true);
          clearResourceCache();
          refresh();
        }}
      />
      {data.changes.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-ink-secondary">
            Recent changes ({data.changes.length})
          </summary>
          <ul className="mt-2 space-y-2 text-sm">
            {data.changes.map((c) => (
              <li key={c._id}>
                <p className="break-words text-ink">{c.detail}</p>
                <p className="text-xs text-ink-secondary">
                  {c.by} · {formatDateTime(c.at)}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

const asText = <K extends string>(values: Record<K, number>) =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)])) as Record<K, string>;

function BusinessForm({
  version,
  settings,
  justSaved,
  waiting,
  onEdit,
  onSaved,
}: {
  version: number;
  settings: BusinessSettings;
  justSaved: boolean;
  /** The saved version is on its way: saving now would send the old one. */
  waiting: boolean;
  onEdit: () => void;
  onSaved: () => void;
}) {
  const reloadSettings = useReloadSettings();
  const [form, setForm] = useState({
    stagePercents: asText(settings.stagePercents),
    forecastPercents: asText(settings.forecastPercents),
    stuckDays: String(settings.stuckDays),
    company: settings.company,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    onEdit();
  };
  const total = Math.round(PAYMENT_STAGES.reduce((sum, s) => sum + (Number(form.stagePercents[s]) || 0), 0) * 100) / 100;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/business", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version, settings: form }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "Could not save these settings.");
      void reloadSettings();
      onSaved();
    } catch {
      setError("Could not reach the server. Reload to see whether the change was saved.");
    } finally {
      setSaving(false);
    }
  }

  const heading = "text-sm font-semibold text-ink";
  const hint = "mt-0.5 text-xs text-ink-secondary";
  const label = "mb-1 block text-sm font-medium text-ink";
  const number = `${inputClass} font-mono`;

  return (
    <SettingsSection title="Business settings" description="Used across the CRM as soon as you save." icon={Briefcase}>
      <form onSubmit={save} className="space-y-6">
        <fieldset>
          <legend className={heading}>Default payment percentages</legend>
          <p className={hint}>For new projects only. Projects already saved keep their own schedule.</p>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {PAYMENT_STAGES.map((s) => (
              <div key={s} className="flex min-w-0 flex-col justify-end">
                <label htmlFor={`stage-${s}`} className={label}>
                  {s}
                </label>
                <input
                  id={`stage-${s}`}
                  inputMode="decimal"
                  value={form.stagePercents[s]}
                  onChange={(e) => change({ stagePercents: { ...form.stagePercents, [s]: e.target.value } })}
                  className={number}
                />
              </div>
            ))}
          </div>
          <p className={`mt-1.5 text-xs ${total === 100 ? "text-ink-secondary" : "text-danger"}`}>
            Total {total}%{total === 100 ? "" : ". It must be 100."}
          </p>
        </fieldset>

        <fieldset>
          <legend className={heading}>Forecast percentages</legend>
          <p className={hint}>The chance of winning a lead at each stage, for the forecast in Reports.</p>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {FORECAST_STAGES.map((s) => (
              <div key={s} className="flex min-w-0 flex-col justify-end">
                <label htmlFor={`forecast-${s}`} className={label}>
                  {s}
                </label>
                <input
                  id={`forecast-${s}`}
                  inputMode="decimal"
                  value={form.forecastPercents[s]}
                  onChange={(e) => change({ forecastPercents: { ...form.forecastPercents, [s]: e.target.value } })}
                  className={number}
                />
              </div>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor="stuck-days" className={heading}>
            Days for Stuck
          </label>
          <p className={hint}>An open lead nobody has contacted or updated for more than this many days.</p>
          <input
            id="stuck-days"
            inputMode="numeric"
            value={form.stuckDays}
            onChange={(e) => change({ stuckDays: e.target.value })}
            className={`${number} mt-2 !w-28`}
          />
        </div>

        <fieldset className="space-y-3">
          <legend className={heading}>On the payment statement</legend>
          <p className={hint}>Also used in the WhatsApp payment summary. A blank phone, address or thank-you line is left out.</p>
          {COMPANY_FIELDS.map(([key, text, max]) => (
            <div key={key}>
              <label htmlFor={`company-${key}`} className={label}>
                {text}
              </label>
              <input
                id={`company-${key}`}
                maxLength={max}
                value={form.company[key]}
                onChange={(e) => change({ company: { ...form.company, [key]: e.target.value } })}
                className={inputClass}
              />
            </div>
          ))}
        </fieldset>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={saving || waiting} className={`${primaryButtonClass} disabled:opacity-60`}>
            {saving ? "Saving…" : "Save settings"}
          </button>
          <div role="status">
            <StatusLine error={error} success={justSaved ? "Saved." : null} />
          </div>
        </div>
      </form>
    </SettingsSection>
  );
}
