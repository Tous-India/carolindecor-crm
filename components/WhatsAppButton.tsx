"use client";

import { MessageCircle } from "lucide-react";
import { useSession } from "next-auth/react";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { openWhatsApp, whatsappUrl } from "@/lib/whatsapp";
import type { OwnerRef } from "@/lib/types";

/**
 * Whether the signed-in user may change this record — the same rule the
 * server applies. Opening a chat is recorded on the timeline, so it is only
 * offered to someone whose entry will be accepted.
 */
export function useCanEditRecord(kind: "leads" | "customers") {
  const { data: session } = useSession();
  const { can } = usePermissions();
  const editAny = can(kind === "leads" ? "leads.edit_any" : "customers.edit_any");
  return (record: { owner?: OwnerRef | string | null }) => {
    const owner = typeof record.owner === "string" ? record.owner : record.owner?._id;
    return editAny || (!!owner && owner === session?.user?.id);
  };
}

/** Beside the phone number in the detail views. Renders nothing for a number WhatsApp can't open. */
export function WhatsAppButton({
  kind,
  record,
  onLogged,
  text,
  label = "WhatsApp",
}: {
  kind: "leads" | "customers";
  record: { _id: string; phone?: string; owner?: OwnerRef | string | null };
  /** The timeline has a new entry. */
  onLogged?: () => void;
  /** Typed into the chat, for the user to check and send. */
  text?: string;
  label?: string;
}) {
  const canEdit = useCanEditRecord(kind);
  if (!whatsappUrl(record.phone) || !canEdit(record)) return null;
  return (
    <button
      type="button"
      onClick={() =>
        void openWhatsApp(kind, record, text).then((result) => {
          if (result.ok) onLogged?.();
        })
      }
      className="inline-flex h-8 items-center gap-1.5 rounded-brand border border-success/25 bg-white px-2.5 font-sans text-xs font-medium text-success shadow-sm hover:bg-success/5"
    >
      <MessageCircle size={14} />
      {label}
    </button>
  );
}
