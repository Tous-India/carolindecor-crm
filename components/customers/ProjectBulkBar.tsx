"use client";

import { useState } from "react";
import { emitProjectChanged } from "@/lib/projectEvents";
import { Trash2 } from "lucide-react";
import { BulkActionBar } from "@/components/BulkActionBar";
import { useConfirm } from "@/components/ConfirmDialog";
import { usePermissions } from "@/components/permissions/PermissionsProvider";

/**
 * Bulk bar for the projects list.
 *
 * Delete is the only action. An project has no stage, and its owner is
 * its customer's owner rather than its own — reassigning here would mean
 * moving the customer, which belongs on the Customers page where the
 * consequences are visible.
 */
export function ProjectBulkBar({
  selectedIds,
  note,
  onClear,
  onDone,
}: {
  selectedIds: string[];
  /** Shown when the visible set is narrower than the whole database. */
  note?: string;
  onClear: () => void;
  onDone: (message: string, tone?: "danger") => void;
}) {
  const confirm = useConfirm();
  const { can } = usePermissions();
  const [busy, setBusy] = useState(false);

  if (!can("projects.manage")) return null;

  const count = selectedIds.length;

  async function handleDelete() {
    const ok = await confirm({
      title: `Delete ${count} project${count === 1 ? "" : "s"}?`,
      message:
        "This can't be undone. The customers' total project value figures will drop by the deleted amounts.",
      destructive: true,
      confirmLabel: "Delete",
    });
    if (!ok) return;

    setBusy(true);
    const res = await fetch("/api/projects/bulk-delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: selectedIds }),
    });
    setBusy(false);

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      onDone(data.error ?? "That bulk action failed.", "danger");
      return;
    }

    emitProjectChanged();

    const { deleted, skipped, withPayments } = (await res.json()) as {
      deleted: number;
      skipped: number;
      withPayments: number;
    };
    const parts = [`${deleted} deleted`];
    // Skipped means out of scope, which is worth saying rather than hiding.
    if (skipped) parts.push(`${skipped} skipped`);
    if (withPayments) parts.push(`${withPayments} kept because they have payment records`);
    onDone(parts.join(", "), deleted === 0 ? "danger" : undefined);
  }

  return (
    <BulkActionBar count={count} noun="project" note={note} onClear={onClear}>
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleDelete()}
        // A white control with danger text, matching the other bars' surface
        // treatment. Delete stays visible here rather than hiding behind a
        // "More" menu — it is the only action, and a dropdown containing one
        // item is a worse trade than the red text.
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-brand border border-ink/10 bg-white px-3 text-sm font-medium text-danger shadow-sm hover:bg-danger/5 focus:outline-none focus:ring-1 focus:ring-ink/30 disabled:opacity-60"
      >
        <Trash2 size={15} />
        Delete
      </button>
    </BulkActionBar>
  );
}
