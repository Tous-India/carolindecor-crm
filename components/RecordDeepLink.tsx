"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";

function Reader({
  param,
  onOpen,
}: {
  param: string;
  onOpen: (id: string) => void;
}) {
  const searchParams = useSearchParams();
  const id = searchParams.get(param);

  useEffect(() => {
    if (!id) return;
    onOpen(id);
    // Strip the param once consumed so closing the modal and refreshing
    // doesn't silently reopen it, and the URL stays shareable-but-clean.
    //
    // history.replaceState rather than router.replace: arriving here via a
    // client-side router.push (the notification bell) means that push is
    // still in flight, and a router.replace races with it — the push commits
    // its URL last and the param comes back. A plain history edit doesn't
    // contend with the router, and no re-render is needed since the modal is
    // already driven by the parent's state.
    window.history.replaceState(null, "", window.location.pathname);
    // onOpen is a setState from the parent page and is stable enough; adding
    // it here would re-run the effect on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  return null;
}

/**
 * Opens a record's detail modal from a `?lead=<id>` / `?customer=<id>` query
 * param, which is how notification links target a specific record.
 *
 * useSearchParams needs a Suspense boundary, so it's isolated in this tiny
 * component rather than forcing one around an entire page.
 */
export function RecordDeepLink(props: { param: string; onOpen: (id: string) => void }) {
  return (
    <Suspense>
      <Reader {...props} />
    </Suspense>
  );
}
