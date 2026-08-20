import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { NOTIFICATION_TYPES } from "@/lib/notificationTypes";

const NotificationSchema = new Schema(
  {
    recipient: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true, trim: true },
    body: { type: String, required: true, trim: true },
    /** In-app route to the record this notification is about. */
    link: { type: String, required: true, trim: true },
    read: { type: Boolean, default: false },
    // Nullable so system-generated notifications (e.g. a future follow-up-due
    // cron) have somewhere to land without inventing a fake actor.
    createdBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

// The bell polls "my unread count" and "my recent, newest first" constantly —
// both are served by this one compound index.
NotificationSchema.index({ recipient: 1, read: 1, createdAt: -1 });

export type NotificationDoc = InferSchemaType<typeof NotificationSchema>;

export const Notification: Model<NotificationDoc> =
  models.Notification ?? model<NotificationDoc>("Notification", NotificationSchema);
