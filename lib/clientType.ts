import { CLIENT_TYPES, type ClientType } from "@/lib/constants";

/**
 * Reads a Client Type sent by the Add / Edit forms.
 *
 * The forms send "" when the picker is left on "Select". The model's enum
 * rejects "", and that rejection used to escape the route as a bare 500 —
 * "Failed to create lead." with no reason, and an Edit form that couldn't
 * save any lead or customer that had never been given a client type.
 *
 * - blank ("", whitespace, null, undefined) → `undefined`: no value. On
 *   create the field is simply left out; on edit, assigning undefined clears
 *   it, so choosing "Select" again removes a client type.
 * - one of CLIENT_TYPES → that value.
 * - anything else → an error message for a 400.
 */
export type ClientTypeResult =
  | { ok: true; value: ClientType | undefined }
  | { ok: false; error: string };

export function parseClientType(raw: unknown): ClientTypeResult {
  if (raw === undefined || raw === null) return { ok: true, value: undefined };
  if (typeof raw !== "string") {
    return { ok: false, error: `Client Type must be one of: ${CLIENT_TYPES.join(", ")}.` };
  }
  const value = raw.trim();
  if (!value) return { ok: true, value: undefined };
  if ((CLIENT_TYPES as readonly string[]).includes(value)) {
    return { ok: true, value: value as ClientType };
  }
  return {
    ok: false,
    error: `Client Type "${value.slice(0, 60)}" is not valid. Choose one of: ${CLIENT_TYPES.join(", ")}, or leave it on Select.`,
  };
}
