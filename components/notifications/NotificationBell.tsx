"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, Check } from "lucide-react";
import { useNotifications } from "@/components/notifications/NotificationsProvider";
import type { NotificationItem } from "@/components/notifications/useNotifications";
import { formatDate } from "@/lib/formatDate";

function relativeTime(iso: string) {
  const then = new Date(iso).getTime();
  const mins = Math.round((Date.now() - then) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(iso);
}

function Row({
  item,
  onSelect,
}: {
  item: NotificationItem;
  onSelect: (item: NotificationItem) => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(item)}
        className={`flex w-full gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-primary/5 ${
          item.read ? "" : "bg-primary/[0.06]"
        }`}
      >
        <span
          aria-hidden
          className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
            item.read ? "bg-transparent" : "bg-primary"
          }`}
        />
        <span className="min-w-0 flex-1">
          <span
            className={`block truncate text-sm ${
              item.read ? "text-ink-secondary" : "font-medium text-ink"
            }`}
          >
            {item.title}
          </span>
          <span className="mt-0.5 block text-xs text-ink-secondary">{item.body}</span>
          <span className="mt-1 block text-[11px] text-ink-secondary/80">
            {relativeTime(item.createdAt)}
            {item.createdBy?.name ? ` · ${item.createdBy.name}` : ""}
          </span>
        </span>
      </button>
    </li>
  );
}

export function NotificationBell({
  /** Mobile renders the panel as a full-width sheet under the top bar. */
  variant = "desktop",
  onNavigate,
}: {
  variant?: "desktop" | "mobile";
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const { items, unreadCount, loading, error, markRead, markAllRead } = useNotifications();
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ top: number; left: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Close on outside click and on Escape. The panel is portalled to <body>,
  // so it isn't inside containerRef any more — both refs have to be checked
  // or clicking a notification would close the panel before it navigates.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      const t = e.target as Node;
      if (!containerRef.current?.contains(t) && !panelRef.current?.contains(t)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function handleSelect(item: NotificationItem) {
    void markRead(item._id);
    setOpen(false);
    onNavigate?.();
    router.push(item.link);
  }

  const badge = unreadCount > 99 ? "99+" : String(unreadCount);

  function toggle() {
    // Measure on open rather than in an effect: the panel is fixed-positioned
    // in a portal, so it needs the trigger's viewport rect to sit under it.
    if (!open) {
      const r = triggerRef.current?.getBoundingClientRect();
      if (r) setAnchor({ top: r.bottom + 8, left: r.left });
    }
    setOpen((v) => !v);
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-label={unreadCount ? `Notifications (${unreadCount} unread)` : "Notifications"}
        aria-expanded={open}
        className="relative flex h-9 w-9 items-center justify-center rounded-brand text-ink-secondary transition-colors hover:bg-primary/10 hover:text-ink"
      >
        <Bell size={19} />
        {unreadCount > 0 && (
          <span
            className={`absolute -right-0.5 -top-0.5 flex h-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-none text-white ${
              unreadCount > 9 ? "min-w-[20px]" : "w-4"
            }`}
          >
            {badge}
          </span>
        )}
      </button>

      {/* Guarded because this component server-renders: createPortal needs a
          real document, and reaching for document.body during SSR throws and
          500s the whole page. Rendering nothing on the server is correct and
          can't cause a hydration mismatch — the portal's children live on
          <body>, not in this subtree, and it's empty while closed anyway. */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
          {open && (
            <motion.div
              ref={panelRef}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.14, ease: "easeOut" }}
              // Portalled to <body>. The bell lives inside the sidebar, which
              // is position:fixed and therefore its own stacking context — a
              // panel left in place is trapped inside it no matter how high
              // its z-index goes. Escaping to the body is what actually lets
              // --z-popover order it against page content.
              style={
                variant === "mobile"
                  ? undefined
                  : { top: anchor?.top ?? 0, left: anchor?.left ?? 0 }
              }
              className={`fixed z-[var(--z-popover)] overflow-hidden rounded-brand border border-ink/10 bg-white shadow-lg ${
                variant === "mobile"
                  ? // Viewport-anchored so a 390px screen gets a full-width
                    // sheet instead of a panel clipped off-screen.
                    "inset-x-3 top-14 max-h-[70vh]"
                  : // Opens rightward into the content area; right-anchoring
                    // would push a 340px panel off the left of the screen.
                    "max-h-[70vh] w-[340px]"
              }`}
            >
            <div className="flex items-center justify-between gap-2 border-b border-ink/10 px-3 py-2.5">
              <h2 className="font-heading text-sm font-semibold text-ink">Notifications</h2>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-primary/80"
                >
                  <Check size={13} />
                  Mark all as read
                </button>
              )}
            </div>

            <div className="max-h-[calc(70vh-44px)] overflow-y-auto overscroll-contain">
              {loading ? (
                <p className="px-3 py-8 text-center text-sm text-ink-secondary">Loading...</p>
              ) : error ? (
                <p className="px-3 py-8 text-center text-sm text-ink-secondary">
                  Couldn&apos;t load notifications.
                </p>
              ) : items.length === 0 ? (
                <div className="px-4 py-10 text-center">
                  <Bell size={22} className="mx-auto text-ink-secondary/40" />
                  <p className="mt-2 text-sm font-medium text-ink">You&apos;re all caught up</p>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Assignments and updates will show up here.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-ink/5">
                  {items.map((item) => (
                    <Row key={item._id} item={item} onSelect={handleSelect} />
                  ))}
                </ul>
              )}
            </div>
            </motion.div>
          )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
