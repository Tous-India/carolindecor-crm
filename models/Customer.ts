import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { CITIES, CLIENT_TYPES, INTERESTED_IN_OPTIONS, SECTORS } from "@/lib/constants";
import { ActivitySchema } from "@/models/shared";
import { normalisePhone } from "@/lib/phone";

const CustomerSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    // Same as Lead.phoneNormalized: set by the hook below, indexed, not
    // unique.
    phoneNormalized: { type: String, index: true },
    email: { type: String, trim: true, lowercase: true },
    clientType: { type: String, enum: CLIENT_TYPES },
    // Same enum as Lead.interestedIn, and carried over on conversion so what
    // a customer said they wanted survives the lead becoming a customer.
    //
    // Informational only. These are NOT ServiceRequests and nothing derives
    // one from the other: a stated interest and a raised request are
    // different things, and conversion deliberately does not create requests.
    interestedIn: { type: [String], enum: INTERESTED_IN_OPTIONS, default: [] },
    // Where the site is, and who sent them. Carried over on conversion.
    // All optional and all added after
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
    // Nullable — a customer can be created directly, without a prior lead.
    convertedFromLead: { type: Schema.Types.ObjectId, ref: "Lead", default: null },
    // Nullable for the same reason as Lead.owner — removing a team member
    // unassigns their records instead of being blocked by them.
    owner: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: false,
      default: null,
      index: true,
    },
    // "WhatsApp message sent", set and removed by hand only. See lib/messageSent.
    messageSentAt: { type: Date, default: null },
    messageSentBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    messageSentByName: { type: String, default: null },
    activityLog: { type: [ActivitySchema], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

CustomerSchema.index({ createdAt: -1 });

// See the matching hook on Lead.
CustomerSchema.pre("validate", function () {
  if (this.isModified("phone") || this.phoneNormalized == null) {
    this.phoneNormalized = normalisePhone(this.phone);
  }
});

export type CustomerDoc = InferSchemaType<typeof CustomerSchema>;

export const Customer: Model<CustomerDoc> =
  models.Customer ?? model<CustomerDoc>("Customer", CustomerSchema);
