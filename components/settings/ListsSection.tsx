"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, ListChecks, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialog";
import { LoadError } from "@/components/LoadError";
import { SelectField, toOptions } from "@/components/SelectField";
import { Skeleton } from "@/components/Skeleton";
import { useReloadSettings } from "@/components/providers/SettingsProvider";
import {
  inputClass,
  primaryButtonClass,
  secondaryButtonClass,
  SettingsSection,
  StatusLine,
} from "@/components/settings/SettingsSection";
import { fetchJson } from "@/lib/fetchJson";
import {
  INTEREST_GROUPS,
  isCounted,
  isProtected,
  LIST_KEYS,
  LIST_LABELS,
  type ListAction,
  type ListKey,
  type ListOption,
} from "@/lib/lists";
import { clearResourceCache, useCachedResource } from "@/lib/useCachedResource";

type EditableList = { version: number; options: (ListOption & { used: number })[] } | null;

/** Settings → Lists. Every rule is the server's (lib/lists); this shows what it answers. */
export function ListsSection() {
  const [key, setKey] = useState<ListKey>("sector");
  return (
    <SettingsSection
      title="Lists"
      description="The choices every form, filter, import and report offers. Hiding one keeps it on the records that have it."
      icon={ListChecks}
    >
      <div className="max-w-xs">
        <SelectField
          ariaLabel="Which list"
          value={key}
          onValueChange={(v) => setKey(v as ListKey)}
          options={LIST_KEYS.map((k) => ({ value: k, label: LIST_LABELS[k] }))}
          triggerClassName="h-10"
        />
      </div>
      {/* Keyed, so a half-typed name or a message never moves to another list. */}
      <ListEditor key={key} listKey={key} />
    </SettingsSection>
  );
}

function ListEditor({ listKey }: { listKey: ListKey }) {
  const confirm = useConfirm();
  const reloadSettings = useReloadSettings();
  const { data, loadFailed, isRefreshing, refresh } = useCachedResource<EditableList>(
    `settings:list:${listKey}`,
    (signal) => fetchJson(`/api/settings/lists/${listKey}`, signal),
    null
  );
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null);
  const [adding, setAdding] = useState("");
  const [group, setGroup] = useState<string>(INTEREST_GROUPS[0]);
  const [sending, setSending] = useState(false);
  // Until the saved list is back too: a second click before that would send the
  // old version and be told someone else changed the list.
  const busy = sending || isRefreshing;
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  if (loadFailed) {
    return (
      <div className="mt-4">
        <LoadError what="this list" onRetry={refresh} />
      </div>
    );
  }
  if (!data) {
    return (
      <div role="status" aria-label="Loading the list" className="mt-4 space-y-2">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-11 w-full" />
        ))}
      </div>
    );
  }

  const { version, options } = data;

  /** Sends one change. True when it was saved. */
  async function send(action: ListAction, confirmed = false): Promise<boolean> {
    setSending(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await fetch(`/api/settings/lists/${listKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, version, confirmed }),
      });
      const result = await res.json().catch(() => ({}));
      if (result.code === "CONFIRM_RENAME") {
        const ok = await confirm({
          title: "Rename this option?",
          message: `${result.error} The history of each record keeps the old name.`,
          confirmLabel: `Rename and update ${result.count}`,
        });
        return ok ? await send(action, true) : false;
      }
      if (!res.ok) {
        setError(result.error ?? "Could not save this change.");
        if (result.code === "STALE") refresh();
        return false;
      }
      // Records on other pages may have just been renamed.
      clearResourceCache();
      refresh();
      void reloadSettings();
      setSuccess(result.message);
      return true;
    } catch {
      setError("Could not reach the server. Reload to see whether the change was saved.");
      return false;
    } finally {
      setSending(false);
    }
  }

  function move(option: ListOption, step: -1 | 1) {
    // Within its own heading, on "Interested in".
    const peers = options.filter((o) => o.group === option.group);
    const other = peers[peers.findIndex((o) => o.id === option.id) + step];
    const ids = options.map((o) => (o.id === option.id ? other.id : o.id === other.id ? option.id : o.id));
    void send({ type: "reorder", ids });
  }

  async function remove(option: ListOption) {
    const ok = await confirm({
      title: `Delete "${option.value}"?`,
      message: "No record uses it. This can't be undone, but you can add it again.",
      destructive: true,
    });
    if (ok) await send({ type: "delete", id: option.id });
  }

  const iconButton =
    "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-brand text-ink-secondary hover:bg-sidebar hover:text-ink disabled:pointer-events-none disabled:opacity-30";

  function row(option: ListOption & { used: number }, peers: ListOption[]) {
    const place = peers.findIndex((o) => o.id === option.id);
    const locked = isProtected(listKey, option.value);
    const counted = isCounted(listKey, options, option.id);

    if (renaming?.id === option.id) {
      return (
        <li key={option.id} className="px-3 py-2">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (await send({ type: "rename", id: option.id, value: renaming.value })) setRenaming(null);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input
              aria-label={`New name for ${option.value}`}
              autoFocus
              maxLength={60}
              value={renaming.value}
              onChange={(e) => setRenaming({ id: option.id, value: e.target.value })}
              className={`${inputClass} min-w-0 flex-1 basis-48`}
            />
            <button type="submit" disabled={busy || !renaming.value.trim()} className={`${primaryButtonClass} disabled:opacity-60`}>
              Save
            </button>
            <button type="button" onClick={() => setRenaming(null)} className={secondaryButtonClass}>
              Cancel
            </button>
          </form>
        </li>
      );
    }

    return (
      <li key={option.id} className="flex flex-wrap items-center justify-end gap-x-2 px-3 py-1.5">
        <div className="min-w-0 flex-1 basis-40">
          <p className={`break-words text-sm ${option.hidden ? "text-ink-secondary" : "text-ink"}`}>
            {option.value}
            {option.hidden && (
              <span className="ml-2 rounded-brand bg-neutral-pastel px-1.5 py-0.5 text-[11px] font-medium">Hidden</span>
            )}
          </p>
          <p className="text-xs text-ink-secondary">
            {option.used === 1 ? "1 record" : `${option.used} records`}
            {counted && " · counted as fake leads in Reports"}
          </p>
        </div>
        <div className="flex items-center">
          <button
            type="button"
            aria-label={`Move ${option.value} up`}
            disabled={busy || place === 0}
            onClick={() => move(option, -1)}
            className={iconButton}
          >
            <ArrowUp size={15} />
          </button>
          <button
            type="button"
            aria-label={`Move ${option.value} down`}
            disabled={busy || place === peers.length - 1}
            onClick={() => move(option, 1)}
            className={iconButton}
          >
            <ArrowDown size={15} />
          </button>
          {locked ? (
            <span className="inline-flex h-9 w-27 items-center justify-center gap-1 text-xs text-ink-secondary">
              <Lock size={12} />
              Used by CRM
            </span>
          ) : (
            <>
              <button
                type="button"
                aria-label={`Rename ${option.value}`}
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setSuccess(null);
                  setRenaming({ id: option.id, value: option.value });
                }}
                className={iconButton}
              >
                <Pencil size={15} />
              </button>
              <button
                type="button"
                aria-label={`${option.hidden ? "Show" : "Hide"} ${option.value}`}
                disabled={busy}
                onClick={() => void send({ type: "hide", id: option.id, hidden: !option.hidden })}
                className={iconButton}
              >
                {option.hidden ? <Eye size={15} /> : <EyeOff size={15} />}
              </button>
              <button
                type="button"
                aria-label={`Delete ${option.value}`}
                title={
                  counted ? "Counted in Reports. Rename or hide it instead." : option.used ? "In use. Hide it instead." : undefined
                }
                disabled={busy || counted || option.used > 0}
                onClick={() => void remove(option)}
                className={`${iconButton} hover:!bg-danger/10 hover:!text-danger`}
              >
                <Trash2 size={15} />
              </button>
            </>
          )}
        </div>
      </li>
    );
  }

  const groups = listKey === "interestedIn" ? INTEREST_GROUPS : [undefined];
  return (
    <div className="mt-4 space-y-4">
      {groups.map((heading) => {
        const peers = options.filter((o) => o.group === heading);
        return (
          <div key={heading ?? "all"}>
            {heading && (
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-ink-secondary">{heading}</h3>
            )}
            <ul
              aria-label={heading ?? LIST_LABELS[listKey]}
              className="divide-y divide-ink/5 rounded-brand border border-ink/10"
            >
              {peers.map((o) => row(o, peers))}
            </ul>
          </div>
        );
      })}

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const value = adding.trim();
          if (!value) return;
          if (await send({ type: "add", value, ...(listKey === "interestedIn" ? { group } : {}) })) setAdding("");
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <input
          aria-label="New option"
          placeholder="New option"
          maxLength={60}
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          className={`${inputClass} min-w-0 flex-1 basis-48`}
        />
        {listKey === "interestedIn" && (
          <div className="w-36">
            <SelectField
              ariaLabel="Heading for the new option"
              value={group}
              onValueChange={setGroup}
              options={toOptions(INTEREST_GROUPS)}
              triggerClassName="h-10"
            />
          </div>
        )}
        <button
          type="submit"
          disabled={busy || !adding.trim()}
          className={`${primaryButtonClass} inline-flex items-center gap-1.5 disabled:opacity-60`}
        >
          <Plus size={15} />
          Add
        </button>
      </form>
      <div role="status">
        <StatusLine error={error} success={success} />
      </div>
    </div>
  );
}
