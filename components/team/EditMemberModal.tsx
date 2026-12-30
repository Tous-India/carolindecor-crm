"use client";

import { SelectField } from "@/components/SelectField";
import { useState } from "react";
import { signOut, useSession } from "next-auth/react";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { clearResourceCache } from "@/lib/useCachedResource";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { ROLES, ROLE_LABELS, type Role } from "@/lib/constants";
import type { TeamMember } from "@/lib/types";
import { MODAL_SHEET } from "@/lib/modalCard";

/**
 * Edit a member's name, role and sign-in email.
 *
 * Only Admin may change the email. It is what the member signs in with, so
 * the server ends their open sessions; changing your own signs you out, and
 * asks for the address twice and your password first.
 *
 * Changing the role does NOT change access on its own — the role is a
 * template. The checkbox is the only thing that rewrites permissions, and it
 * defaults off so a rename can't quietly reset someone's access.
 */
type Props = {
  member: TeamMember | null;
  onClose: () => void;
  onSaved: (updated: TeamMember, message: string) => void;
};

/**
 * Keyed on the member id so opening a different member remounts the form.
 * That's what lets the fields below initialise straight from props instead of
 * being synced by an effect after the first paint.
 */
export function EditMemberModal({ member, onClose, onSaved }: Props) {
  if (!member) return null;
  return <EditMemberForm key={member._id} member={member} onClose={onClose} onSaved={onSaved} />;
}

function EditMemberForm({
  member,
  onClose,
  onSaved,
}: Props & { member: TeamMember }) {
  const [name, setName] = useState(member.name);
  const [role, setRole] = useState<Role>(member.role);
  const [resetPermissions, setResetPermissions] = useState(false);
  const [email, setEmail] = useState(member.email);
  const [emailAgain, setEmailAgain] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { can } = usePermissions();
  const { data: session } = useSession();
  const canChangeEmail = can("permissions.manage");
  const isMe = member._id === session?.user?.id;
  const roleChanged = role !== member.role;
  const emailChanged = email.trim().toLowerCase() !== member.email;

  async function save() {
    if (isMe && emailChanged && emailAgain.trim().toLowerCase() !== email.trim().toLowerCase()) {
      setError("The two email addresses are not the same.");
      return;
    }
    setSaving(true);
    setError(null);

    const res = await fetch(`/api/team/${member._id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        role,
        resetPermissions: resetPermissions && roleChanged,
        ...(emailChanged ? { email, currentPassword: isMe ? currentPassword : undefined } : {}),
      }),
    });
    setSaving(false);

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not save changes.");
      return;
    }

    if (isMe && emailChanged) {
      // This session has just been ended. Leave cleanly, as Sign out does.
      clearResourceCache();
      await signOut({ redirect: false }).catch(() => {});
      window.location.href = "/login";
      return;
    }
    const data = await res.json();
    onSaved(
      data.member,
      emailChanged ? `Email changed. ${data.member.name} must sign in again with it.` : `${data.member.name} updated`
    );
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
              Edit team member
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

          <div className="space-y-3.5">
            <div>
              <label htmlFor="member-name" className="mb-1 block text-sm font-medium text-ink">
                Name
              </label>
              <input
                id="member-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="member-email" className="mb-1 block text-sm font-medium text-ink">
                Email
              </label>
              <input
                id="member-email"
                type="email"
                autoComplete="off"
                value={email}
                readOnly={!canChangeEmail}
                onChange={(e) => setEmail(e.target.value)}
                className={`${inputClass} ${canChangeEmail ? "" : "cursor-not-allowed bg-sidebar/40 text-ink-secondary"}`}
              />
              {emailChanged && (
                <p className="mt-1 text-xs text-ink-secondary">
                  {isMe
                    ? "You will be signed out and must sign in with the new email."
                    : `${member.name} will be signed out and must sign in with the new email. The password stays the same.`}
                </p>
              )}
            </div>

            {isMe && emailChanged && (
              <>
                <div>
                  <label htmlFor="member-email-again" className="mb-1 block text-sm font-medium text-ink">
                    New email again
                  </label>
                  <input
                    id="member-email-again"
                    type="email"
                    autoComplete="off"
                    value={emailAgain}
                    onChange={(e) => setEmailAgain(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="member-password" className="mb-1 block text-sm font-medium text-ink">
                    Your current password
                  </label>
                  <input
                    id="member-password"
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="member-role" className="mb-1 block text-sm font-medium text-ink">
                Role
              </label>
              <div className="mt-1">
                <SelectField
                  ariaLabel="Role"
                  value={role}
                  onValueChange={(v) => setRole(v as Role)}
                  triggerClassName="h-10"
                  disabled={isMe}
                  options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                />
              </div>
              <p className="mt-1 text-xs text-ink-secondary">
                {isMe
                  ? "You can't change your own role. Ask another Admin."
                  : "The role is a template. Changing it alone doesn't change what they can do."}
              </p>
            </div>

            {roleChanged && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-brand border border-ink/10 bg-sidebar/30 p-3">
                <input
                  type="checkbox"
                  checked={resetPermissions}
                  onChange={(e) => setResetPermissions(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-primary"
                />
                <span className="text-sm text-ink">
                  Also reset their permissions to the {ROLE_LABELS[role]} defaults
                  <span className="mt-0.5 block text-xs text-ink-secondary">
                    Replaces any per-person changes made to this member.
                  </span>
                </span>
              </label>
            )}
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
              onClick={save}
              disabled={saving || !name.trim() || !email.trim() || (isMe && emailChanged && !currentPassword)}
              className="rounded-brand gradient-primary px-3.5 py-2 text-sm font-medium text-white"
            >
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
