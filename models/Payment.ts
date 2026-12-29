import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { PAYMENT_MODES, PAYMENT_STAGES } from "@/lib/constants";

/**
 * One payment received against one project.
 *
 * Never edited and never deleted: a mistake is cancelled with a reason and
 * entered again, so the history always explains the balance.
 *
 * The project id is the only link. The customer and owner are not copied
 * here, because reassigning a customer has to move who can see its payments.
 */
const PaymentSchema = new Schema(
  {
    project: { type: Schema.Types.ObjectId, ref: "Project", required: true, index: true },
    stage: { type: String, enum: PAYMENT_STAGES, required: true },
    amount: { type: Number, required: true, min: 0.01 },
    receivedOn: { type: Date, required: true },
    mode: { type: String, enum: PAYMENT_MODES, required: true },
    reference: { type: String, trim: true, default: "" },
    note: { type: String, trim: true, default: "" },
    enteredBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    // Names are kept beside the ids so the history still reads after someone
    // leaves the team.
    enteredByName: { type: String, required: true },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    cancelledByName: { type: String, default: "" },
    cancelReason: { type: String, trim: true, default: "" },
    // Made by the form when it opens and sent with every retry: the unique
    // index is what stops a double click becoming two payments.
    idempotencyKey: { type: String, required: true, unique: true },
  },
  { timestamps: true }
);

export type PaymentDoc = InferSchemaType<typeof PaymentSchema>;

export const Payment: Model<PaymentDoc> =
  models.Payment ?? model<PaymentDoc>("Payment", PaymentSchema);
