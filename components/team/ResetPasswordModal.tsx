"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AlertTriangle, X } from "lucide-react";
import type { TeamMember } from "@/lib/types";
import { MODAL_SHEET } from "@/lib/modalCard";

/**
 * Sets another member's password.
 *
 * The warning is not decoration: whoever does this can sign in as that
 * person afterwards. The copy says so plainly, the acting admin re-enters
 * their own password, the action is written to the audit log, and the
 * affected user is notified — all four exist because the alternative is a
 * silent account takeover.
 */
type Props = {
  member: TeamMember | null;
  onClose: () => void;
  onDone: (message: string) => void;
};

/** Keyed on the member id so the password fields never carry over. */
export function ResetPasswordModal({ member, onClose, onDone }: Props) {
  if (!member) return null;
  return <ResetPasswordForm key={member._id} member={member} onClose={onClose} onDone={onDone} />;
}

function ResetPasswordForm({ member, onClose, onDone }: Props & { member: TeamMember }) {
  const [newPassword, setNewPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [requireChange, setRequireChange] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setSaving(true);
    setError(null);

    const res = await fetch(`/api/team/${member._id}/reset-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newPassword, currentPassword, requireChange }),
    });
    setSaving(false);

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not reset the password.");
      return;
    }

    onDone(`Password reset for ${member.name}. They have been notified.`);
  }

  const inputClass =
    "w-full rounded-brand border border-ink/10 bg-white px-3 py-2 text-sm text-ink shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[var(--z-modal-backdrop)] bg-ink/30" />
        <Dialog.Content className={`${MODAL_SHEET} p-5 md:w-[min(28rem,94vw)]`}>
          <div className="mb-4 flex items-start justify-between gap-3">
            <Dialog.Title className="font-heading text-base font-semibold text-ink">
              Reset password — {member.name}
            </Dialog.Title>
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

          <div className="mb-4 flex items-start gap-2.5 rounded-brand border border-warning/30 bg-warning/10 p-3">
            <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning" />
            <p className="text-xs text-ink">
              Setting someone&rsquo;s password lets you sign in as them. This is recorded in the
              audit log and {member.name} will be notified.
            </p>
          </div>

          <div className="space-y-3.5">
            <div>
              <label htmlFor="new-pw" className="mb-1 block text-sm font-medium text-ink">
                New password for {member.name}
              </label>
              <input
                id="new-pw"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
                className={inputClass}
              />
            </div>

            <label className="flex cursor-pointer items-start gap-2.5">
              <input
                type="checkbox"
                checked={requireChange}
                onChange={(e) => setRequireChange(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-primary"
              />
              <span className="text-sm text-ink">
                Require them to change it on next login
                <span className="mt-0.5 block text-xs text-ink-secondary">
                  Keeps this a temporary handover rather than a password you both know.
                </span>
              </span>
            </label>

            <div className="border-t border-ink/10 pt-3.5">
              <label htmlFor="my-pw" className="mb-1 block text-sm font-medium text-ink">
                Confirm with your own password
              </label>
              <input
                id="my-pw"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          {error && <p className="mt-3 text-sm text-danger">{error}</p>}

          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-brand px-3 py-2 text-sm font-medium text-ink-secondary hover:bg-sidebar/70"
              >
                Cancel
              </button>
            </Dialog.Close>
            <button
              type="button"
              onClick={submit}
              disabled={saving || newPassword.length < 8 || !currentPassword}
              className="rounded-brand bg-danger px-3.5 py-2 text-sm font-medium text-white hover:bg-ink/80 disabled:opacity-60"
            >
              {saving ? "Resetting..." : "Reset password"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
