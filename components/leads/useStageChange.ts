"use client";

import { useState } from "react";
import { needsOutcome, useStageOutcome } from "@/components/leads/StageOutcomeDialog";
import type { Stage } from "@/lib/constants";
import type { LeadClient } from "@/lib/types";

type StageLead = Pick<LeadClient, "_id" | "name" | "stage" | "finalDealValue">;

/**
 * Moves a lead to another stage and saves it: asks for what Won or Lost
 * requires, shows the change at once, and puts it back if the server
 * refuses. The table's dropdown and the board both use it, so a card can't
 * reach Won by a route that skips the question.
 */
export function useStageChange<T extends StageLead>(handlers: {
  onChanged: (updated: T) => void;
  /** Fired when this stage change auto-created a Customer record. */
  onConverted?: (customerId: string) => void;
  /** Why the change was refused. The stage has already gone back by then. */
  onError?: (message: string) => void;
}) {
  const askOutcome = useStageOutcome();
  const [savingId, setSavingId] = useState<string | null>(null);

  /** True once it is saved. */
  async function changeStage(lead: T, stage: Stage): Promise<boolean> {
    if (stage === lead.stage || savingId) return false;

    const outcome = needsOutcome(stage)
      ? await askOutcome({
          stage,
          title: `Mark "${lead.name}" as ${stage}`,
          finalDealValue: lead.finalDealValue,
        })
      : {};
    if (!outcome) return false;

    setSavingId(lead._id);
    handlers.onChanged({ ...lead, stage });
    const res = await fetch(`/api/leads/${lead._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage, ...outcome }),
    }).catch(() => null);
    setSavingId(null);

    if (!res?.ok) {
      handlers.onChanged(lead);
      const data = await res?.json().catch(() => ({}));
      handlers.onError?.(data?.error ?? "Couldn't change the stage. Please try again.");
      return false;
    }

    const data = await res.json();
    handlers.onChanged(data.lead);
    if (data.customerCreated && data.convertedCustomerId) handlers.onConverted?.(data.convertedCustomerId);
    return true;
  }

  return { changeStage, savingId };
}
