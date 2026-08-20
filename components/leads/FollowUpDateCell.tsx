"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSession } from "next-auth/react";
import { CalendarDays, Loader2 } from "lucide-react";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import type { LeadClient, OwnerRef } from "@/lib/types";
import { formatDate } from "@/lib/formatDate";

/** ISO date-only string for an <input type="date">. */
function toInputValue(value?: string | null) {
  return value ? new Date(value).toISOString().slice(0, 10) : "";
}

/**
 * True only for a fully-typed date.
 *
 * `<input type="date">` fires change on every keystroke, so typing a year
 * emits "0002-08-09", "0020-08-09", "0202-08-09" before "2026-08-09". Saving
 * on any of those wrote a nonsense year and closed the popover before the
 * user had finished typing. The year bound is what makes a partial entry
 * non-committal.
 */
function isCompleteDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  return year >= 1900 && year <= 2999;
}

/**
 * The Next Follow-up cell, editable in place.
 *
 * Opens a small popover rather than a modal — changing a date is a one-field
 * edit and shouldn't interrupt the list. The popover is portalled to <body>
 * because the table scrolls horizontally inside an overflow container, which
 * would otherwise clip it.
 *
 * Editing is offered only to someone who could actually save: the owner, or
 * a role with leads.edit_any. That mirrors the API — a Sales Executive
 * PATCHing someone else's lead gets a 403 either way; this just avoids
 * showing an affordance that would fail.
 */
export function FollowUpDateCell({
  lead,
  onChanged,
  children,
}: {
  lead: LeadClient;
  onChanged: (updated: LeadClient) => void;
  /** Custom label (the Follow-ups page adds a relative "3 days overdue"). */
  children?: React.ReactNode;
}) {
  const { data: session } = useSession();
  const { can } = usePermissions();

  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ top: number; left: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(false);
  const [value, setValue] = useState(() => toInputValue(lead.nextFollowUpDate));

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ownerId =
    typeof lead.owner === "string" ? lead.owner : (lead.owner as OwnerRef)?._id;
  const editable = can("leads.edit_any") || ownerId === session?.user?.id;

  // Drop a pending save if the popover closes first, so a half-typed value
  // can't land after the user has moved on.
  useEffect(() => {
    if (open) return;
    if (debounce.current) clearTimeout(debounce.current);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      const t = e.target as Node;
      if (!triggerRef.current?.contains(t) && !panelRef.current?.contains(t)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const label = children ?? (
    lead.nextFollowUpDate ? (
      formatDate(lead.nextFollowUpDate)
    ) : (
      <span className="text-ink-secondary/60">Set date</span>
    )
  );

  if (!editable) {
    return <span>{lead.nextFollowUpDate || children ? label : "-"}</span>;
  }

  function toggle(e: React.MouseEvent) {
    // The row itself opens the detail modal.
    e.stopPropagation();
    if (!open) {
      const r = triggerRef.current?.getBoundingClientRect();
      if (r) setAnchor({ top: r.bottom + 6, left: r.left });
      setValue(toInputValue(lead.nextFollowUpDate));
      setSaved(false);
      setError(false);
    }
    setOpen((v) => !v);
  }

  async function save(next: string) {
    setError(false);
    setSaved(false);
    setSaving(true);

    const res = await fetch(`/api/leads/${lead._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nextFollowUpDate: next || null }),
    });

    setSaving(false);

    if (!res.ok) {
      setError(true);
      return;
    }

    const data = await res.json();
    onChanged(data.lead);
    // Deliberately left open: closing here is what made the popover vanish
    // mid-entry. The user closes it — by picking from the calendar (which
    // blurs), pressing Escape, or clicking away.
    setSaved(true);
  }

  /**
   * Commit only a complete date, and only once typing has settled. The
   * calendar picker produces a complete value in one change, so it still
   * feels immediate; typing gets a moment to finish the year.
   */
  function handleChange(next: string) {
    setValue(next);
    setSaved(false);
    setError(false);

    if (debounce.current) clearTimeout(debounce.current);

    if (next === "") return; // clearing is explicit, via the button below
    if (!isCompleteDate(next)) return;

    debounce.current = setTimeout(() => void save(next), 600);
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-label={
          lead.nextFollowUpDate ? "Change follow-up date" : "Set follow-up date"
        }
        className="inline-flex items-center gap-1.5 rounded-brand px-1.5 py-0.5 text-left transition-colors hover:bg-primary/10"
      >
        {saving ? <Loader2 size={12} className="animate-spin" /> : <CalendarDays size={12} className="text-ink-secondary/70" />}
        <span>{label}</span>
      </button>

      {typeof document !== "undefined" &&
        open &&
        createPortal(
          <div
            ref={panelRef}
            style={{ top: anchor?.top ?? 0, left: anchor?.left ?? 0 }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-[var(--z-popover)] w-56 rounded-brand border border-ink/10 bg-white p-3 shadow-lg"
          >
            <label
              htmlFor={`followup-${lead._id}`}
              className="block text-xs font-medium text-ink"
            >
              Next follow-up
            </label>
            <input
              id={`followup-${lead._id}`}
              type="date"
              autoFocus
              value={value}
              min="1900-01-01"
              max="2999-12-31"
              disabled={saving}
              onChange={(e) => handleChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                if (debounce.current) clearTimeout(debounce.current);
                if (isCompleteDate(value)) void save(value);
              }}
              onBlur={() => {
                // Committing on blur too means a complete date is never lost
                // just because the user clicked away before the debounce.
                if (!isCompleteDate(value)) return;
                if (value === toInputValue(lead.nextFollowUpDate)) return;
                if (debounce.current) clearTimeout(debounce.current);
                void save(value);
              }}
              className="mt-1 block w-full rounded-brand border border-ink/10 px-2 py-1.5 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
            />
            {error ? (
              <p className="mt-1.5 text-xs text-danger">
                Couldn&apos;t save. You may not have access to this lead.
              </p>
            ) : saving ? (
              <p className="mt-1.5 text-xs text-ink-secondary">Saving...</p>
            ) : saved ? (
              <p className="mt-1.5 text-xs text-success">Saved</p>
            ) : (
              <p className="mt-1.5 text-xs text-ink-secondary/70">
                Saves once the full date is entered.
              </p>
            )}
            {lead.nextFollowUpDate && (
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  if (debounce.current) clearTimeout(debounce.current);
                  setValue("");
                  void save("");
                }}
                className="mt-2 w-full rounded-brand border border-ink/10 px-2 py-1 text-xs font-medium text-ink-secondary hover:bg-sidebar/70 disabled:opacity-60"
              >
                Clear date
              </button>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
