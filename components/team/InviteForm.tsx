"use client";

import { useState } from "react";
import { ROLES, ROLE_LABELS } from "@/lib/constants";
import { SelectField } from "@/components/SelectField";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import type { TeamMember } from "@/lib/types";
import { RequiredMark } from "@/components/RequiredMark";

export function InviteForm({ onInvited }: { onInvited: (member: TeamMember) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const { can } = usePermissions();
  const [role, setRole] = useState<string>("sales_executive");
  const [error, setError] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setTempPassword(null);
    setSubmitting(true);

    const res = await fetch("/api/team", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, role }),
    });

    const data = await res.json();
    setSubmitting(false);

    if (!res.ok) {
      setError(data.error ?? "Failed to invite member.");
      return;
    }

    setTempPassword(data.tempPassword);
    onInvited({ ...data.member, status: "pending", createdAt: new Date().toISOString() });
    setName("");
    setEmail("");
    setRole("sales_executive");
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-brand border border-ink/5 bg-white p-6 shadow-sm">
      <h2 className="font-heading text-sm font-semibold text-ink">Invite team member</h2>
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
        <div>
          <label className="block text-sm font-medium text-ink">Name</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-1 h-10 w-full rounded-brand border border-ink/10 px-3 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-ink">
            Email
            <RequiredMark />
          </label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 h-10 w-full rounded-brand border border-ink/10 px-3 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-ink">
            Role
            <RequiredMark />
          </label>
          {/* Options mirror the server guard: without team.edit_role you can
              only invite at the lowest privilege level. */}
          <div className="mt-1">
            <SelectField
              ariaLabel="Role"
              value={role}
              onValueChange={setRole}
              triggerClassName="h-10"
              options={ROLES.filter((r) => r === "sales_executive" || can("team.edit_role")).map(
                (r) => ({ value: r, label: ROLE_LABELS[r] })
              )}
            />
          </div>
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={submitting}
            className="h-10 w-full rounded-brand gradient-primary px-4 text-sm font-medium text-white shadow-sm"
          >
            {submitting ? "Inviting..." : "Invite"}
          </button>
        </div>
      </div>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
      {tempPassword && (
        <p className="mt-2 rounded-brand bg-mint px-3 py-2 text-sm text-ink">
          Member invited. Temporary password: <span className="font-mono">{tempPassword}</span>{" "}
          (share this with them securely — email delivery isn&apos;t wired up yet).
        </p>
      )}
    </form>
  );
}
