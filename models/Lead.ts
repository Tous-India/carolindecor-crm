import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import {
  CITIES,
  CLIENT_TYPES,
  INTERESTED_IN_OPTIONS,
  LOST_REASONS,
  SECTORS,
  SOURCES,
  SPAM_REASONS,
  STAGES,
} from "@/lib/constants";
import { ActivitySchema } from "@/models/shared";
import { normalisePhone } from "@/lib/phone";

const LeadSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    // Only a lead from the old tracking sheet may lack a mobile: it is then
    // left unset, never blank. sheetKey can't be sent by any form or request.
    phone: {
      type: String,
      required: function (this: { sheetKey?: string | null }) {
        return !this.sheetKey;
      },
      trim: true,
    },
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
    // Where the site is, and who sent them. All optional and all added after
    // launch, so older records simply have none of them. The "Other" text is
    // kept only while the matching list says Other — see lib/recordFields.
    address: { type: String, trim: true },
    sector: { type: String, enum: SECTORS },
    sectorOther: { type: String, trim: true },
    city: { type: String, enum: CITIES },
    cityOther: { type: String, trim: true },
    architect: { type: String, trim: true },
    referredBy: { type: String, trim: true },
    // Rupees. null means "not stated", which is never the same as 0.
    quotationValue: { type: Number, default: null },
    finalDealValue: { type: Number, default: null },
    // Optional only because the old tracking sheet has leads without one. The
    // forms and the importer still ask for it: see parseLeadSource.
    source: { type: String, enum: SOURCES },
    stage: { type: String, enum: STAGES, default: "New" },
    // Set when the stage becomes "Lost", cleared when it moves out.
    lostAt: { type: Date, default: null, index: true },
    // Set when the stage becomes "Won" (or the lead is converted), cleared
    // when it moves out. Won and deal value by month count from this, not
    // from when the enquiry arrived. See lib/leadStage.
    wonAt: { type: Date, default: null, index: true },
    // Why it was lost. Required by lib/leadStage on entering Lost, NOT by the
    // schema: leads lost before this existed have no reason and must still
    // save. Kept if the lead is reopened, so only read it while Lost.
    lostReason: { type: String, enum: LOST_REASONS },
    lostNote: { type: String, trim: true },
    // The day the client got in touch, when that isn't the day the record was
    // typed in. No default: Mongoose applies defaults to OLD documents as it
    // loads them, which would stamp today on every one. Read it through
    // enquiryDateOf() in lib/recordFields, which falls back to createdAt.
    enquiryDate: { type: Date, default: null, index: true },
    // Set by a Connected call, or by hand.
    lastContactedAt: { type: Date, default: null },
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
    // Set only for leads that came from the old tracking sheet. No defaults,
    // so every other lead simply has none of them.
    //
    // sheetKey is mobile + enquiry date, or name + enquiry date when there is
    // no mobile (see lib/trackerImport), and its
    // unique index is what stops a second import creating the lead again.
    // The sheet's own S.No can't do that: it is a formula, and renumbers when
    // the sheet is sorted.
    sheetKey: { type: String },
    sheetSerial: { type: Number },
    // The salesperson as the sheet names them, kept whether or not they
    // have a login here.
    sheetSalesperson: { type: String, trim: true },
    nextFollowUpDate: { type: Date, index: true },
    tags: { type: [String], default: [] },
    // "WhatsApp message sent", set and removed by hand only. See lib/messageSent.
    messageSentAt: { type: Date, default: null },
    messageSentBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    messageSentByName: { type: String, default: null },
    activityLog: { type: [ActivitySchema], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

LeadSchema.index({ stage: 1 });
LeadSchema.index({ source: 1 });
LeadSchema.index({ city: 1 });
// Partial, not plain unique: leads without a key must not collide on "missing".
LeadSchema.index({ sheetKey: 1 }, { unique: true, partialFilterExpression: { sheetKey: { $type: "string" } } });

// Keeps phoneNormalized in step with phone on every create and save —
// manual add, edit, import, website intake. Runs on validate rather than
// save so `Lead.create` and `insertMany` are covered too.
LeadSchema.pre("validate", function () {
  // No mobile: leave both unset, so nothing ever matches on a blank.
  if (!this.phone) {
    this.phone = undefined;
    this.phoneNormalized = undefined;
  } else if (this.isModified("phone") || this.phoneNormalized == null) {
    this.phoneNormalized = normalisePhone(this.phone);
  }
});

export type LeadDoc = InferSchemaType<typeof LeadSchema>;

export const Lead: Model<LeadDoc> = models.Lead ?? model<LeadDoc>("Lead", LeadSchema);
