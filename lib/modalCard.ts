/**
 * Shared geometry for every modal in the app.
 *
 * Below md these used to be full-screen: `inset-0 h-[100dvh] w-full`, square
 * corners, edge to edge. Two problems with that. It reads as a new page
 * rather than a layer over the current one, so there is no visual cue that
 * dismissing returns you where you were. And a fixed 100dvh height stretches
 * a short dialog to the whole screen — the Import dialog opened with the file
 * chooser at the top and its buttons pinned to the bottom of the phone, a
 * hand's width of empty white between them.
 *
 * A centred card fixes both: 16px of backdrop either side and above/below
 * says "this is a layer", and a max-height with no height lets a short card
 * be short.
 *
 * dvh, not vh: on iOS Safari `vh` is the height with the toolbar *hidden*,
 * so a `100vh`-based cap is taller than what you can actually see and the
 * footer sits under the toolbar. dvh tracks the toolbar as it collapses.
 *
 * `w-[calc(100%-32px)]` resolves against the viewport because the element is
 * `fixed` — its containing block is the initial containing block, not the
 * parent.
 *
 * Two variants because the modals come in two internal shapes; both share
 * their outer geometry so they can never drift apart.
 */

/** Position, size and surface. Shared by both variants. */
const BASE =
  "fixed left-1/2 top-1/2 z-[var(--z-modal)] w-[calc(100%-32px)] max-h-[calc(100dvh-64px)] " +
  "-translate-x-1/2 -translate-y-1/2 rounded-brand bg-white shadow-xl";

/**
 * Fixed header, scrolling middle, fixed footer.
 *
 * `flex-col` with a max-height and NO height: the card is as tall as its
 * content until it hits the cap, at which point the middle region (the one
 * with `min-h-0 flex-1 overflow-y-auto`) takes the scrolling.
 */
export const MODAL_PANEL = `${BASE} flex flex-col overflow-hidden supports-[overflow:clip]:overflow-clip`;

/**
 * The part of a MODAL_PANEL that scrolls. Everything tall goes in here, and
 * the buttons go after it, so they are always on screen.
 *
 * `relative` matters: a dropdown in a form carries a hidden, absolutely
 * positioned native select. Without a positioned scroll area those hang off
 * the panel instead, make it taller than it looks, and the browser can then
 * scroll the panel itself: title gone, blank space below. overflow-clip above
 * is the second lock, since a clipped box can't be scrolled at all.
 */
export const MODAL_BODY = "relative min-h-0 flex-1 overflow-y-auto";

/** One scrolling region, padding on the card itself — short dialogs. */
export const MODAL_SHEET = `${BASE} overflow-y-auto`;
