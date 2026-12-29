import "server-only";
import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import { Project } from "@/models/Project";
import { Payment } from "@/models/Payment";
import { Customer } from "@/models/Customer";
import { customerScopeFilter, type SessionUser } from "@/lib/session";

/**
 * Projects inherit both scope and ownership from their Customer, so the
 * parent customer is returned alongside — mutations need its owner to apply
 * the customers.edit_any check.
 */
export async function findScopedProject(id: string, user: SessionUser) {
  if (!mongoose.isValidObjectId(id)) return null;
  const project = await Project.findById(id);
  if (!project) return null;

  const customer = await Customer.findOne({
    _id: project.customer,
    ...(await customerScopeFilter(user)),
  }).populate("owner", "name email");
  if (!customer) return null;

  // Unpopulated id: requireRecordOwnership compares ids, not names.
  const owner = customer.owner as unknown as { _id?: unknown } | null;
  return { project, customer, ownerId: owner?._id ?? owner };
}

export const projectLabel = (p: { type: string }, customer: { name?: string | null }) =>
  `${p.type} for ${customer.name ?? "customer"}`;

/**
 * Runs a money change on one project so that no other can overlap it.
 *
 * The first thing inside is a write to the project itself. Two payments
 * entered at the same moment would otherwise both read the old balance and
 * both fit under it; this makes the second wait, then re-read.
 *
 * Returns null when the project was deleted meanwhile.
 */
export async function withLockedProject<T>(
  id: unknown,
  body: (project: InstanceType<typeof Project>, session: ClientSession) => Promise<T>
): Promise<T | null> {
  // Builds the unique index before the first payment relies on it. A
  // collection can't be given its indexes inside a transaction.
  await Payment.init();
  return mongoose.connection.transaction(async (session) => {
    const project = await Project.findOneAndUpdate(
      { _id: id },
      { $inc: { moneyVersion: 1 } },
      { session, returnDocument: "after", timestamps: false }
    );
    return project ? body(project, session) : null;
  }) as Promise<T | null>;
}
