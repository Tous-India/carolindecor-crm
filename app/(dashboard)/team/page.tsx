"use client";

import { useEffect, useState } from "react";
import { redirect } from "next/navigation";
import { useSession } from "next-auth/react";
import { KeyRound, Pencil, ShieldCheck, Trash2, UserMinus, UserPlus } from "lucide-react";
import { RowActionsMenu, type RowAction } from "@/components/RowActionsMenu";
import { EditMemberModal } from "@/components/team/EditMemberModal";
import { ManagePermissionsModal } from "@/components/team/ManagePermissionsModal";
import { ResetPasswordModal } from "@/components/team/ResetPasswordModal";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { InviteForm } from "@/components/team/InviteForm";
import { Toast, type ToastMessage } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmDialog";
import { RefreshBar, TableSkeleton } from "@/components/Skeleton";
import { useCachedResource } from "@/lib/useCachedResource";
import { fetchJson } from "@/lib/fetchJson";
import { LoadError } from "@/components/LoadError";
import type { TeamMember } from "@/lib/types";

type TeamPayload = {
  members: TeamMember[];
};

const EMPTY_TEAM: TeamPayload = { members: [] };

export default function TeamPage() {
  const { data: session, status } = useSession();
  const confirm = useConfirm();
  const [toast, setToast] = useState<ToastMessage>(null);
  const [editing, setEditing] = useState<TeamMember | null>(null);
  const [managing, setManaging] = useState<TeamMember | null>(null);
  const [resetting, setResetting] = useState<TeamMember | null>(null);
  const { can } = usePermissions();

  // Only the roster now. The page used to fetch every lead and customer to
  // populate its reassign table; that table has moved to the Leads and
  // Customers pages, and with it two whole-collection fetches on every visit.
  const {
    data: { members },
    isRefreshing,
    showSkeleton,
    loadFailed,
    refresh: loadData,
  } = useCachedResource<TeamPayload>(
    "team",
    (signal) =>
      fetchJson("/api/team", signal).then((teamData) => ({ members: teamData.members ?? [] })),
    EMPTY_TEAM
  );

  if (status === "authenticated" && session?.user && session.user.role !== "admin") {
    redirect("/dashboard");
  }

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  async function handleRemove(member: TeamMember) {
    // Name the actual cost. "Their leads will remain but become unassigned"
    // was true but abstract — someone about to orphan 40 records should see
    // the number before they click, not discover it in a notification after.
    const owned: string[] = [];
    if (member.ownedLeads) {
      owned.push(`${member.ownedLeads} lead${member.ownedLeads === 1 ? "" : "s"}`);
    }
    if (member.ownedCustomers) {
      owned.push(`${member.ownedCustomers} customer${member.ownedCustomers === 1 ? "" : "s"}`);
    }

    const ok = await confirm({
      title: "Remove this team member?",
      message: owned.length
        ? `${member.name} owns ${owned.join(" and ")}. Removing them will leave those records unassigned — you can find them again with the Unassigned owner filter.`
        : "They own no leads or customers, so nothing will be left unassigned.",
      confirmLabel: "Remove",
      destructive: true,
    });
    if (!ok) return;

    const res = await fetch(`/api/team/${member._id}`, { method: "DELETE" });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      // Server guards (last admin, still owns records) surface here.
      setToast({ text: data.error ?? "Failed to remove team member.", tone: "danger" });
      return;
    }

    loadData();
    setToast("Team member removed");
  }

  async function setStatus(member: TeamMember, status: "active" | "deactivated") {
    const verb = status === "deactivated" ? "Deactivate" : "Reactivate";
    if (status === "deactivated") {
      const ok = await confirm({
        title: `Deactivate ${member.name}?`,
        message:
          "They won't be able to sign in and won't appear as an assignment target. They keep every record they own, and you can reactivate them later.",
        confirmLabel: "Deactivate",
        destructive: true,
      });
      if (!ok) return;
    }

    const res = await fetch(`/api/team/${member._id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setToast({ text: data.error ?? `Could not ${verb.toLowerCase()} this member.`, tone: "danger" });
      return;
    }

    loadData();
    setToast(`${member.name} ${status === "deactivated" ? "deactivated" : "reactivated"}`);
  }

  function actionsFor(member: TeamMember): RowAction[] {
    // Your own row offers nothing: every action here is something you either
    // can't do to yourself (remove, deactivate, reset password) or should do
    // in Settings instead.
    if (member._id === session?.user?.id) return [];

    const items: RowAction[] = [];
    if (can("team.edit_role")) {
      items.push({ key: "edit", label: "Edit details", icon: Pencil, onSelect: () => setEditing(member) });
    }
    if (can("permissions.manage")) {
      items.push({
        key: "perms",
        label: "Manage permissions",
        icon: ShieldCheck,
        onSelect: () => setManaging(member),
      });
    }
    if (can("team.reset_password")) {
      items.push({
        key: "pw",
        label: "Reset password",
        icon: KeyRound,
        onSelect: () => setResetting(member),
      });
    }
    if (can("team.remove")) {
      items.push(
        member.status === "deactivated"
          ? { key: "on", label: "Reactivate", icon: UserPlus, onSelect: () => void setStatus(member, "active") }
          : { key: "off", label: "Deactivate", icon: UserMinus, onSelect: () => void setStatus(member, "deactivated") }
      );
      items.push({ key: "remove", label: "Remove", icon: Trash2, danger: true, onSelect: () => void handleRemove(member) });
    }
    return items;
  }

  if (showSkeleton) return <TableSkeleton rows={5} columns={5} />;
  if (loadFailed) return <LoadError what="the team" onRetry={loadData} />;

  return (
    <div className="space-y-8">
      <RefreshBar active={isRefreshing && !showSkeleton} />
      <h1 className="font-heading text-xl font-semibold text-ink">Team</h1>

      <InviteForm onInvited={() => loadData()} />

      <div className="rounded-brand border border-ink/5 bg-white shadow-sm">
        <div className="border-b border-ink/5 px-6 py-4">
          <h2 className="font-heading text-sm font-semibold text-ink">Team members</h2>
        </div>
        <table className="hidden min-w-full divide-y divide-ink/5 text-sm md:table">
          <thead className="bg-sidebar/50">
            <tr>
              <th className="px-6 py-2.5 text-left font-medium text-ink-secondary">Name</th>
              <th className="px-6 py-2.5 text-left font-medium text-ink-secondary">Email</th>
              <th className="px-6 py-2.5 text-left font-medium text-ink-secondary">Role</th>
              <th className="px-6 py-2.5 text-left font-medium text-ink-secondary">Status</th>
              <th className="px-6 py-2.5 text-right font-medium text-ink-secondary">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/5">
            {members.map((m) => (
              // Deactivated members stay listed but read as switched off,
              // so it's obvious at a glance who can't sign in.
              <tr
                key={m._id}
                className={`hover:bg-sidebar/30 ${m.status === "deactivated" ? "opacity-55" : ""}`}
              >
                <td className="px-6 py-2.5 font-medium text-ink">{m.name}</td>
                <td className="px-6 py-2.5 text-ink-secondary">{m.email}</td>
                <td className="px-6 py-2.5 text-ink-secondary capitalize">
                  {m.role.replace("_", " ")}
                </td>
                <td className="px-6 py-2.5">
                  <span
                    className={`inline-flex items-center rounded-brand px-2.5 py-0.5 text-xs font-medium ${
                      m.status === "active"
                        ? "bg-mint text-ink"
                        : m.status === "deactivated"
                          ? "bg-ink/10 text-ink-secondary"
                          : "bg-butter text-ink"
                    }`}
                  >
                    {m.status}
                  </span>
                </td>
                <td className="px-6 py-2.5">
                  <div className="flex items-center justify-end">
                    {actionsFor(m).length > 0 ? (
                      <RowActionsMenu actions={actionsFor(m)} label={m.name} />
                    ) : (
                      <span className="text-ink-secondary/50">—</span>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="divide-y divide-ink/5 md:hidden">
          {members.map((m) => (
            <div key={m._id} className={`p-4 ${m.status === "deactivated" ? "opacity-55" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-ink">{m.name}</p>
                  <p className="truncate text-xs text-ink-secondary">{m.email}</p>
                </div>
                {actionsFor(m).length > 0 ? (
                  <div className="shrink-0">
                    <RowActionsMenu actions={actionsFor(m)} label={m.name} />
                  </div>
                ) : (
                  <span className="shrink-0 p-2 text-ink-secondary/50">—</span>
                )}
              </div>
              <div className="mt-2.5 flex items-center gap-2 text-xs">
                <span className="capitalize text-ink-secondary">{m.role.replace("_", " ")}</span>
                <span
                  className={`inline-flex items-center rounded-brand px-2.5 py-0.5 font-medium ${
                    m.status === "active"
                      ? "bg-mint text-ink"
                      : m.status === "deactivated"
                        ? "bg-ink/10 text-ink-secondary"
                        : "bg-butter text-ink"
                  }`}
                >
                  {m.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <EditMemberModal
        member={editing}
        onClose={() => setEditing(null)}
        onSaved={(_updated, message) => {
          setEditing(null);
          loadData();
          setToast(message);
        }}
      />

      <ManagePermissionsModal
        member={managing}
        onClose={() => setManaging(null)}
        onSaved={(_updated, message) => {
          setManaging(null);
          loadData();
          setToast(message);
        }}
      />

      <ResetPasswordModal
        member={resetting}
        onClose={() => setResetting(null)}
        onDone={(message) => {
          setResetting(null);
          setToast(message);
        }}
      />

      <Toast message={toast} />
    </div>
  );
}
