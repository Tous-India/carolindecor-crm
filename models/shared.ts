import { Schema } from "mongoose";
import { ACTIVITY_TYPES, CALL_OUTCOMES } from "@/lib/constants";

// Shared by Lead and Customer — a free-form timeline entry (call/email/note/
// stage or status change).
export const ActivitySchema = new Schema(
  {
    type: { type: String, enum: ACTIVITY_TYPES, required: true },
    text: { type: String, required: true },
    date: { type: Date, default: Date.now },
    by: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // Set only on type: "call". Kept on the activity entry rather than in a
    // parallel Call model, so the timeline stays one ordered stream and the
    // outcome doesn't have to be parsed back out of `text`.
    outcome: { type: String, enum: CALL_OUTCOMES, default: null },
    durationMinutes: { type: Number, default: null },
    // True on a note someone typed. No default: an entry without it is either
    // written by the CRM or older than the field (see lib/activityEntries).
    manual: { type: Boolean },
    // The last edit. The text before it is kept in the audit log.
    editedAt: { type: Date },
    editedBy: { type: Schema.Types.ObjectId, ref: "User" },
    editedByName: { type: String },
  },
  { _id: true }
);
