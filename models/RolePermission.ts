import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { ROLES } from "@/lib/constants";
import { PERMISSION_KEYS } from "@/lib/permissions";

/**
 * One document per role, holding that role's granted permission keys.
 *
 * Permissions are stored per role rather than per user so the matrix has
 * exactly three columns to edit, and so a member's access changes the moment
 * their role does — no per-user backfill.
 */
const RolePermissionSchema = new Schema(
  {
    role: { type: String, enum: ROLES, required: true, unique: true },
    permissions: { type: [String], enum: PERMISSION_KEYS, default: [] },
    /** Who last edited this row, for an audit trail on the matrix. */
    updatedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

export type RolePermissionDoc = InferSchemaType<typeof RolePermissionSchema>;

export const RolePermission: Model<RolePermissionDoc> =
  models.RolePermission ?? model<RolePermissionDoc>("RolePermission", RolePermissionSchema);
