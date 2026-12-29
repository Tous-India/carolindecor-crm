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
 *   - If it hasn't, `showSkeleton` is true from the very first render,
 *     including the server's. It used to wait 250ms, which put the fallback
 *     ("All (0)", "No leads yet") into the server HTML, where it stayed until
 *     the scripts had loaded.
 *
 * A first load that fails sets `loadFailed` instead: pages show an error with
 * Retry, never the fallback as if it were an answer. Fetchers must therefore
 * throw on an error status — see lib/fetchJson.ts.
 *
 * Deliberately not a data-fetching library: this is ~90 lines against one
 * fetch-per-page pattern, and adding React Query would mean rewriting every
 * page's mutation path too.
 */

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
  // State rather than a live cache.has(key): invalidating the cache must not
  // turn rows already on screen back into a skeleton.
  const [hasLoaded, setHasLoaded] = useState(() => cache.has(key));
  const [failed, setFailed] = useState(false);
  const [renderedKey, setRenderedKey] = useState(key);

  // Adjusting state during render is React's documented answer to "an input
  // changed, derive from it" — and it matters here that it happens in the
  // same commit as the switch. Doing it in an effect would paint one frame
  // of the previous tab's rows under the new tab's heading.
  if (renderedKey !== key) {
    setRenderedKey(key);
    setData(read(key));
    setIsRefreshing(true);
    setHasLoaded(cache.has(key));
    setFailed(false);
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

  const load = useCallback((loadKey: string) => {
    const id = ++requestId.current;
    const controller = new AbortController();

    // No synchronous setState here: `isRefreshing` is already true on mount
    // and on a key change, and refresh() raises it from its own handler.
    fetcherRef
      .current(controller.signal)
      .then((result) => {
        if (requestId.current !== id) return;
        cache.set(loadKey, result);
        setData(result);
        setHasLoaded(true);
        setFailed(false);
      })
      .catch(() => {
        // A failed refresh keeps whatever is already on screen: this only
        // surfaces, as `loadFailed`, when nothing has loaded yet.
        if (requestId.current === id) setFailed(true);
      })
      .finally(() => {
        if (requestId.current !== id) return;
        setIsRefreshing(false);
      });

    return () => {
      controller.abort();
    };
  }, []);

  useEffect(() => load(key), [key, load]);

  const refresh = useCallback(() => {
    setIsRefreshing(true);
    setFailed(false);
    return load(key);
  }, [key, load]);

  /** Replaces the visible data and the cache — for optimistic updates. */
  const mutate = useCallback(
    (next: T | ((current: T) => T)) => {
      setData((current) => {
        const value = typeof next === "function" ? (next as (c: T) => T)(current) : next;
        // Only on top of a real load; an edit to the fallback isn't an answer.
        if (cache.has(key)) cache.set(key, value);
        return value;
      });
    },
    [key]
  );

  return {
    data,
    /** True while any fetch is in flight, including background ones. */
    isRefreshing,
    /** True until this key's first load has succeeded or failed. */
    showSkeleton: !hasLoaded && !failed,
    /** The first load failed, so there is nothing true to show. */
    loadFailed: !hasLoaded && failed,
    /** True once this key has real data. Counts must wait for it. */
    hasLoaded,
    refresh,
    mutate,
  };
}
