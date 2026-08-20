"use client";

import { createContext, useContext } from "react";
import { useNotificationsState } from "@/components/notifications/useNotifications";

type NotificationsContext = ReturnType<typeof useNotificationsState>;

const Context = createContext<NotificationsContext | null>(null);

/**
 * Wraps the dashboard so the desktop sidebar bell and the mobile top-bar
 * bell share one polling loop and one unread count — both are mounted at
 * once (only one is visible per breakpoint), and two independent loops would
 * double the request rate and let the badges disagree.
 */
export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const value = useNotificationsState();
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useNotifications() {
  const ctx = useContext(Context);
  if (!ctx) throw new Error("useNotifications must be used inside NotificationsProvider");
  return ctx;
}
