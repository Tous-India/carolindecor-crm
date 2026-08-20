"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import {
  PERMISSION_DESCRIPTIONS,
  PERMISSION_GROUPS,
  PERMISSION_LABELS,
  type PermissionKey,
} from "@/lib/permissions";
import { ROLE_LABELS } from "@/lib/constants";
import type { TeamMember } from "@/lib/types";
import { MODAL_PANEL } from "@/lib/modalCard";

/**
 * Edits one member's own permissions.
 *
 * The role shown here is a template label — it says where this person's
 * permissions started, not what they currently are, which is why the reset
 * action is phrased as restoring defaults rather than as the role meaning
 * anything on its own.
 */
type Props = {
  member: TeamMember | null;
  onClose: () => void;
  onSaved: (updated: TeamMember, message: string) => void;
};

/** Keyed on the member id so the checkboxes start from that person's set. */
export function ManagePermissionsModal({ member, onClose, onSaved }: Props) {
  if (!member) return null;
  return <PermissionsForm key={member._id} member={member} onClose={onClose} onSaved={onSaved} />;
}

function PermissionsForm({ member, onClose, onSaved }: Props & { member: TeamMember }) {
  const [selected, setSelected] = useState<Set<PermissionKey>>(
    () => new Set(member.permissions ?? [])
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggle(key: PermissionKey) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function resetToRoleDefaults() {
    const res = await fetch("/api/permissions");
    if (!res.ok) return;
    const data = await res.json();
    const template: string[] = data.permissions?.[member.role] ?? [];
    setSelected(new Set(template as PermissionKey[]));
  }

  async function save() {
    setSaving(true);
    setError(null);

    const res = await fetch(`/api/team/${member._id}/permissions`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ permissions: [...selected] }),
    });
    setSaving(false);

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not save permissions.");
      return;
    }

    const data = await res.json();
    onSaved(data.member, `Permissions updated for ${member.name}`);
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[var(--z-modal-backdrop)] bg-ink/30" />
        <Dialog.Content className={`${MODAL_PANEL} md:w-[min(46rem,94vw)] md:max-h-[88vh]`}>
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-ink/10 px-5 py-4">
            <div>
              <Dialog.Title className="font-heading text-base font-semibold text-ink">
                Permissions — {member.name}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-sm text-ink-secondary">
                These apply to {member.name} only. Their role ({ROLE_LABELS[member.role]}) just
                decides what &ldquo;reset to defaults&rdquo; restores.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Close"
                className="rounded-brand p-1.5 text-ink-secondary hover:bg-sidebar hover:text-ink"
              >
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {PERMISSION_GROUPS.map((group) => (
              <div key={group.label} className="mb-5 last:mb-0">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-widest text-ink-secondary/70">
                  {group.label}
                </p>
                <div className="space-y-1">
                  {group.keys.map((key) => (
                    <label
                      key={key}
                      className="flex cursor-pointer items-start gap-3 rounded-brand px-2.5 py-2 hover:bg-sidebar/50"
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(key)}
                        onChange={() => toggle(key)}
                        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-primary"
                      />
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-x-2">
                          <span className="text-sm font-medium text-ink">
                            {PERMISSION_LABELS[key]}
                          </span>
                          <code className="font-mono text-[11px] text-ink-secondary/70">{key}</code>
                        </span>
                        <span className="mt-0.5 block text-xs text-ink-secondary">
                          {PERMISSION_DESCRIPTIONS[key]}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {error && (
            <p className="shrink-0 border-t border-danger/20 bg-danger/5 px-5 py-2.5 text-sm text-danger">
              {error}
            </p>
          )}

          <div className="flex shrink-0 items-center justify-between gap-3 border-t border-ink/10 px-5 py-3.5">
            <button
              type="button"
              onClick={resetToRoleDefaults}
              className="rounded-brand px-3 py-2 text-sm font-medium text-ink-secondary hover:bg-sidebar/70 hover:text-ink"
            >
              Reset to {ROLE_LABELS[member.role]} defaults
            </button>
            <div className="flex items-center gap-2">
              <span className="text-xs text-ink-secondary">{selected.size} selected</span>
              <button
                type="button"
                onClick={save}
                disabled={saving}
                className="rounded-brand gradient-primary px-3.5 py-2 text-sm font-medium text-white"
              >
                {saving ? "Saving..." : "Save permissions"}
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
