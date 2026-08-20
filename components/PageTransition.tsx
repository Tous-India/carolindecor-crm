"use client";

import type { ReactNode } from "react";

/**
 * Wrapper for the content region.
 *
 * This used to be a framer-motion div keyed on the pathname, animating from
 * `opacity: 0, y: 6` on every navigation. That meant each route change faded
 * the whole region out and back in — and because the incoming page also
 * started in its loading state, the sequence you actually saw was blank ->
 * "Loading..." -> content, twice-animated. The transition was a large part of
 * what read as flicker.
 *
 * Pages now keep their previous data on screen while refetching, so there is
 * nothing to hide behind a fade, and re-animating on a cached instant render
 * would only add latency to a navigation that is otherwise imperceptible.
 *
 * Kept as a component (rather than deleted at the call site) so the content
 * region still has one place to own layout concerns.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
