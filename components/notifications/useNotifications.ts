"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { NotificationType } from "@/lib/notificationTypes";

export type NotificationItem = {
  _id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  read: boolean;
  createdAt: string;
  createdBy?: { _id: string; name: string } | null;
};

const POLL_MS = 45_000;

/**
 * One polling loop shared by the desktop and mobile bells via context, so
 * mounting both doesn't double the request rate.
 */
export function useNotificationsState() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  // Guards against a slow poll landing after a newer one and reviving stale
  // state — notably after "mark all read", which would flash the badge back.
  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const res = await fetch("/api/notifications?limit=20");
      if (!res.ok) throw new Error("fetch failed");
      const data = await res.json();
      if (id !== requestId.current) return;
      setItems(data.notifications ?? []);
      setUnreadCount(data.unreadCount ?? 0);
      setError(false);
    } catch {
      if (id === requestId.current) setError(true);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Deferred like the other pages in this app: refresh() resolves state
    // asynchronously, but calling it straight from an effect body still
    // trips react-hooks/set-state-in-effect.
    queueMicrotask(() => void refresh());
    const timer = setInterval(() => {
      // Skip polling while the tab is hidden — it just burns requests.
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);

    // Catch up immediately when the user comes back to a backgrounded tab.
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const markRead = useCallback(async (id: string) => {
    // Optimistic: the panel closes on click, so the update must be instant.
    let wasUnread = false;
    setItems((prev) =>
      prev.map((n) => {
        if (n._id === id && !n.read) wasUnread = true;
        return n._id === id ? { ...n, read: true } : n;
      })
    );
    if (wasUnread) setUnreadCount((c) => Math.max(0, c - 1));

    try {
      const res = await fetch(`/api/notifications/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ read: true }),
      });
      if (!res.ok) throw new Error("patch failed");
      const data = await res.json();
      setUnreadCount(data.unreadCount ?? 0);
    } catch {
      void refresh();
    }
  }, [refresh]);

  const markAllRead = useCallback(async () => {
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
    try {
      const res = await fetch("/api/notifications/mark-all-read", { method: "POST" });
      if (!res.ok) throw new Error("mark-all failed");
    } catch {
      void refresh();
    }
  }, [refresh]);

  return { items, unreadCount, loading, error, refresh, markRead, markAllRead };
}
