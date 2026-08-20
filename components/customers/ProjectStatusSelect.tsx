"use client";

import { useState } from "react";
import { SelectField } from "@/components/SelectField";
import { emitProjectChanged } from "@/lib/projectEvents";
import {
  PROJECT_STATUSES,
  PROJECT_STATUS_COLORS,
  PROJECT_STATUS_HEX,
  type ProjectStatus,
} from "@/lib/constants";

/**
 * The status pill — presentation only, no saving.
 *
 * Same treatment as the lead StageSelect: a Radix select wearing the status's
 * own pastel, with a colour dot per option so the open list reads as a legend
 * rather than a single-colour wash. Built on SelectField, so the dropdown
 * machinery (portalling, scroll cap, truncation) is shared rather than
 * reimplemented here.
 */
export function ProjectStatusSelect({
  value,
  onValueChange,
  disabled,
  triggerClassName = "",
  ariaLabel = "Change project status",
}: {
  value: ProjectStatus;
  onValueChange: (status: ProjectStatus) => void;
  disabled?: boolean;
  triggerClassName?: string;
  ariaLabel?: string;
}) {
  return (
    <SelectField
      value={value}
      onValueChange={(v) => onValueChange(v as ProjectStatus)}
      disabled={disabled}
      ariaLabel={ariaLabel}
      variant="inline"
      // The row underneath opens the customer's detail modal on click.
      stopPropagation
      // whitespace-nowrap keeps "In Production" on one line; the column is
      // narrow enough that it would otherwise wrap and double the pill.
      triggerClassName={`inline-flex w-fit max-w-full cursor-pointer items-center gap-1 whitespace-nowrap rounded-brand py-0.5 pl-2.5 pr-1.5 text-xs font-medium ring-1 ring-inset transition-transform duration-200 ease-out focus-visible:ring-2 focus-visible:ring-ink/25 disabled:cursor-wait disabled:opacity-70 ${PROJECT_STATUS_COLORS[value]} ${triggerClassName}`}
      options={PROJECT_STATUSES.map((status) => ({
        value: status,
        label: status,
        dotColor: PROJECT_STATUS_HEX[status],
      }))}
    />
  );
}

/**
 * The pill wired to the API — change it in the table and it saves.
 *
 * Optimistic: the new status paints immediately and rolls back if the request
 * fails. A status change is a glance-level edit made while scanning a list,
 * and a spinner between click and colour would make the list feel broken.
 */
export function ProjectStatusQuickSelect({
  project,
  onChanged,
  onError,
}: {
  project: { _id: string; status: ProjectStatus };
  onChanged: (updated: { _id: string; status: ProjectStatus }) => void;
  onError?: (message: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState(false);

  async function handleChange(next: ProjectStatus) {
    if (next === project.status || saving) return;

    const previous = project.status;
    setSaving(true);
    onChanged({ ...project, status: next });

    try {
      const res = await fetch(`/api/projects/${project._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });

      if (!res.ok) {
        onChanged({ ...project, status: previous });
        const data = await res.json().catch(() => ({}));
        onError?.(data.error ?? "Could not update the status.");
        return;
      }

      const data = await res.json();
      // Take the server's copy rather than keeping the optimistic one: it
      // carries completedDate, which is derived server-side, and a populated
      // customer, which the row needs to keep rendering its name and owner.
      onChanged(data.project);
      setFlash(true);
      setTimeout(() => setFlash(false), 500);
      // Everything else showing this project is now stale — the other filter
      // views, the customer's project list, its total. Announced after the
      // local update so this row does not visibly flicker through a refetch
      // it has already applied.
      emitProjectChanged();
    } catch {
      onChanged({ ...project, status: previous });
      onError?.("Could not update the status.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ProjectStatusSelect
      value={project.status}
      onValueChange={handleChange}
      disabled={saving}
      triggerClassName={flash ? "scale-110" : "scale-100"}
    />
  );
}
