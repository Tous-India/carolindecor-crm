"use client";

import { useState } from "react";
import { StageSelect } from "@/components/leads/StageSelect";
import { needsOutcome, useStageOutcome } from "@/components/leads/StageOutcomeDialog";
import type { Stage } from "@/lib/constants";
import type { LeadClient } from "@/lib/types";

export function StageQuickSelect({
  lead,
  onChanged,
  onConverted,
  onError,
}: {
  lead: LeadClient;
  onChanged: (updated: LeadClient) => void;
  /** Fired when this stage change auto-created a Customer record. */
  onConverted?: (customerId: string) => void;
  /** Why the change was refused. The stage has already gone back by then. */
  onError?: (message: string) => void;
}) {
  const askOutcome = useStageOutcome();
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState(false);

  async function handleChange(newStage: Stage) {
    if (newStage === lead.stage || saving) return;

    const outcome = needsOutcome(newStage)
      ? await askOutcome({
          stage: newStage,
          title: `Mark "${lead.name}" as ${newStage}`,
          finalDealValue: lead.finalDealValue,
        })
      : {};
    if (!outcome) return;

    const previous = lead;
    setSaving(true);
    onChanged({ ...lead, stage: newStage });

    const res = await fetch(`/api/leads/${lead._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage: newStage, ...outcome }),
    }).catch(() => null);

    setSaving(false);

    if (!res?.ok) {
      onChanged(previous);
      const data = await res?.json().catch(() => ({}));
      onError?.(data?.error ?? "Couldn't change the stage. Please try again.");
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
