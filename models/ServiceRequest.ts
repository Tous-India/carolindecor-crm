import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { SERVICE_REQUEST_TYPES, SERVICE_REQUEST_STATUSES } from "@/lib/constants";

const ServiceRequestSchema = new Schema(
  {
    customer: { type: Schema.Types.ObjectId, ref: "Customer", required: true, index: true },
    type: { type: String, enum: SERVICE_REQUEST_TYPES, required: true },
    status: { type: String, enum: SERVICE_REQUEST_STATUSES, default: "Open" },
    requestDate: { type: Date, default: Date.now },
    completedDate: { type: Date, default: null },
    notes: { type: String, trim: true },
    assignedTo: { type: Schema.Types.ObjectId, ref: "User" },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

export type ServiceRequestDoc = InferSchemaType<typeof ServiceRequestSchema>;

export const ServiceRequest: Model<ServiceRequestDoc> =
  models.ServiceRequest ?? model<ServiceRequestDoc>("ServiceRequest", ServiceRequestSchema);
