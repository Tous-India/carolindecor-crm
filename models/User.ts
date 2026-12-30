import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { ROLES } from "@/lib/constants";
import { EMAIL_PREFERENCE_KEYS } from "@/lib/emailPreferences";

// Every preference defaults to true so that, once delivery is wired up,
// users are opted in to the notifications about their own work. Nothing
// sends today — see lib/emailPreferences.ts.
const emailPreferencesDefaults = Object.fromEntries(
  EMAIL_PREFERENCE_KEYS.map((k) => [k, { type: Boolean, default: true }])
);

const UserSchema = new Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    // The role is a TEMPLATE label now, not enforcement: it decides which
    // defaults an invite starts from and what "reset to defaults" restores.
    // Access is decided entirely by `permissions` below.
    role: { type: String, enum: ROLES, required: true },
    // This user's own permission keys. Seeded from the role template on
    // invite, editable per person thereafter.
    permissions: { type: [String], default: [] },
    mustChangePassword: { type: Boolean, default: true },
    // "deactivated" blocks sign-in and hides the user from assignment
    // targets, without deleting them — they keep owning their records.
    status: {
      type: String,
      enum: ["active", "pending", "deactivated"],
      default: "active",
    },
    // Goes up when the sign-in email changes, which ends every session opened
    // before. Missing counts as 0, on the user and in the session alike.
    sessionVersion: { type: Number },
    resetToken: { type: String },
    resetTokenExpiry: { type: Date },

    // --- Two-factor authentication (TOTP) ---
    // Secret is held from the moment setup starts, but 2FA isn't active
    // until a valid code confirms it and twoFactorEnabled flips true.
    twoFactorSecret: { type: String, default: null },
    twoFactorEnabled: { type: Boolean, default: false },
    // bcrypt hashes of single-use recovery codes; consumed on use.
    twoFactorBackupCodes: { type: [String], default: [] },

    emailPreferences: emailPreferencesDefaults,
  },
  { timestamps: true }
);

export type UserDoc = InferSchemaType<typeof UserSchema>;

export const User: Model<UserDoc> = models.User ?? model<UserDoc>("User", UserSchema);
