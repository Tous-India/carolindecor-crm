import { Schema, model, models, type InferSchemaType, type Model } from "mongoose";
import {
  PAYMENT_STAGES,
  PROJECT_STATUSES,
  SPEC_PARTS,
} from "@/lib/constants";

const ProjectSchema = new Schema(
  {
    customer: { type: Schema.Types.ObjectId, ref: "Customer", required: true, index: true },
    // No enum on type, material and specs.option: Admin edits those lists
    // (lib/lists), and parseProjectFields checks against them.
    type: { type: String, required: true },
    // Nullable — the steel grade is usually not settled until quotation, so a
    // project can legitimately exist without one for a while.
    material: { type: String, default: null },
    /** The contract value. */
    amount: { type: Number, required: true },
    /** What was sold, in words: "L-shaped kitchen with loft". */
    scope: { type: String, trim: true, default: "" },
    /** Board per part. A part nobody has chosen is absent, never defaulted. */
    specs: {
      type: [
        {
          _id: false,
          part: { type: String, enum: SPEC_PARTS, required: true },
          option: { type: String, required: true },
          other: { type: String, trim: true },
        },
      ],
      default: undefined,
    },
    /** This project's own payment split and due dates. Absent means the standard one. */
    stagePlan: {
      type: [
        {
          _id: false,
          stage: { type: String, enum: PAYMENT_STAGES, required: true },
          percent: { type: Number, required: true, min: 0, max: 100 },
          dueDate: { type: Date, default: null },
        },
      ],
      default: undefined,
    },
    // Bumped inside every payment and contract change. Two of them running at
    // once collide on it, so neither can act on a balance the other just moved.
    moneyVersion: { type: Number, default: 0, select: false },
    // Where the work has got to. Indexed because the Projects list filters on
    // it and the default view sorts around it.
    //
    // Defaults to "Design" rather than "Completed": a project record is
    // created when the order is won, which is the start of the work, not the
    // end. Rows that predate this field also read as Design, which is the
    // honest answer — nobody has said otherwise about them.
    status: { type: String, enum: PROJECT_STATUSES, default: "Design", index: true },
    // The handover date, and labelled so on screen. Stamped with today when
    // status becomes "Completed" unless a date was given, cleared when it
    // moves back out. Same shape as Lead.lostAt and ServiceRequest.completedDate, so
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
