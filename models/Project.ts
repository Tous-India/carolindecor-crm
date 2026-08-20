import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import { PROJECT_TYPES, PROJECT_MATERIALS, PROJECT_STATUSES } from "@/lib/constants";

const ProjectSchema = new Schema(
  {
    customer: { type: Schema.Types.ObjectId, ref: "Customer", required: true, index: true },
    type: { type: String, enum: PROJECT_TYPES, required: true },
    // Nullable — the steel grade is usually not settled until quotation, so a
    // project can legitimately exist without one for a while.
    material: { type: String, enum: PROJECT_MATERIALS, default: null },
    amount: { type: Number, required: true },
    // Where the work has got to. Indexed because the Projects list filters on
    // it and the default view sorts around it.
    //
    // Defaults to "Design" rather than "Completed": a project record is
    // created when the order is won, which is the start of the work, not the
    // end. Rows that predate this field also read as Design, which is the
    // honest answer — nobody has said otherwise about them.
    status: { type: String, enum: PROJECT_STATUSES, default: "Design", index: true },
    // Stamped when status becomes "Completed", cleared when it moves back
    // out. Same shape as Lead.lostAt and ServiceRequest.completedDate, so
    // "when did this finish" is answerable without reading an audit trail.
    completedDate: { type: Date, default: null },
    projectDate: { type: Date, required: true, index: true },
    notes: { type: String, trim: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: true }
);

export type ProjectDoc = InferSchemaType<typeof ProjectSchema>;

export const Project: Model<ProjectDoc> =
  models.Project ?? model<ProjectDoc>("Project", ProjectSchema);
