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
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

const AuditLogSchema = new Schema(
  {
    action: { type: String, enum: AUDIT_ACTIONS, required: true, index: true },
    /** Who performed it. */
    actor: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    actorEmail: { type: String, required: true },
    /** Who it was done to. */
    target: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    targetEmail: { type: String, required: true },
    /** Free-form specifics, e.g. which permissions changed. */
    detail: { type: String, default: "" },
  },
  { timestamps: true }
);

AuditLogSchema.index({ createdAt: -1 });

export type AuditLogDoc = InferSchemaType<typeof AuditLogSchema>;

export const AuditLog: Model<AuditLogDoc> =
  models.AuditLog ?? model<AuditLogDoc>("AuditLog", AuditLogSchema);
