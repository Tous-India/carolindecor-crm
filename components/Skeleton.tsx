"use client";

/**
 * Placeholders shaped like the thing that's coming.
 *
 * Only rendered on a genuine cold load — `useCachedResource` holds these back
 * for 250ms, so a fast response goes straight to content and these never
 * paint. When they do paint, they occupy the same footprint as the real
 * table, so nothing jumps when the rows arrive.
 */

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-ink/8 ${className}`} aria-hidden />;
}

export function TableSkeleton({ rows = 6, columns = 6 }: { rows?: number; columns?: number }) {
  return (
    <div
      className="overflow-hidden rounded-brand border border-ink/10 bg-white shadow-sm"
      role="status"
      aria-label="Loading"
    >
      <div className="flex items-center gap-4 border-b border-ink/5 px-4 py-3">
        {Array.from({ length: columns }).map((_, i) => (
          <Skeleton key={i} className={`h-3 ${i === 0 ? "w-32" : "w-20"}`} />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 border-b border-ink/5 px-4 py-3.5 last:border-b-0">
          {Array.from({ length: columns }).map((_, c) => (
            <Skeleton key={c} className={`h-3.5 ${c === 0 ? "w-32" : "w-20"}`} />
          ))}
        </div>
      ))}
    </div>
  );
}

/** For the dashboard: metric tiles above a pair of chart panels. */
export function DashboardSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading">
      <Skeleton className="h-6 w-40" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="rounded-brand border border-ink/10 bg-white p-4 shadow-sm">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="mt-3 h-6 w-16" />
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="rounded-brand border border-ink/10 bg-white p-4 shadow-sm">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="mt-4 h-48 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Hairline progress bar for a background refresh, pinned to the top of the
 * content region. Deliberately not a spinner over the content: the rows stay
 * readable and interactive while it runs.
 */
export function RefreshBar({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[var(--z-toast)] h-0.5 overflow-hidden md:left-64"
      role="status"
      aria-label="Refreshing"
    >
      <div className="h-full w-1/3 animate-[refresh-slide_1s_ease-in-out_infinite] bg-primary/70" />
    </div>
  );
}
