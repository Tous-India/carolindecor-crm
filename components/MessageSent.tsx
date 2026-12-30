"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { useCanEditRecord } from "@/components/WhatsAppButton";
import { formatDate } from "@/lib/formatDate";
import type { MessageSentMark } from "@/lib/messageSent";
import type { OwnerRef } from "@/lib/types";

type Kind = "leads" | "customers";

/** Sets or removes the mark on one record. Returns what is now stored. */
export async function setMessageSent(
  kind: Kind,
  id: string,
  sent: boolean
): Promise<{ mark: MessageSentMark } | { error: string }> {
  try {
    const res = await fetch(`/api/${kind}/${id}/message-sent`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sent }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: data.error ?? "Could not change the message mark." };
    return { mark: data.mark };
  } catch {
    return { error: "Could not reach the server. Try again." };
  }
}

function describe(record: MessageSentMark) {
  const by = record.messageSentByName ? ` by ${record.messageSentByName}` : "";
  return `${formatDate(record.messageSentAt)}${by}`;
}

/** Beside a name in the lists. Nothing when it isn't marked. */
export function MessageSentBadge({ record }: { record: MessageSentMark }) {
  if (!record.messageSentAt) return null;
  return (
    <span
      title={`WhatsApp message sent, ${describe(record)}`}
      className="mt-0.5 inline-flex shrink-0 items-center gap-0.5 rounded-brand bg-success/10 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-success"
    >
      <Check size={10} strokeWidth={3} />
      Msg sent
    </span>
  );
}

/** In the detail views: whether a message was sent, who said so and when. */
export function MessageSentField({
  kind,
  record,
  onChanged,
}: {
  kind: Kind;
  record: MessageSentMark & { _id: string; owner?: OwnerRef | string | null };
  onChanged: (mark: MessageSentMark) => void;
}) {
  const canEdit = useCanEditRecord(kind);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sent = !!record.messageSentAt;

  async function change() {
    setBusy(true);
    setError(null);
    const result = await setMessageSent(kind, record._id, !sent);
    setBusy(false);
    if ("error" in result) setError(result.error);
    else onChanged(result.mark);
  }

  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>{sent ? `Sent ${describe(record)}` : "Not sent"}</span>
      {canEdit(record) && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void change()}
          className="inline-flex h-8 items-center rounded-brand border border-ink/10 bg-white px-2.5 text-xs font-medium text-ink-secondary shadow-sm hover:bg-sidebar/70 hover:text-ink disabled:opacity-60"
        >
          {busy ? "Saving…" : sent ? "Undo" : "Mark as sent"}
        </button>
      )}
      {error && (
        <span role="alert" className="text-xs text-danger">
          {error}
        </span>
      )}
    </span>
  );
}
