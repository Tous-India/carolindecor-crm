import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

/**
 * Security-relevant actions that need a record independent of the thing they
 * acted on.
 *
 * It exists for admin password resets in particular: an admin who sets
 * someone's password can then sign in as them, and nothing else in the system
 * would show that happened. Notifying the affected user covers the honest
 * case; this covers the rest.
 *
 * Append-only by convention — nothing in the app updates or deletes rows.
 */
export const AUDIT_ACTIONS = [
  "password_reset_by_admin",
  "user_deactivated",
  "user_reactivated",
  "permissions_changed",
  // Removal used to be blocked while the member owned records, so it left no
  // trace worth keeping. Now it silently unassigns them, and the count of
  // what was orphaned is the thing you'd want later.
  "user_removed",
  // Deleting a record leaves nothing behind on the record itself, so the
  // trail has to live here. One row per record, bulk deletes included.
  "lead_deleted",
  "customer_deleted",
  "project_deleted",
  "service_request_deleted",
  // Money. Kept here and not on the customer's timeline, which people
  // without payments.view can read.
  "payment_recorded",
  "payment_cancelled",
  "contract_changed",
  "handover_date_cleared",
  "payment_edited",
  // Manual timeline entries. The old text is kept here.
  "activity_edited",
  "activity_deleted",
  "list_changed",
  "business_settings_changed",
  "member_email_changed",
] as const;

/** What kind of record a deletion row is about. */
export const AUDIT_RECORD_KINDS = ["lead", "customer", "project", "service_request", "setting"] as const;
export type AuditRecordKind = (typeof AUDIT_RECORD_KINDS)[number];

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

const AuditLogSchema = new Schema(
  {
    action: { type: String, enum: AUDIT_ACTIONS, required: true, index: true },
    /** Who performed it. */
    actor: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    actorEmail: { type: String, required: true },
    /**
     * Who it was done to, for actions on a team member. Absent on record
     * deletions, which use the record fields below instead.
     */
    target: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
    targetEmail: { type: String, default: "" },
    /** The record a deletion removed — its id and a readable label. */
    recordKind: { type: String, enum: AUDIT_RECORD_KINDS, default: null },
    recordId: { type: Schema.Types.ObjectId, default: null, index: true },
    recordLabel: { type: String, default: "" },
    /** Free-form specifics, e.g. which permissions changed. */
    detail: { type: String, default: "" },
  },
  { timestamps: true }
);

AuditLogSchema.index({ createdAt: -1 });

export type AuditLogDoc = InferSchemaType<typeof AuditLogSchema>;

export const AuditLog: Model<AuditLogDoc> =
  models.AuditLog ?? model<AuditLogDoc>("AuditLog", AuditLogSchema);
