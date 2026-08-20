"use client";

import { Fragment, useEffect, useState } from "react";
import { Info, Lock, ShieldCheck } from "lucide-react";
import { ROLES, ROLE_LABELS, type Role } from "@/lib/constants";
import {
  PERMISSION_DESCRIPTIONS,
  PERMISSION_GROUPS,
  PERMISSION_LABELS,
  type PermissionKey,
} from "@/lib/permissions";

type Matrix = Record<Role, Set<PermissionKey>>;

const emptyMatrix = () =>
  Object.fromEntries(ROLES.map((r) => [r, new Set<PermissionKey>()])) as Matrix;

export function PermissionsSection() {
  const [matrix, setMatrix] = useState<Matrix | null>(null);
  const [saving, setSaving] = useState<Role | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/permissions")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("load failed"))))
      .then((data: { matrix: { role: Role; permissions: PermissionKey[] }[] }) => {
        const next = emptyMatrix();
        for (const row of data.matrix) next[row.role] = new Set(row.permissions);
        setMatrix(next);
      })
      .catch(() => setError("Could not load permissions. Refresh to try again."));
  }, []);

  async function toggle(role: Role, key: PermissionKey) {
    if (!matrix || role === "admin") return;

    const next = new Set(matrix[role]);
    if (next.has(key)) next.delete(key);
    else next.add(key);

    const previous = matrix;
    setMatrix({ ...matrix, [role]: next });
    setError(null);
    setSaved(null);
    setSaving(role);

    const res = await fetch("/api/permissions", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ role, permissions: [...next] }),
    });
    setSaving(null);

    if (!res.ok) {
      setMatrix(previous);
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not save that change");
      return;
    }
    setSaved(`${ROLE_LABELS[role]} updated.`);
  }

  return (
    <div className="space-y-4">
{/* This screen stopped controlling live access when permissions moved
          onto individual users. Saying so plainly matters: an admin who
          unticks something here and expects a member to lose access
          immediately would be wrong, and would only find out later. */}
      <div className="flex items-start gap-2 rounded-brand bg-sky/60 px-3 py-2.5">
        <Info size={15} className="mt-0.5 shrink-0 text-ink-secondary" />
        <p className="text-xs text-ink-secondary">
          These are <strong className="font-semibold text-ink">templates</strong>, not
          live access. Editing one changes what a newly invited member starts
          with, and what &ldquo;Reset to defaults&rdquo; restores — it does not
          change anyone&rsquo;s current permissions. To change what a specific
          person can do, use{" "}
          <span className="font-medium text-ink">Team → Manage permissions</span>.
          The Admin column stays locked so a new Admin always starts able to
          manage the team.
        </p>
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}

      {!matrix ? (
        <div className="h-96 animate-pulse rounded-brand border border-ink/5 bg-white shadow-sm" />
      ) : (
        // overflow-x-auto only below md. An overflow container becomes the
        // containing block for sticky descendants, so leaving it on at desktop
        // would pin the header to this wrapper (which doesn't scroll) instead
        // of to the panel that does. The table's 560px minimum fits the
        // desktop panel, so nothing is lost.
        <div className="overflow-x-auto rounded-brand border border-ink/5 bg-white shadow-sm md:overflow-x-visible">
          <table className="w-full min-w-[560px] border-collapse">
            {/* Pinned inside the scrolling panel. Without this the role
                columns scroll away and the matrix becomes rows of unlabelled
                checkboxes. */}
            <thead className="sticky top-0 z-[1] bg-white">
              <tr className="border-b border-ink/10">
                <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                  Permission
                </th>
                {ROLES.map((role) => (
                  <th
                    key={role}
                    className="w-28 px-3 py-3 text-center text-xs font-semibold uppercase tracking-wide text-ink-secondary"
                  >
                    <span className="inline-flex items-center gap-1">
                      {ROLE_LABELS[role]}
                      {role === "admin" && <Lock size={11} />}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PERMISSION_GROUPS.map((group) => (
                <Fragment key={group.label}>
                  <tr className="bg-background/60">
                    <td
                      colSpan={ROLES.length + 1}
                      className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-widest text-ink-secondary/80"
                    >
                      {group.label}
                    </td>
                  </tr>
                  {group.keys.map((key) => (
                    <tr key={key} className="border-b border-ink/5 last:border-0">
                      <td className="px-4 py-2.5">
                        <span className="block text-sm font-medium text-ink">
                          {PERMISSION_LABELS[key]}
                        </span>
                        <span className="block text-xs text-ink-secondary">
                          {PERMISSION_DESCRIPTIONS[key]}
                        </span>
                        <code className="mt-0.5 block font-mono text-[11px] text-ink-secondary/70">
                          {key}
                        </code>
                      </td>
                      {ROLES.map((role) => {
                        const checked = matrix[role].has(key);
                        const locked = role === "admin";
                        return (
                          <td key={role} className="px-3 py-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={locked || saving === role}
                              onChange={() => toggle(role, key)}
                              aria-label={`${PERMISSION_LABELS[key]} for ${ROLE_LABELS[role]}`}
                              title={
                                locked ? "Admin permissions cannot be changed" : undefined
                              }
                              className="h-4 w-4 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {saved && (
        <p className="inline-flex items-center gap-1.5 text-sm text-success">
          <ShieldCheck size={14} />
          {saved}
        </p>
      )}
    </div>
  );
}
