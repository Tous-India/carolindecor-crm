"use client";

import { useState } from "react";
import { StageSelect } from "@/components/leads/StageSelect";
import { useStageChange } from "@/components/leads/useStageChange";
import type { Stage } from "@/lib/constants";
import type { LeadClient } from "@/lib/types";

export function StageQuickSelect({
  lead,
  ...handlers
}: {
  lead: LeadClient;
  onChanged: (updated: LeadClient) => void;
  onConverted?: (customerId: string) => void;
  onError?: (message: string) => void;
}) {
  const { changeStage, savingId } = useStageChange<LeadClient>(handlers);
  const [flash, setFlash] = useState(false);

  async function handleChange(stage: Stage) {
    if (!(await changeStage(lead, stage))) return;
    setFlash(true);
    setTimeout(() => setFlash(false), 500);
  }

  return (
    <StageSelect
      value={lead.stage}
      onValueChange={handleChange}
      disabled={savingId !== null}
      triggerClassName={flash ? "scale-110" : "scale-100"}
    />
  );
}
