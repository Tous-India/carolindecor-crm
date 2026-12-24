"use client";

import type { LeadClient } from "@/lib/types";

/**
 * "Mark as spam" / "Not spam" for one lead.
 *
 * Not optimistic, unlike the hot flag: the lead moves between the working
 * list and the Spam view, and guessing wrong would make it vanish and
 * reappear. Returns the saved lead, or an error message to show.
 */
export async function setLeadSpam(
  lead: LeadClient,
  spam: boolean
): Promise<{ lead: LeadClient } | { error: string }> {
  const res = await fetch(`/api/leads/${lead._id}/spam`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ spam }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { error: data.error ?? "Could not update this lead." };
  return { lead: data.lead };
}
