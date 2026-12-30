"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

/**
 * Row selection for a filtered list.
 *
 * Select-all covers the currently visible rows, not the whole database —
 * the caller passes exactly what's on screen after filters. Anything that
 * scrolls out of the filter also drops out of the selection, so an action
 * can never hit a record the user can no longer see.
 */
export function useBulkSelection(visibleIds: string[]) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Prune ids that left the visible set (filter change, delete, refresh).
  const visibleKey = visibleIds.join(",");
  useEffect(() => {
    queueMicrotask(() =>
      setSelectedIds((ids) => {
        const visible = new Set(visibleKey ? visibleKey.split(",") : []);
        const next = ids.filter((id) => visible.has(id));
        return next.length === ids.length ? ids : next;
      })
    );
  }, [visibleKey]);

  const toggle = useCallback((id: string) => {
    setSelectedIds((ids) =>
      ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]
    );
  }, []);

  const toggleAll = useCallback(() => {
    setSelectedIds((ids) => (ids.length === visibleIds.length ? [] : [...visibleIds]));
  }, [visibleIds]);

  const clear = useCallback(() => setSelectedIds([]), []);

  const selection = useMemo(
    () => ({
      selectedIds,
      allSelected: visibleIds.length > 0 && selectedIds.length === visibleIds.length,
      someSelected: selectedIds.length > 0,
      onToggle: toggle,
      onToggleAll: toggleAll,
    }),
    [selectedIds, visibleIds.length, toggle, toggleAll]
  );

  return { selectedIds, selection, clear };
}

/** Result shape shared by both bulk endpoints. */
export type BulkResult = {
  requested: number;
  changed: number;
  skipped: number;
  blocked?: number;
  blockedNames?: string[];
  /** Leads not moved to Won because they have no final deal value. */
  needsValue?: number;
  /** Already as asked. */
  unchanged?: number;
  /** Leads not marked as spam because they became customers. */
  converted?: number;
};

/**
 * Turns a bulk result into one sentence that says what actually happened —
 * including the parts that didn't, which is the whole point of reporting
 * partial results rather than a bare "done".
 */
export function describeBulkResult(
  result: BulkResult,
  noun: string,
  verb: string
): string {
  const plural = (n: number) => `${n} ${noun}${n === 1 ? "" : "s"}`;
  const parts = [`${plural(result.changed)} ${verb}`];

  if (result.blocked) {
    parts.push(
      `${result.blocked} skipped — ${result.blocked === 1 ? "it has" : "they have"} linked projects or service requests`
    );
  }
  if (result.needsValue) {
    parts.push(`${result.needsValue} skipped — no final deal value yet`);
  }
  if (result.converted) {
    parts.push(`${result.converted} skipped — already a customer`);
  }
  if (result.unchanged) {
    parts.push(`${result.unchanged} needed no change`);
  }
  if (result.skipped) {
    parts.push(`${result.skipped} skipped — not yours to change`);
  }

  return parts.join(", ");
}
