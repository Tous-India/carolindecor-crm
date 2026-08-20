"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";

function Reader({
  param,
  onApply,
}: {
  param: string;
  onApply: (value: string) => void;
}) {
  const searchParams = useSearchParams();
  const value = searchParams.get(param);

  useEffect(() => {
    if (!value) return;
    onApply(value);
    // Stripped once consumed, matching RecordDeepLink: the filter now lives
    // in the page's own state, and leaving the param behind means a later
    // "clear filters" would be undone by the next refresh.
    window.history.replaceState(null, "", window.location.pathname);
    // onApply is a setState from the parent and is stable enough; including
    // it would re-run this on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return null;
}

/**
 * Applies a filter from a query param on arrival — `/leads?owner=unassigned`
 * is what the dashboard's unassigned banner and the "records need
 * reassigning" notification both link to, and without this they would land
 * on an unfiltered list showing no sign of what they promised.
 *
 * Same shape as RecordDeepLink, and for the same reason: useSearchParams
 * needs a Suspense boundary, so it is isolated here rather than forcing one
 * around a whole page.
 */
export function FilterDeepLink(props: { param: string; onApply: (value: string) => void }) {
  return (
    <Suspense>
      <Reader {...props} />
    </Suspense>
  );
}
