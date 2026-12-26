"use client";

import { useState } from "react";
import { CalendarX, Flame, FlameKindling, Trash2 } from "lucide-react";
import { BulkActionBar, bulkDateClass, bulkTriggerClass } from "@/components/BulkActionBar";
import { SelectField } from "@/components/SelectField";
import { RowActionsMenu, type RowAction } from "@/components/RowActionsMenu";
import { useConfirm } from "@/components/ConfirmDialog";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { describeBulkResult, type BulkResult } from "@/components/useBulkSelection";
import { FILTERABLE_STAGES, STAGE_HEX } from "@/lib/constants";
import { useStageOutcome } from "@/components/leads/StageOutcomeDialog";
import type { TeamMember } from "@/lib/types";

type Operation =
  | { type: "stage"; stage: string; lostReason?: string; lostNote?: string }
  | { type: "owner"; owner: string }
  | { type: "followUpDate"; date: string | null }
  | { type: "hot"; isHot: boolean }
  | { type: "delete" };

export function LeadBulkBar({
  selectedIds,
  members,
  note,
  onClear,
  onDone,
}: {
  selectedIds: string[];
  members: TeamMember[];
  note?: string;
  onClear: () => void;
  onDone: (message: string, tone?: "danger") => void;
}) {
  const confirm = useConfirm();
  const askOutcome = useStageOutcome();
  const { can } = usePermissions();
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [owner, setOwner] = useState("");
  const [date, setDate] = useState("");

  async function run(operation: Operation, verb: string) {
    setBusy(true);
    const res = await fetch("/api/leads/bulk-update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: selectedIds, operation }),
    });
    setBusy(false);

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      onDone(data.error ?? "That bulk action failed.", "danger");
      return;
    }

    const result = (await res.json()) as BulkResult;
    onDone(describeBulkResult(result, "lead", verb));
    setStage("");
    setOwner("");
    setDate("");
  }

  // One reason fits a batch of lost leads; one deal value can't fit a batch
  // of won ones, so Won asks nothing and the server skips any without a value.
  async function handleStage(next: string) {
    setStage(next);
    if (!next) return;
    let outcome = {};
    if (next === "Lost") {
      const n = selectedIds.length;
      const answer = await askOutcome({
        stage: "Lost",
        title: `Mark ${n} lead${n === 1 ? "" : "s"} as Lost`,
        message: n === 1 ? undefined : "The same reason is saved on each of them.",
      });
      if (!answer) {
        setStage("");
        return;
      }
      outcome = answer;
    }
    await run({ type: "stage", stage: next, ...outcome }, "updated");
  }

  async function handleDelete() {
    const ok = await confirm({
      title: `Delete ${selectedIds.length} lead${selectedIds.length === 1 ? "" : "s"}?`,
      message: "This can't be undone.",
      destructive: true,
    });
    if (!ok) return;
    await run({ type: "delete" }, "deleted");
  }

  const hotActions: RowAction[] = [
    {
      key: "hot",
      label: "Mark as hot",
      icon: Flame,
      onSelect: () => void run({ type: "hot", isHot: true }, "marked hot"),
    },
    {
      key: "nothot",
      label: "Mark as not hot",
      icon: FlameKindling,
      onSelect: () => void run({ type: "hot", isHot: false }, "unmarked"),
    },
  ];

  const moreActions: RowAction[] = [
    {
      key: "cleardate",
      label: "Clear follow-up date",
      icon: CalendarX,
      onSelect: () => void run({ type: "followUpDate", date: null }, "updated"),
    },
  ];
  if (can("leads.delete")) {
    moreActions.push({
      key: "delete",
      label: `Delete ${selectedIds.length} lead${selectedIds.length === 1 ? "" : "s"}`,
      icon: Trash2,
      danger: true,
      onSelect: () => void handleDelete(),
    });
  }

  return (
    <BulkActionBar count={selectedIds.length} noun="lead" onClear={onClear} note={note}>
      {/* "Stage" is the placeholder, not an option — picking it was never a
          meaningful action, and Radix reserves the empty value anyway. */}
      <SelectField
        value={stage}
        onValueChange={(v) => void handleStage(v)}
        disabled={busy}
        ariaLabel="Change stage"
        placeholder="Stage"
        variant="inline"
        triggerClassName={bulkTriggerClass}
        options={FILTERABLE_STAGES.map((s) => ({
          value: s,
          label: s,
          dotColor: STAGE_HEX[s],
        }))}
      />

      {can("team.reassign") && (
        <SelectField
          value={owner}
          onValueChange={(v) => {
            setOwner(v);
            if (v) void run({ type: "owner", owner: v }, "reassigned");
          }}
          disabled={busy}
          ariaLabel="Reassign to"
          placeholder="Owner"
          variant="inline"
          triggerClassName={bulkTriggerClass}
          options={members.map((m) => ({ value: m._id, label: m.name }))}
        />
      )}

      <input
        type="date"
        value={date}
        onChange={(e) => {
          setDate(e.target.value);
          if (e.target.value) void run({ type: "followUpDate", date: e.target.value }, "updated");
        }}
        disabled={busy}
        aria-label="Set follow-up date"
        className={bulkDateClass}
      />

      {/* One dropdown for a binary. Two visible buttons for it were the
          widest thing in the bar and pushed the row past its width. */}
      <RowActionsMenu label="hot flag" trigger="more" triggerLabel="Hot" actions={hotActions} />

      {/* Secondary and destructive actions live behind "More" so the primary
          row stays on one line and Delete isn't the loudest control. */}
      <RowActionsMenu label="selected leads" trigger="more" actions={moreActions} />
    </BulkActionBar>
  );
}
