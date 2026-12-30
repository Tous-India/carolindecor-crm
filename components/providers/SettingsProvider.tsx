"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ClientSettings } from "@/lib/clientSettings";
import { fetchJson } from "@/lib/fetchJson";

const Context = createContext<{ settings: ClientSettings; reload: () => Promise<void> } | null>(null);

const RECHECK_MS = 60_000;

/**
 * The lists and business settings, read on the server with the page and kept
 * current: a tab left open picks up another person's change when someone
 * comes back to it. A failed re-check keeps what is there.
 */
export function SettingsProvider({ initial, children }: { initial: ClientSettings; children: React.ReactNode }) {
  const [settings, setSettings] = useState(initial);
  const checkedAt = useRef(0);

  const reload = useCallback(async () => {
    checkedAt.current = Date.now();
    try {
      setSettings(await fetchJson("/api/settings/current"));
    } catch {
      // The server checks every value again, so an old list can do no harm.
    }
  }, []);

  useEffect(() => {
    checkedAt.current = Date.now();
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - checkedAt.current > RECHECK_MS) void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);

  const value = useMemo(() => ({ settings, reload }), [settings, reload]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

function useSettingsContext() {
  const context = useContext(Context);
  if (!context) throw new Error("useSettings must be used inside SettingsProvider");
  return context;
}

export const useSettings = () => useSettingsContext().settings;
export const useLists = () => useSettingsContext().settings.lists;
export const useReloadSettings = () => useSettingsContext().reload;
