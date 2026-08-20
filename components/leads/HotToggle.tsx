"use client";

import { Flame } from "lucide-react";
import type { LeadClient } from "@/lib/types";

/**
 * Flips a lead's hot flag, saving immediately.
 *
 * Optimistic: the flame flips at once and reverts if the PATCH fails —
 * marking a lead hot is a rapid triage gesture, and waiting on a round trip
 * for each one makes working down a list feel broken. The server logs the
 * change to the activity timeline.
 *
 * This was a button component until the row actions moved into the kebab
 * menu; it's a plain function now so the menu item and any future caller
 * share one implementation of the optimistic update.
 */
export async function toggleHot(
  lead: LeadClient,
  onChanged: (updated: LeadClient) => void
) {
  const next = !lead.isHot;
  onChanged({ ...lead, isHot: next });

  const res = await fetch(`/api/leads/${lead._id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ isHot: next }),
  });

  if (!res.ok) {
    onChanged(lead);
    return;
  }

  const data = await res.json();
  onChanged(data.lead);
}

/**
 * Read-only flame shown beside the lead's name, so hot leads are scannable
 * without opening each row's menu.
 */
/**
 * The flame, in a slot that is always there.
 *
 * Returning null for a cold lead let the name start 19px further left than a
 * hot one, so the Name column had two left edges and matched the header for
 * neither. The slot is now reserved either way and the header carries the
 * same indent — see LeadsTable.
 */
export const HOT_SLOT = "inline-flex w-[13px] shrink-0 justify-center";

export function HotIndicator({ hot }: { hot?: boolean }) {
  if (!hot) return <span aria-hidden className={HOT_SLOT} />;
  return (
    <span className={HOT_SLOT}>
      <Flame
        size={13}
        fill="currentColor"
        aria-label="Hot lead"
        className="inline-block shrink-0 text-warning"
      />
    </span>
  );
}
