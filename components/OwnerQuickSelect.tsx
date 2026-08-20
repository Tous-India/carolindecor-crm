"use client";

import { useState } from "react";
import { SelectField } from "@/components/SelectField";
import type { TeamMember } from "@/lib/types";
import { UNASSIGNED_LABEL } from "@/lib/constants";

/**
 * Inline owner picker for the leads and customers tables.
 *
 * Radix Select for the same reason the stage cell uses it: a native select
 * can't be styled inside its own option list, and — more importantly here —
 * the tables live inside `overflow: auto`, which clips an absolutely
 * positioned list. Radix portals the content to <body>, so the dropdown
 * escapes the scroll container instead of being cut off by it.
 *
 * The roster comes from the page, which already fetches ?assignable=1 for
 * the bulk reassign bar — that endpoint returns active users only, so a
 * deactivated one can never appear here.
 *
 * Without team.reassign the caller renders plain text instead of this; the
 * route enforces the same permission, so a crafted PATCH gets nowhere.
 */
export function OwnerQuickSelect({
  recordId,
  kind,
  ownerId,
  ownerName,
  members,
  onChanged,
}: {
  recordId: string;
  kind: "leads" | "customers";
  /** null once the owning member is removed from the team. */
  ownerId: string | null;
  ownerName: string | null;
  members: TeamMember[];
  /** Receives the updated record so the row can re-render in place. */
  onChanged: (updated: Record<string, unknown>) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState(false);

  async function handleChange(nextOwner: string) {
    if (nextOwner === ownerId || saving) return;
    setSaving(true);

    const res = await fetch(`/api/${kind}/${recordId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ owner: nextOwner }),
    });

    setSaving(false);
    if (!res.ok) return;

    const data = await res.json();
    // The route returns the saved record; use it rather than guessing, so the
    // owner's name comes from the populated document.
    onChanged((data.lead ?? data.customer) as Record<string, unknown>);
    setFlash(true);
    setTimeout(() => setFlash(false), 600);
  }

  // A member list that somehow lacks the current owner would otherwise show an
  // empty trigger; keep the name visible either way.
  const known = ownerId !== null && members.some((m) => m._id === ownerId);
  const unassigned = ownerId === null;

  return (
    <SelectField
      // "" reads as "no selection" to SelectField, which is exactly what an
      // unassigned record is; the placeholder then carries the label.
      value={ownerId ?? ""}
      onValueChange={handleChange}
      disabled={saving}
      placeholder={unassigned ? UNASSIGNED_LABEL : (ownerName ?? "")}
      ariaLabel={
        unassigned
          ? "Assign an owner (currently unassigned)"
          : `Change owner (currently ${ownerName})`
      }
      variant="inline"
      // The row underneath opens a detail modal on click.
      stopPropagation
      // Unassigned reads in the danger colour rather than as a blank cell —
      // an empty owner is a state someone has to act on, and a blank looks
      // like a rendering fault.
      triggerClassName={`inline-flex w-fit max-w-full cursor-pointer items-center gap-1 truncate whitespace-nowrap rounded-brand px-1.5 py-0.5 text-sm ring-1 ring-inset ring-transparent transition-colors hover:bg-sidebar/60 focus-visible:ring-1 focus-visible:ring-ink/25 disabled:cursor-wait disabled:opacity-70 ${
        unassigned ? "font-medium text-danger" : "text-ink-secondary hover:text-ink"
      } ${flash ? "bg-mint/60" : ""}`}
      options={
        // A roster that somehow lacks the current owner would leave the
        // trigger blank; carry them as an extra entry so the name still shows.
        known || unassigned
          ? members.map((m) => ({ value: m._id, label: m.name }))
          : [
              { value: ownerId as string, label: ownerName ?? "Unknown" },
              ...members.map((m) => ({ value: m._id, label: m.name })),
            ]
      }
    />
  );
}
