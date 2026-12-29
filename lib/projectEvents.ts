"use client";

import { invalidateResourceCache } from "@/lib/useCachedResource";

/**
 * "A project changed somewhere" — broadcast so every mounted view of that
 * data re-reads it, instead of each one discovering it was stale whenever it
 * next happens to refetch.
 *
 * A project is shown in three places at once: the Projects table, the project
 * list inside a customer's detail modal, and the customer's total project
 * value. Marking one Completed from the table has to reach all of them, and
 * the table itself may need to drop the row entirely if a status filter is
 * active and the new status no longer matches it.
 *
 * A window event rather than lifting state: these views are on different
 * routes with no common ancestor short of the layout, and threading a
 * callback down from there would couple every page to every other. Same
 * pattern as lib/leadEvents.
 */
export const PROJECT_CHANGED_EVENT = "carol-indecor:project-changed";

/**
 * Call after any successful create, edit, status change or delete.
 *
 * Clears the cached project lists before dispatching, so a listener that
 * refetches synchronously cannot be served the stale entry it is trying to
 * replace. Customers are cleared too — a customer's totalProjectValue is
 * computed from its projects, so changing one silently ages that figure.
 */
export function emitProjectChanged() {
  invalidateResourceCache("projects:");
  invalidateResourceCache("customers:");
  invalidateResourceCache("project:");
  invalidateResourceCache("payments:");
  window.dispatchEvent(new CustomEvent(PROJECT_CHANGED_EVENT));
}

export function onProjectChanged(handler: () => void) {
  window.addEventListener(PROJECT_CHANGED_EVENT, handler);
  return () => window.removeEventListener(PROJECT_CHANGED_EVENT, handler);
}
