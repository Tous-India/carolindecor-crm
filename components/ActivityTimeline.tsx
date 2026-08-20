"use client";

import { useState } from "react";
import { Phone } from "lucide-react";
import { ActivityEntryRow } from "@/components/ActivityEntryRow";
import type { ActivityEntry } from "@/lib/types";

/**
 * The record's history, split into Calls and everything else.
 *
 * One list mixing "Reached, discussed island layout" with "Follow-up date
 * changed from none to 25/12/2026" buries the conversation history in
 * bookkeeping. The split is presentational only — the entries still live in
 * the single activityLog array on the record and are filtered here, so
 * nothing about the data model changes and no migration is needed.
 *
 * Calls leads because it answers the question people actually open this for:
 * what did we last say to them? Activity is the audit trail, consulted when
 * something looks wrong.
 *
 * Each tab offers the action that belongs to it — a note field on Activity,
 * "Log a call" on Calls — so the primary action always matches what you are
 * looking at.
 */
export function ActivityTimeline({
  entries,
  note,
  onNoteChange,
  onSubmitNote,
  submittingNote,
  onLogCall,
  inputClass,
}: {
  entries: ActivityEntry[];
  note: string;
  onNoteChange: (value: string) => void;
  onSubmitNote: (e: React.FormEvent) => void;
  submittingNote: boolean;
  /** Opens the call logger. Omitted where logging isn't offered. */
  onLogCall?: () => void;
  /** The host modal's input styling, so the field matches its surroundings. */
  inputClass: string;
}) {
  const [tab, setTab] = useState<"calls" | "activity">("calls");

  // Newest first, matching the single list this replaced.
  const sorted = [...entries].sort((a, b) => (a.date < b.date ? 1 : -1));
  const calls = sorted.filter((e) => e.type === "call");
  const activity = sorted.filter((e) => e.type !== "call");

  const shown = tab === "calls" ? calls : activity;

  /* Deliberately smaller than the page-level stage tabs: this is secondary
     navigation inside a modal, and matching the page tabs would make it
     compete with the record's own header. h-8 keeps it comfortably tappable
     without reading as a primary control. */
  function tabButton(key: "calls" | "activity", label: string, count: number) {
    const active = tab === key;
    return (
      <button
        type="button"
        onClick={() => setTab(key)}
        aria-pressed={active}
        className={`inline-flex h-8 items-center gap-1.5 rounded-brand px-2.5 text-xs font-medium transition-colors ${
          active ? "bg-white text-ink shadow-sm" : "text-ink-secondary hover:text-ink"
        }`}
      >
        {label}
        <span
          className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
            active ? "bg-primary/10 text-primary" : "bg-ink/5 text-ink-secondary"
          }`}
        >
          {count}
        </span>
      </button>
    );
  }

  return (
    <div>
      <div className="inline-flex items-center gap-0.5 rounded-brand bg-sidebar/60 p-0.5">
        {tabButton("calls", "Calls", calls.length)}
        {tabButton("activity", "Activity", activity.length)}
      </div>

      <ul className="mt-2 space-y-2">
        {shown.length === 0 ? (
          <p className="text-sm text-ink-secondary">
            {tab === "calls" ? "No calls logged yet." : "No activity yet."}
          </p>
        ) : (
          shown.map((entry) => <ActivityEntryRow key={entry._id} entry={entry} />)
        )}
      </ul>

      {tab === "activity" ? (
        <form onSubmit={onSubmitNote} className="mt-3 flex gap-2">
          <input
            value={note}
            onChange={(e) => onNoteChange(e.target.value)}
            placeholder="Add a note..."
            className={`flex-1 ${inputClass}`}
          />
          <button
            type="submit"
            disabled={submittingNote || !note.trim()}
            className="shrink-0 rounded-brand gradient-primary px-3 py-2 text-sm font-medium text-white shadow-sm"
          >
            {submittingNote ? "Adding..." : "Add"}
          </button>
        </form>
      ) : (
        onLogCall && (
          <button
            type="button"
            onClick={onLogCall}
            className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-brand border border-ink/10 bg-white px-3.5 text-sm font-medium text-ink shadow-sm hover:bg-sidebar/70"
          >
            <Phone size={15} className="text-primary" />
            Log a call
          </button>
        )
      )}
    </div>
  );
}
