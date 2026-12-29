"use client";

import { createContext, useContext, useMemo } from "react";
import type { PermissionKey } from "@/lib/permissions";

type Ctx = {
  permissions: Set<PermissionKey>;
  /** UI gating only — the server enforces the same checks independently. */
  can: (key: PermissionKey) => boolean;
  canAny: (keys: PermissionKey[]) => boolean;
};

const Context = createContext<Ctx | null>(null);

/**
 * The permissions come from the dashboard layout, on the server. Fetching
 * them here instead left a window with an empty set, in which links and
 * buttons the user does have were missing.
 */
export function PermissionsProvider({
  permissions: keys,
  children,
}: {
  permissions: PermissionKey[];
  children: React.ReactNode;
}) {
  const value = useMemo<Ctx>(() => {
    const permissions = new Set(keys);
    return {
      permissions,
      can: (key) => permissions.has(key),
      canAny: (wanted) => wanted.some((k) => permissions.has(k)),
    };
  }, [keys]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function usePermissions() {
  const ctx = useContext(Context);
  if (!ctx) throw new Error("usePermissions must be used inside PermissionsProvider");
  return ctx;
}
