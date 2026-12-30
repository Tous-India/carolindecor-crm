"use client";

import { FileDown } from "lucide-react";
import type { RowAction } from "@/components/RowActionsMenu";

/**
 * Downloads the ticked rows. Fetched rather than navigated to: the ids go in
 * the body, because a few hundred of them are too long for an address.
 */
async function downloadSelected(entity: "leads" | "customers", ids: string[], format: "csv" | "xlsx") {
  try {
    const res = await fetch(`/api/${entity}/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, format }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return data.error ?? "The export failed. Try again.";
    }
    const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1];
    const url = URL.createObjectURL(await res.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = name ?? `${entity}.${format}`;
    link.click();
    // After the click has been handled: revoking at once cancels it in Safari.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return null;
  } catch {
    return "Could not reach the server. Try again.";
  }
}

/** The two "Export selected" items, for both bulk bars. */
export function exportSelectedActions(
  entity: "leads" | "customers",
  ids: string[],
  onError: (message: string) => void
): RowAction[] {
  return (["xlsx", "csv"] as const).map((format) => ({
    key: `export-${format}`,
    label: `Export selected (${format === "xlsx" ? "Excel" : "CSV"})`,
    icon: FileDown,
    onSelect: () => void downloadSelected(entity, ids, format).then((error) => error && onError(error)),
  }));
}
