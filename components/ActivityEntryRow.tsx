"use client";

import { Phone } from "lucide-react";
import { CALL_OUTCOME_COLORS, type CallOutcome } from "@/lib/constants";
import type { ActivityEntry } from "@/lib/types";
import { formatDateTime, humaniseDatesInText } from "@/lib/formatDate";

/**
 * One row of a record's activity timeline, shared by the Lead and Customer
 * detail modals so the two can't drift.
 *
 * Call entries read differently from notes: a phone icon and the outcome as
 * a badge, so a timeline of mostly-notes stays scannable for "did we reach
 * them?". The outcome is stored on the entry, not parsed back out of the
 * text.
 */
export function ActivityEntryRow({ entry }: { entry: ActivityEntry }) {
  const isCall = entry.type === "call";
  const outcome = entry.outcome as CallOutcome | null | undefined;

  // The stored text leads with the outcome so it still reads standalone
  // elsewhere; here the badge carries it, so strip the duplicate prefix.
  const body = (() => {
    if (!isCall || !outcome) return entry.text;
    const withoutOutcome = entry.text.startsWith(outcome)
      ? entry.text.slice(outcome.length)
      : entry.text;
    return withoutOutcome.replace(/^\s*(·\s*\d+\s*min)?\s*(—\s*)?/, "").trim();
  })();

  return (
    <li
      className={`rounded-brand px-3 py-2 text-sm text-ink ${
        isCall ? "bg-primary/[0.06] ring-1 ring-inset ring-primary/15" : "bg-sidebar/40"
      }`}
    >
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
            <span className="font-mono text-[11px] text-ink-secondary">
              {entry.durationMinutes} min
            </span>
          )}
        </div>
      )}

      {/* Entries written before dates moved to DD/MM/YYYY still hold an ISO
          date in their stored text — see humaniseDatesInText. */}
      {body && <p>{humaniseDatesInText(body)}</p>}

      <p className="mt-0.5 text-xs text-ink-secondary">
        {formatDateTime(entry.date)}
      </p>
    </li>
  );
}
