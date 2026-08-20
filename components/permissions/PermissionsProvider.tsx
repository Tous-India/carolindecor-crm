"use client";

import { createContext, useContext, useEffect, useState } from "react";
import type { PermissionKey } from "@/lib/permissions";

type Ctx = {
  permissions: Set<PermissionKey>;
  loading: boolean;
  /** UI gating only — the server enforces the same checks independently. */
  can: (key: PermissionKey) => boolean;
  canAny: (keys: PermissionKey[]) => boolean;
};

const Context = createContext<Ctx | null>(null);

export function PermissionsProvider({ children }: { children: React.ReactNode }) {
  const [permissions, setPermissions] = useState<Set<PermissionKey>>(new Set());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/account/permissions")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("failed"))))
      .then((data) => setPermissions(new Set(data.permissions ?? [])))
      .catch(() => setPermissions(new Set()))
      .finally(() => setLoading(false));
  }, []);

  const value: Ctx = {
    permissions,
    loading,
    can: (key) => permissions.has(key),
    canAny: (keys) => keys.some((k) => permissions.has(k)),
  };

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function usePermissions() {
  const ctx = useContext(Context);
  if (!ctx) throw new Error("usePermissions must be used inside PermissionsProvider");
  return ctx;
}
