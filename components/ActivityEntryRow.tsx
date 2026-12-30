"use client";

import { useState } from "react";
import { Pencil, Phone, Trash2 } from "lucide-react";
import { SelectField, toOptions } from "@/components/SelectField";
import { useConfirm } from "@/components/ConfirmDialog";
import { callNotes, MAX_ENTRY_LENGTH } from "@/lib/activityEntries";
import { CALL_OUTCOMES, CALL_OUTCOME_COLORS, type CallOutcome } from "@/lib/constants";
import type { ActivityEntry } from "@/lib/types";
import { formatDateTime, humaniseDatesInText } from "@/lib/formatDate";

/** What the server sends back after an edit or a delete. */
export type ActivityChange = { activityLog: ActivityEntry[]; lastContactedAt?: string | null };

const inputClass =
  "block w-full rounded-brand border border-ink/10 bg-white px-3 py-2 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";

/**
 * One row of a record's activity timeline, shared by the Lead and Customer
 * detail modals so the two can't drift.
 *
 * Call entries read differently from notes: a phone icon and the outcome as
 * a badge, so a timeline of mostly-notes stays scannable for "did we reach
 * them?". The outcome is stored on the entry, not parsed back out of the
 * text.
 */
export function ActivityEntryRow({
  entry,
  url,
  onChanged,
}: {
  entry: ActivityEntry;
  /** Where this entry is edited, or null when this person may not. */
  url: string | null;
  onChanged: (change: ActivityChange) => void;
}) {
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isCall = entry.type === "call";
  const outcome = entry.outcome as CallOutcome | null | undefined;
  // The stored text leads with the outcome so it still reads standalone
  // elsewhere; here the badge carries it.
  const body = isCall ? callNotes(entry) : entry.text;

  async function send(method: "PATCH" | "DELETE", values: object = {}) {
    if (!url) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, previousText: entry.text }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "Could not save. Try again.");
      setEditing(false);
      onChanged(data);
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const ok = await confirm({
      title: isCall ? "Delete this call?" : "Delete this note?",
      message: "It goes from the timeline. The audit log keeps what it said and who deleted it.",
      destructive: true,
    });
    if (ok) await send("DELETE");
  }

  const iconButton =
    "inline-flex h-8 w-8 items-center justify-center rounded-brand text-ink-secondary disabled:opacity-60";

  return (
    <li
      className={`rounded-brand px-3 py-2 text-sm text-ink ${
        isCall ? "bg-primary/[0.06] ring-1 ring-inset ring-primary/15" : "bg-sidebar/40"
      }`}
    >
      {editing ? (
        <EditEntry entry={entry} busy={busy} onSave={(values) => send("PATCH", values)} onCancel={() => setEditing(false)} />
      ) : (
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            {isCall && (
              <div className="mb-1 flex flex-wrap items-center gap-1.5">
                <Phone size={13} className="shrink-0 text-primary" />
                {outcome && (
                  <span
                    className={`rounded-brand px-1.5 py-0.5 text-[11px] font-medium ${CALL_OUTCOME_COLORS[outcome]}`}
                  >
                    {outcome}
                  </span>
                )}
                {typeof entry.durationMinutes === "number" && (
                  <span className="font-mono text-[11px] text-ink-secondary">{entry.durationMinutes} min</span>
                )}
              </div>
            )}

            {/* Entries written before dates moved to DD/MM/YYYY still hold an ISO
                date in their stored text — see humaniseDatesInText. */}
            {body && <p className="whitespace-pre-line break-words">{humaniseDatesInText(body)}</p>}

            <p className="mt-0.5 text-xs text-ink-secondary">
              {formatDateTime(entry.date)}
              {entry.editedAt && ` · edited by ${entry.editedByName}, ${formatDateTime(entry.editedAt)}`}
            </p>
          </div>
          {url && (
            <div className="-mr-1.5 flex shrink-0">
              <button
                type="button"
                disabled={busy}
                aria-label={isCall ? "Edit call" : "Edit note"}
                onClick={() => {
                  setError(null);
                  setEditing(true);
                }}
                className={`${iconButton} hover:bg-white hover:text-ink`}
              >
                <Pencil size={14} />
              </button>
              <button
                type="button"
                disabled={busy}
                aria-label={isCall ? "Delete call" : "Delete note"}
                onClick={() => void remove()}
                className={`${iconButton} hover:bg-danger/10 hover:text-danger`}
              >
                <Trash2 size={14} />
              </button>
            </div>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-1 text-xs text-danger">
          {error}
        </p>
      )}
    </li>
  );
}

function EditEntry({
  entry,
  busy,
  onSave,
  onCancel,
}: {
  entry: ActivityEntry;
  busy: boolean;
  onSave: (values: object) => void;
  onCancel: () => void;
}) {
  const isCall = entry.type === "call";
  const [text, setText] = useState(isCall ? callNotes(entry) : entry.text);
  const [outcome, setOutcome] = useState<string>(entry.outcome ?? CALL_OUTCOMES[0]);
  const [minutes, setMinutes] = useState(entry.durationMinutes?.toString() ?? "");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(isCall ? { text, outcome, durationMinutes: minutes } : { text });
      }}
      className="space-y-2"
    >
      {isCall && (
        <div className="grid grid-cols-[1fr_6.5rem] gap-2">
          <SelectField
            ariaLabel="Call outcome"
            value={outcome}
            onValueChange={setOutcome}
            options={toOptions(CALL_OUTCOMES)}
            triggerClassName="h-10"
          />
          <input
            aria-label="Duration in minutes"
            type="number"
            min={0}
            max={1440}
            placeholder="Minutes"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            className={`${inputClass} font-mono`}
          />
        </div>
      )}
      <textarea
        aria-label={isCall ? "Call notes" : "Note"}
        rows={3}
        autoFocus
        maxLength={MAX_ENTRY_LENGTH}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className={inputClass}
      />
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-brand px-3 py-1.5 text-sm font-medium text-ink-secondary hover:bg-white"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || (!isCall && !text.trim())}
          className="rounded-brand gradient-primary px-3 py-1.5 text-sm font-medium shadow-sm disabled:opacity-60"
        >
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
