import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { CLIENT_TYPES, INTERESTED_IN_OPTIONS, SOURCES, SPAM_REASONS, STAGES } from "@/lib/constants";
import { ActivitySchema } from "@/models/shared";
import { normalisePhone } from "@/lib/phone";

const LeadSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    // The bare ten digits of `phone` — see lib/phone. Set by the hook below
    // on every save, never by hand. Duplicate checks and mobile search match
    // on this; `phone` keeps whatever the user typed, for display.
    //
    // Indexed but NOT unique: duplicates are allowed in by design (a repeat
    // enquiry, a family sharing a number) and are flagged, not refused.
    // Absent on records saved before it existed until the backfill runs.
    phoneNormalized: { type: String, index: true },
    email: { type: String, trim: true, lowercase: true },
    clientType: { type: String, enum: CLIENT_TYPES },
    interestedIn: { type: [String], enum: INTERESTED_IN_OPTIONS, default: [] },
    source: { type: String, enum: SOURCES, required: true },
    stage: { type: String, enum: STAGES, default: "New" },
    // Set when the stage becomes "Lost", cleared when it moves out.
    lostAt: { type: Date, default: null, index: true },
    // Set when the stage becomes "Won" (or the lead is converted), cleared
    // when it moves out. Won and deal value by month count from this, not
    // from when the enquiry arrived. See lib/leadStage.
    wonAt: { type: Date, default: null, index: true },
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
    // Spam is kept, never dropped: it sits in the Spam view, out of every
    // list, count and notification, until someone says "Not spam". Query it
    // with lib/spamFilter — `$ne: true`, because older leads have no field.
    isSpam: { type: Boolean, default: false, index: true },
    spamReasons: { type: [String], enum: SPAM_REASONS, default: [] },
    // Set by the website intake when the number already belongs to another
    // lead or customer. Points at the record so the lead can link to it —
    // resolved through the viewer's own scope on every read, so it never
    // reveals a record the viewer couldn't otherwise see.
    duplicateOf: {
      type: new Schema(
        {
          kind: { type: String, enum: ["lead", "customer"], required: true },
          id: { type: Schema.Types.ObjectId, required: true },
        },
        { _id: false }
      ),
      default: null,
    },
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

// Keeps phoneNormalized in step with phone on every create and save —
// manual add, edit, import, website intake. Runs on validate rather than
// save so `Lead.create` and `insertMany` are covered too.
LeadSchema.pre("validate", function () {
  if (this.isModified("phone") || this.phoneNormalized == null) {
    this.phoneNormalized = normalisePhone(this.phone);
  }
});

export type LeadDoc = InferSchemaType<typeof LeadSchema>;

export const Lead: Model<LeadDoc> = models.Lead ?? model<LeadDoc>("Lead", LeadSchema);
