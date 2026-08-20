import type { EmailPreferenceKey } from "@/lib/emailPreferences";

/**
 * Shared by the Notification model, the service, and the bell UI — so the
 * enum can't drift between schema validation and rendering.
 */
export const NOTIFICATION_TYPES = [
  "lead_assigned",
  "lead_reassigned",
  "customer_assigned",
  "service_request_assigned",
  "service_request_completed",
  "stage_changed",
  "lead_converted",
  "follow_up_due",
  "password_reset_by_admin",
  "records_unassigned",
  "lead_from_website",
] as const;

export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/**
 * Which email preference gates each type. `null` means in-app only — the
 * type has no email counterpart and never will be emailed by the seam.
 *
 * stage_changed and follow_up_due are defined but not yet triggered by any
 * handler: follow_up_due needs a scheduled job rather than a request-time
 * hook, and stage_changed wasn't in the requested trigger set.
 */
export const NOTIFICATION_EMAIL_PREFERENCE: Record<
  NotificationType,
  EmailPreferenceKey | null
> = {
  lead_assigned: "leadAssigned",
  lead_reassigned: "leadAssigned",
  customer_assigned: "customerAssigned",
  service_request_assigned: "serviceRequestAssigned",
  service_request_completed: "serviceRequestCompleted",
  stage_changed: null,
  lead_converted: "leadConverted",
  follow_up_due: "followUpDue",
  // In-app only, and deliberately not preference-gated: being told your own
  // password was changed by someone else is a security notice, not a
  // subscription you can turn off.
  password_reset_by_admin: null,
  // Also in-app only. Records left with no owner are invisible to everyone
  // whose scope filter matches on ownership, so this is the only thing that
  // surfaces them at the moment they appear — not something to opt out of.
  records_unassigned: null,
  // Website enquiries arrive unowned for exactly that reason, so the same
  // logic applies: this is the alert that somebody needs to pick it up.
  // In-app only for now — it would want its own preference key the day email
  // delivery is actually wired up, rather than borrowing leadAssigned, which
  // means something different.
  lead_from_website: null,
};
