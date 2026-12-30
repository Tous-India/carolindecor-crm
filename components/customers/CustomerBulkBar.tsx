"use client";

import { useState } from "react";
import { CheckCheck, Trash2, Undo2 } from "lucide-react";
import { BulkActionBar, bulkTriggerClass } from "@/components/BulkActionBar";
import { SelectField } from "@/components/SelectField";
import { RowActionsMenu, type RowAction } from "@/components/RowActionsMenu";
import { exportSelectedActions } from "@/components/bulkExport";
import { useConfirm } from "@/components/ConfirmDialog";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { describeBulkResult, type BulkResult } from "@/components/useBulkSelection";
import type { TeamMember } from "@/lib/types";

type Operation =
  | { type: "owner"; owner: string }
  | { type: "messageSent"; sent: boolean }
  | { type: "delete" };

export function CustomerBulkBar({
  selectedIds,
  members,
  note,
  onClear,
  onDone,
  onError,
}: {
  selectedIds: string[];
  members: TeamMember[];
  note?: string;
  onClear: () => void;
  onDone: (message: string, tone?: "danger") => void;
  /** Something failed that changed no customer, so the selection is kept. */
  onError: (message: string) => void;
}) {
  const confirm = useConfirm();
  const { can } = usePermissions();
  const [busy, setBusy] = useState(false);
  const [owner, setOwner] = useState("");

  async function run(operation: Operation, verb: string) {
    setBusy(true);
    const res = await fetch("/api/customers/bulk-update", {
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
    // A batch that deleted nothing because everything was protected should
    // read as a warning, not a success.
    const tone = result.changed === 0 && (result.blocked || result.skipped) ? "danger" : undefined;
    onDone(describeBulkResult(result, "customer", verb), tone);
    setOwner("");
  }

  async function handleDelete() {
    const ok = await confirm({
      title: `Delete ${selectedIds.length} customer${selectedIds.length === 1 ? "" : "s"}?`,
      message:
        "This can't be undone. Customers with projects or service requests will be skipped.",
      destructive: true,
    });
    if (!ok) return;
    await run({ type: "delete" }, "deleted");
  }

  const moreActions: RowAction[] = [
    {
      key: "messageSent",
      label: "Mark message sent",
      icon: CheckCheck,
      onSelect: () => void run({ type: "messageSent", sent: true }, "marked as message sent"),
    },
    {
      key: "messageNotSent",
      label: "Undo message sent",
      icon: Undo2,
      onSelect: () => void run({ type: "messageSent", sent: false }, "no longer marked as message sent"),
    },
    ...exportSelectedActions("customers", selectedIds, onError),
  ];
  if (can("customers.delete")) {
    moreActions.push({
      key: "delete",
      label: `Delete ${selectedIds.length} customer${selectedIds.length === 1 ? "" : "s"}`,
      icon: Trash2,
      danger: true,
      onSelect: () => void handleDelete(),
    });
  }

  return (
    <BulkActionBar count={selectedIds.length} noun="customer" onClear={onClear} note={note}>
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

      <RowActionsMenu label="selected customers" trigger="more" actions={moreActions} />
    </BulkActionBar>
  );
}
