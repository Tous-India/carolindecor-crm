/**
 * Email notification preferences.
 *
 * NOTE: nothing sends email yet — there's no verified sending domain, and no
 * provider is wired up. These flags are stored and editable so the
 * preference is captured now and honoured the moment delivery goes live.
 * The Settings UI states this explicitly rather than implying it works.
 */
export const EMAIL_PREFERENCE_KEYS = [
  "leadAssigned",
  "customerAssigned",
  "followUpDue",
  "serviceRequestAssigned",
  "serviceRequestCompleted",
  "leadConverted",
] as const;

export type EmailPreferenceKey = (typeof EMAIL_PREFERENCE_KEYS)[number];

export const EMAIL_PREFERENCE_LABELS: Record<EmailPreferenceKey, string> = {
  leadAssigned: "A lead is assigned to me",
  customerAssigned: "A customer is assigned to me",
  followUpDue: "A follow-up is due",
  serviceRequestAssigned: "A service request is assigned to me",
  serviceRequestCompleted: "A service request is completed",
  leadConverted: "A lead is converted to a customer",
};

export type EmailPreferences = Record<EmailPreferenceKey, boolean>;

export const DEFAULT_EMAIL_PREFERENCES: EmailPreferences = Object.fromEntries(
  EMAIL_PREFERENCE_KEYS.map((k) => [k, true])
) as EmailPreferences;
