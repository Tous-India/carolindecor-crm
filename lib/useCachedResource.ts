"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Stale-while-revalidate fetching for the dashboard pages.
 *
 * Every page here is a client component, so a soft navigation unmounts it and
 * the next visit starts from `useState(true)` again — which is why a page you
 * looked at two seconds ago still blanked to "Loading...". The cache lives at
 * module scope rather than in component state so it survives that unmount.
 *
 * Two rules follow from that:
 *
 *   - If a key has been loaded before, its data renders immediately and the
 *     refetch happens underneath. `isRefreshing` is for a subtle inline hint;
 *     it must never gate the content.
 *   - If it hasn't, `showSkeleton` stays false for SPINNER_DELAY_MS. A
 *     response that beats the delay never paints a loading state at all, so
 *     fast navigations look instant instead of flashing.
 *
 * Deliberately not a data-fetching library: this is ~90 lines against one
 * fetch-per-page pattern, and adding React Query would mean rewriting every
 * page's mutation path too.
 */

const SPINNER_DELAY_MS = 250;

const cache = new Map<string, unknown>();

/** Dropped on sign-out so the next user never sees the previous one's rows. */
export function clearResourceCache() {
  cache.clear();
}

/**
 * Drops every cached key starting with `prefix`.
 *
 * One record can be cached under many keys: the Projects page keys on range
 * AND status, so a single project sits in "all/no-filter", "this year", and
 * whichever status view it currently matches. Editing it makes all of them
 * stale at once, and mutating only the visible one leaves the rest to be
 * served — confidently and wrongly — on the next soft navigation.
 *
 * Prefix rather than exact key because the caller doing the mutating knows
 * the entity ("projects:") but has no business knowing which filter
 * combinations someone happens to have visited.
 */
export function invalidateResourceCache(prefix: string) {
  for (const key of [...cache.keys()]) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
}

export function useCachedResource<T>(
  /** Cache identity. Changing it swaps to that key's cached value. */
  key: string,
  fetcher: (signal: AbortSignal) => Promise<T>,
  fallback: T
) {
  const read = (k: string) => (cache.has(k) ? (cache.get(k) as T) : fallback);

  const [data, setData] = useState<T>(() => read(key));
  const [isRefreshing, setIsRefreshing] = useState(true);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [renderedKey, setRenderedKey] = useState(key);

  // Adjusting state during render is React's documented answer to "an input
  // changed, derive from it" — and it matters here that it happens in the
  // same commit as the switch. Doing it in an effect would paint one frame
  // of the previous tab's rows under the new tab's heading.
  if (renderedKey !== key) {
    setRenderedKey(key);
    setData(read(key));
    setIsRefreshing(true);
    setShowSkeleton(false);
  }

  // Kept in a ref so an inline arrow fetcher doesn't retrigger the effect on
  // every render. Declared before the loading effect so it is already current
  // when that one runs.
  const fetcherRef = useRef(fetcher);
  useEffect(() => {
    fetcherRef.current = fetcher;
  });

  // Guards against a slow response for an old key landing after a newer one.
  const requestId = useRef(0);

  const load = useCallback((loadKey: string, { background }: { background: boolean }) => {
    const id = ++requestId.current;
    const controller = new AbortController();

    // No synchronous setState here: `isRefreshing` is already true on mount
    // and on a key change, and refresh() raises it from its own handler.
    let delayTimer: ReturnType<typeof setTimeout> | undefined;
    if (!background) {
      delayTimer = setTimeout(() => {
        if (requestId.current === id) setShowSkeleton(true);
      }, SPINNER_DELAY_MS);
    }

    fetcherRef
      .current(controller.signal)
      .then((result) => {
        if (requestId.current !== id) return;
        cache.set(loadKey, result);
        setData(result);
      })
      .catch(() => {
        // A failed refresh keeps whatever is already on screen rather than
        // replacing real rows with an empty state.
      })
      .finally(() => {
        if (delayTimer) clearTimeout(delayTimer);
        if (requestId.current !== id) return;
        setIsRefreshing(false);
        setShowSkeleton(false);
      });

    return () => {
      if (delayTimer) clearTimeout(delayTimer);
      controller.abort();
    };
  }, []);

  useEffect(() => load(key, { background: cache.has(key) }), [key, load]);

  const refresh = useCallback(() => {
    setIsRefreshing(true);
    return load(key, { background: true });
  }, [key, load]);

  /** Replaces the visible data and the cache — for optimistic updates. */
  const mutate = useCallback(
    (next: T | ((current: T) => T)) => {
      setData((current) => {
        const value = typeof next === "function" ? (next as (c: T) => T)(current) : next;
        cache.set(key, value);
        return value;
      });
    },
    [key]
  );

  return {
    data,
    /** True while any fetch is in flight, including background ones. */
    isRefreshing,
    /** True only when there is nothing to show and the wait has been felt. */
    showSkeleton,
    /** True once this key has real data, cached or fresh. */
    hasLoaded: cache.has(key),
    refresh,
    mutate,
  };
}
