import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";

/**
 * What Admin has changed under Settings → Lists and Settings → Business.
 *
 * One document per list ("list:city") and one for the business settings
 * ("business"). Something never changed has no document and uses the starting
 * values in the code, so an empty collection is a normal state.
 *
 * "lock:admins" is not a setting: see withAdminLock in lib/teamGuards.
 */
const SettingSchema = new Schema(
  {
    key: { type: String, required: true, unique: true },
    // Checked by lib/lists and lib/businessSettings on the way in and out.
    value: { type: Schema.Types.Mixed, required: true },
    // Goes up with every change, so two people can't overwrite each other.
    version: { type: Number, required: true },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

export type SettingDoc = InferSchemaType<typeof SettingSchema>;

export const Setting: Model<SettingDoc> = models.Setting ?? model<SettingDoc>("Setting", SettingSchema);
