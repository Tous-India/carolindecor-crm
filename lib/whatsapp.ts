import { isValidIndianMobile, normalisePhone } from "@/lib/phone";

/**
 * The wa.me link for a number, or null when it isn't a valid Indian mobile —
 * callers hide the button rather than open a chat with nobody.
 */
export function whatsappUrl(phone: unknown, text?: string): string | null {
  const mobile = normalisePhone(phone);
  if (!isValidIndianMobile(mobile)) return null;
  return `https://wa.me/91${mobile}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

/** What the timeline says. Opening a chat is all the CRM can know about. */
export const WHATSAPP_OPENED_TEXT = "WhatsApp chat opened";

/**
 * Opens the chat and records that it was opened.
 *
 * The window opens first, inside the click: a browser blocks one opened after
 * waiting on a request. The log follows with `keepalive`, so it still lands
 * if the phone switches to the WhatsApp app and suspends this page.
 */
export async function openWhatsApp(
  kind: "leads" | "customers",
  record: { _id: string; phone?: string },
  text?: string
): Promise<{ ok: boolean }> {
  const url = whatsappUrl(record.phone, text);
  if (!url) return { ok: false };
  window.open(url, "_blank", "noopener,noreferrer");
  try {
    const res = await fetch(`/api/${kind}/${record._id}/whatsapp`, { method: "POST", keepalive: true });
    return { ok: res.ok };
  } catch {
    return { ok: false };
  }
}
