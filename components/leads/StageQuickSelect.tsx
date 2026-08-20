"use client";

import { useState } from "react";
import { StageSelect } from "@/components/leads/StageSelect";
import type { Stage } from "@/lib/constants";
import type { LeadClient } from "@/lib/types";

export function StageQuickSelect({
  lead,
  onChanged,
  onConverted,
}: {
  lead: LeadClient;
  onChanged: (updated: LeadClient) => void;
  /** Fired when this stage change auto-created a Customer record. */
  onConverted?: (customerId: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState(false);

  async function handleChange(newStage: Stage) {
    if (newStage === lead.stage || saving) return;

    const previous = lead;
    setSaving(true);
    onChanged({ ...lead, stage: newStage });

    const res = await fetch(`/api/leads/${lead._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage: newStage }),
    });

    setSaving(false);

    if (!res.ok) {
      onChanged(previous);
      return;
    }

    const data = await res.json();
    onChanged(data.lead);
    setFlash(true);
    setTimeout(() => setFlash(false), 500);

    if (data.customerCreated && data.convertedCustomerId) {
      onConverted?.(data.convertedCustomerId);
    }
  }

  return (
    <StageSelect
      value={lead.stage}
      onValueChange={handleChange}
      disabled={saving}
      triggerClassName={flash ? "scale-110" : "scale-100"}
    />
  );
}
