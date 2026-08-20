import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { CLIENT_TYPES, INTERESTED_IN_OPTIONS, SOURCES, STAGES } from "@/lib/constants";
import { ActivitySchema } from "@/models/shared";

const LeadSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true },
    clientType: { type: String, enum: CLIENT_TYPES },
    interestedIn: { type: [String], enum: INTERESTED_IN_OPTIONS, default: [] },
    source: { type: String, enum: SOURCES, required: true },
    stage: { type: String, enum: STAGES, default: "New" },
    // Set when the stage becomes "Lost", cleared when it moves out. Drives
    // the 15-day automated document cleanup.
    lostAt: { type: Date, default: null, index: true },
    // Nullable: removing a team member unassigns their records rather than
    // blocking the removal, so "no owner" is a real state a lead can be in.
    // It is deliberately visible rather than quiet — see the Unassigned
    // filter on Leads and the dashboard count.
    owner: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: false,
      default: null,
      index: true,
    },
    estimatedBudget: { type: Number },
    // Manually flagged as high-priority. Indexed because every lead list
    // sorts on it before its own ordering.
    isHot: { type: Boolean, default: false, index: true },
    // Set only by the spreadsheet importer. Duplicates are allowed in by
    // design, so this is what makes an imported one identifiable later.
    importedAt: { type: Date, default: null },
    nextFollowUpDate: { type: Date, index: true },
    tags: { type: [String], default: [] },
    activityLog: { type: [ActivitySchema], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

LeadSchema.index({ stage: 1 });
LeadSchema.index({ source: 1 });

export type LeadDoc = InferSchemaType<typeof LeadSchema>;

export const Lead: Model<LeadDoc> = models.Lead ?? model<LeadDoc>("Lead", LeadSchema);
