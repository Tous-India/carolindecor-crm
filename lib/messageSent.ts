/**
 * "WhatsApp message sent": the Yes/No mark from the old tracking sheet.
 *
 * A person sets it and a person removes it. Nothing else may: opening a chat
 * is recorded separately (lib/whatsapp) and proves nothing about a message.
 */
export const MESSAGE_SENT_TEXT = "Marked WhatsApp message as sent";
export const MESSAGE_NOT_SENT_TEXT = "Removed the WhatsApp message sent mark";

/** What a lead or customer stores. All empty on a record never marked. */
export type MessageSentMark = {
  messageSentAt?: string | null;
  messageSentBy?: string | null;
  /** Kept beside the id, so it still reads after someone leaves the team. */
  messageSentByName?: string | null;
};

/** The ?messageSent= filter. */
export const MESSAGE_SENT_FILTERS = [
  { value: "", label: "Message: any" },
  { value: "yes", label: "Message sent" },
  { value: "no", label: "Message not sent" },
];

/** null also matches records saved before the mark existed. */
export function messageSentFilter(value: string | null): Record<string, unknown> | null {
  if (value === "yes") return { messageSentAt: { $ne: null } };
  if (value === "no") return { messageSentAt: null };
  return null;
}
