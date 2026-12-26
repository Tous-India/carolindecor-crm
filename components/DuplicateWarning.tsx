"use client";

import { AlertTriangle, ExternalLink } from "lucide-react";
import { duplicateHref, type DuplicateMatch } from "@/lib/duplicates";

/**
 * Shows what an existing mobile number matched.
 *
 * Matches the viewer may open are links. They open in a new tab so a
 * half-filled form isn't thrown away by following one. Matches outside the
 * viewer's scope say only that the number belongs to someone else's record:
 * the server already withheld their name and id (lib/duplicates).
 */
export function DuplicateMatchList({
  matches,
  inline = false,
}: {
  matches: DuplicateMatch[];
  /** Run the matches together as a sentence, for the import preview. */
  inline?: boolean;
}) {
  const items = matches.map((m, i) => {
    const noun = m.kind === "lead" ? "lead" : "customer";
    if (!m.visible) {
      return (
        <span key={`hidden-${i}`}>
          an existing {noun} owned by another team member
        </span>
      );
    }
    return (
      <a
        key={m.id}
        href={duplicateHref(m)}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
      >
        {noun === "lead" ? "Lead" : "Customer"}: {m.name}
        {m.kind === "lead" && m.stage ? ` (${m.stage})` : ""}
        <ExternalLink size={11} />
      </a>
    );
  });

  if (inline) {
    return (
      <span>
        matches{" "}
        {items.map((item, i) => (
          <span key={i}>
            {i > 0 && ", "}
            {item}
          </span>
        ))}
      </span>
    );
  }

  return (
    <ul className="mt-1.5 space-y-1 text-sm">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

/**
 * Where a form's save-time messages go: between its scrolling fields and its
 * Cancel / Save buttons, outside the scroll. Anything that appears because the
 * user pressed Save must appear next to that button — at the end of a long
 * scrolling form it would be out of sight, and the click would seem to do
 * nothing. Capped and scrollable itself so a long list of matches can't push
 * the buttons off a short screen.
 */
export function FormFooterMessages({ children }: { children: React.ReactNode }) {
  return (
    <div className="max-h-[35dvh] shrink-0 space-y-2 overflow-y-auto border-t border-ink/10 px-6 py-3">
      {children}
    </div>
  );
}

/**
 * The warning an add or edit form shows when the server answers 409 with
 * duplicates. Saving is still possible — "Save anyway" resends with
 * allowDuplicate, which is the only way past the server's check.
 */
export function DuplicateWarning({
  id,
  matches,
  onSaveAnyway,
  busy,
}: {
  /** So the phone field can point at it with aria-describedby. */
  id?: string;
  matches: DuplicateMatch[];
  onSaveAnyway: () => void;
  busy?: boolean;
}) {
  // role="alert": screen readers announce it the moment it appears, which is
  // right after the user pressed Add — the same moment a sighted user sees it.
  return (
    <div id={id} className="rounded-brand border border-warning/30 bg-warning/10 p-3" role="alert">
      {/* Save anyway sits beside the message, above the list: a number with
          several matches makes the list long, and on a short screen the
          area this sits in scrolls — the button must not be the part that
          scrolls out of sight. */}
      <div className="flex items-start justify-between gap-3">
        <p className="flex items-start gap-2 text-sm text-ink">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning" />
          <span>This mobile number is already in the CRM.</span>
        </p>
        <button
          type="button"
          onClick={onSaveAnyway}
          disabled={busy}
          className="shrink-0 whitespace-nowrap rounded-brand border border-ink/15 bg-white px-3 py-1.5 text-sm font-medium text-ink hover:bg-sidebar disabled:opacity-60"
        >
          {busy ? "Saving..." : "Save anyway"}
        </button>
      </div>
      <DuplicateMatchList matches={matches} />
    </div>
  );
}
