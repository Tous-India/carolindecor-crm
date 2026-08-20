"use client";

import { useEffect, useRef } from "react";

/**
 * Ceiling on the document-overflow give-back below. Sized for the class of
 * problem it exists for — a margin collapsing through the page root, which is
 * a single gap of the page's own spacing scale — with room to spare.
 */
const MAX_SPILL_CORRECTION = 48;

/**
 * Shared top offsets, so tables on different pages can agree on one height.
 *
 * Each page measures its own distance from the top of the viewport, and those
 * differ: All Leads carries a stage-tab row that All Customers does not, so
 * its table starts ~15px lower and a purely per-page measurement made it
 * ~15px shorter. Two lists that look the same should BE the same, and the
 * jump was visible switching between them.
 *
 * Pages in a group settle on the SMALLEST offset any of them reported — the
 * roomiest page sets the height and the others match it. Taking the largest
 * instead was the obvious first move and it is the wrong one: it makes every
 * table as short as the busiest page, so the quiet pages visibly lose space
 * to a row of chrome they do not even have.
 *
 * Growing the busier page instead is safe because it only has to fit inside
 * the page's bottom padding, and the difference here (one tab row, ~15px) is
 * smaller than that. Where it is not, apply() clamps per page so the table
 * still cannot cross the fold — equal heights are worth a lot, but not an
 * overflowing table.
 *
 * Keyed by viewport width so the minimum cannot ratchet. Without that, one
 * narrow window where a filter row wrapped would fix the group's offset for
 * good, and every page would stay wrong after the window changed again.
 */
const groupTops = new Map<string, { width: number; top: number }>();

/**
 * Mirrored into sessionStorage so the group survives a reload.
 *
 * Only one of these pages is mounted at a time, so the group learns its
 * minimum by being visited. Held in memory alone, that knowledge dies on
 * refresh: land on Leads first and its table is briefly sized to its own
 * chrome, matching Customers only after you have been there. Persisting it
 * means that happens once ever rather than once per reload.
 *
 * sessionStorage, not local: it is a measurement of this window's layout, and
 * a stale value from a differently sized window is worse than no value. The
 * width key already guards that; the session scope makes it belt and braces.
 */
const STORE_PREFIX = "carol-crm:table-top:";

function readStored(group: string, width: number): number | null {
  try {
    const raw = sessionStorage.getItem(STORE_PREFIX + group);
    if (!raw) return null;
    const [w, t] = raw.split(":").map(Number);
    return w === width && Number.isFinite(t) ? t : null;
  } catch {
    // Private mode and friends. A missing cache is not an error here.
    return null;
  }
}

function writeStored(group: string, width: number, top: number) {
  try {
    sessionStorage.setItem(STORE_PREFIX + group, `${width}:${top}`);
  } catch {
    /* ignore */
  }
}

function sharedTop(group: string, measured: number, width: number) {
  let prev = groupTops.get(group);
  if (!prev || prev.width !== width) {
    const stored = readStored(group, width);
    prev = stored === null ? undefined : { width, top: stored };
  }

  const top = prev ? Math.min(prev.top, measured) : measured;
  if (!prev || top !== prev.top) {
    groupTops.set(group, { width, top });
    writeStored(group, width, top);
  } else {
    groupTops.set(group, { width, top });
  }
  return top;
}

/** Smallest gap left under a grouped table before the height is clamped. */
const MIN_FOLD_GAP = 8;

/**
 * Sizes a scroll container to the room left below it in the viewport.
 *
 * Two things come out of this. The table's horizontal scrollbar stays at the
 * bottom of what you can actually see, instead of sitting at the bottom of a
 * long table where reaching it means scrolling the whole page down first. And
 * the table occupies the same rectangle no matter how many rows are in it.
 *
 * That second point is why this writes `height` and not `max-height`. A cap
 * only bites once there are enough rows to hit it, so a four-row tab drew a
 * short table and a twenty-row tab drew a tall one — switching between the
 * stage tabs on Leads made the card jump around under the cursor, and the
 * page's whole lower half moved with it. A fixed height costs some empty
 * space under the last row of a short list, which is a much better trade than
 * a layout that resizes every time you filter it.
 *
 * The height is measured rather than hard-coded as `calc(100vh - 20rem)`: the
 * space above the table differs per page (Leads has stage tabs, Customers a
 * count line) and changes at runtime when a filter bar wraps or the bulk bar
 * appears. A fixed offset would be wrong on at least one page and would drift
 * the moment any of them gained a row of chrome.
 *
 * Pages that should nonetheless match each other pass the same `group`, which
 * settles them all on the largest measured offset — see sharedTop. That keeps
 * the measurement (so nothing overflows) while removing the difference.
 *
 * Written straight to `style.height` rather than through React state: this
 * recomputes on every resize, and re-rendering a table of rows to move a
 * number is wasted work. `minHeight` keeps the table usable on a short
 * viewport instead of collapsing to a sliver.
 */
export function useBoundedTableHeight({
  minHeight = 260,
  /**
   * Extra room below the container, on top of the page's own bottom padding.
   *
   * Zero by default, because <main> already ends in `py-6` and that padding
   * is the breathing room. This used to be 24, which bought a second gap
   * nobody asked for — and the padding was then subtracted a SECOND time by
   * the spill correction, since sizing to the full viewport pushed it past
   * the fold and showed up as document overflow. Between them the table
   * stopped about 50px short of where it should have ended.
   */
  bottomGap = 0,
  /**
   * Opt into a shared height with other pages using the same key.
   *
   * Omit it and the table sizes to its own page, which is right where the
   * chrome above genuinely differs in kind — the Projects table sits under a
   * total-value card that the record lists have no equivalent of, and forcing
   * it into their group would either strand it below the fold or leave a
   * hole under everything else.
   */
  group,
}: { minHeight?: number; bottomGap?: number; group?: string } = {}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let applied = "";
    // Last computed target, used to detect that nothing above or below the
    // container has moved.
    let lastBase = -1;

    function apply() {
      if (!el) return;
      // A hidden element has an all-zero rect, and sizing that would stick a
      // meaningless height on it. This used to be a desktop-only media check,
      // back when the table was replaced by a card list below md; now the
      // table renders at every width and only genuine hiding matters.
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        if (applied) {
          el.style.removeProperty("height");
          applied = "";
          lastBase = -1;
        }
        return;
      }

      // Space taken by whatever sits below the table inside the page — the
      // bulk action bar, mainly, which appears once rows are selected.
      //
      // Measured as the gap between the container's bottom edge and the page
      // root's, which is invariant to the height we set: everything below
      // shifts with the container, so the difference stays the height of that
      // content. Sizing to the viewport alone pushed the bulk bar off the
      // bottom of the screen the moment a row was selected.
      const pageRoot = el.closest("main")?.firstElementChild;
      const below = pageRoot
        ? Math.max(0, pageRoot.getBoundingClientRect().bottom - rect.bottom)
        : 0;

      // <main> ends in padding (py-6), and that padding lives OUTSIDE the
      // page root measured above — so `below` cannot see it. Sizing to the
      // raw viewport therefore pushed it past the fold, where it resurfaced
      // as document overflow and got subtracted a second time by the spill
      // correction. Reserving it explicitly here means it is accounted for
      // once: the table ends exactly on the page's own bottom padding.
      const main = el.closest("main");
      const mainPadBottom = main
        ? parseFloat(getComputedStyle(main).paddingBottom) || 0
        : 0;

      // The group's offset, not necessarily this page's own — see sharedTop.
      const top = group
        ? sharedTop(group, rect.top, window.innerWidth)
        : rect.top;

      let base = Math.round(
        Math.max(minHeight, window.innerHeight - top - mainPadBottom - bottomGap - below)
      );

      // The shared height is measured from the roomiest page in the group, so
      // on a busier one it can reach further down than that page has room
      // for. Normally it still lands inside the bottom padding — that is the
      // whole reason growing the busier page is safe — but if the gap between
      // the two pages ever exceeds the padding, this stops the table crossing
      // the fold and taking its horizontal scrollbar with it. The pages fall
      // out of step in that case, which is the lesser fault.
      if (group) {
        const room = Math.round(window.innerHeight - rect.top - below - MIN_FOLD_GAP);
        base = Math.max(minHeight, Math.min(base, room));
      }

      // `base` depends only on what is above and below the container, neither
      // of which our own write changes — so this guard stops the
      // ResizeObserver from feeding itself the moment the layout settles.
      if (base === lastBase) return;
      lastBase = base;

      el.style.height = `${base}px`;

      // Filling the viewport exactly is not enough: on the Leads page the
      // document still overflowed by 16px, which sits inside <main> but
      // outside its only child's border box — a margin collapsing through the
      // page root, invisible to every element measurement above. Rather than
      // hunt each such quirk, hand back whatever the document actually
      // spills. Reading scrollHeight here forces one synchronous layout,
      // which is the price of measuring the write we just made.
      //
      // CLAMPED, because this correction only ever subtracts and the guard
      // above means it is never revisited while the page stays put. An
      // unclamped reading let one transient overflow — a filter row wrapping,
      // the skeleton giving way to the real table — permanently steal a
      // couple of hundred pixels, leaving a band of dead space under a table
      // that was busy scrolling rows out of sight. The quirk this exists for
      // is a collapsed margin, tens of pixels at most; anything larger is
      // some other element overflowing and is not the table's to absorb.
      const de = document.documentElement;
      const spill = Math.min(
        Math.max(0, de.scrollHeight - de.clientHeight),
        MAX_SPILL_CORRECTION
      );
      const final = Math.max(minHeight, base - spill);
      if (final !== base) el.style.height = `${final}px`;
      applied = `${final}px`;
    }

    apply();

    // The page's own height changes when filters wrap or the bulk bar
    // appears, both of which move the table's top edge.
    const observer = new ResizeObserver(apply);
    if (el.parentElement) observer.observe(el.parentElement);
    observer.observe(document.body);

    window.addEventListener("resize", apply);
    // Rotating a phone changes the viewport without always firing resize
    // first on every browser.
    window.addEventListener("orientationchange", apply);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", apply);
      window.removeEventListener("orientationchange", apply);
    };
  }, [minHeight, bottomGap, group]);

  return ref;
}
