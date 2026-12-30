import "server-only";
import { Customer } from "@/models/Customer";
import { adminIds, createNotifications } from "@/lib/notifications";
import type { HydratedDocument } from "mongoose";
import type { LeadDoc } from "@/models/Lead";

export type ConvertResult = {
  /** The linked customer's id, whether newly created or pre-existing. */
  customerId: string;
  /** False when the lead was already converted (no second customer created). */
  created: boolean;
};

/**
 * Creates the Customer record for a lead and records the linkage on both
 * sides. Idempotent: if the lead already has a linked Customer this is a
 * no-op that returns the existing id, so it's safe to call on every
 * explicit convert route. It used to also run from a stage change to
 * "Converted"; that trigger is gone — the stage is a label now.
 *
 * Callers are responsible for auth/ownership scoping when loading the lead,
 * and for saving it afterwards (this mutates lead.activityLog/stage in
 * memory but does not call lead.save(), so a caller mid-PATCH can batch its
 * own field updates into a single write).
 */
export async function convertLeadToCustomer(
  lead: HydratedDocument<LeadDoc>,
  userId: string
): Promise<ConvertResult> {
  const existing = await Customer.findOne({ convertedFromLead: lead._id }, "_id");
  if (existing) {
    return { customerId: String(existing._id), created: false };
  }

  // The convert route refuses this first, with a message for the user.
  if (!lead.phone) throw new Error("A lead without a mobile can't become a customer.");

  const customer = await Customer.create({
    name: lead.name,
    phone: lead.phone,
    email: lead.email,
    clientType: lead.clientType,
    // Carried across as-is. Informational only — deliberately NOT turned into
    // Projects or ServiceRequests: a lead saying they are interested in an
    // island kitchen is a note from the sales conversation, not an order
    // placed and not work raised against anything installed.
    interestedIn: lead.interestedIn ?? [],
    // Where the site is, who sent them and what was agreed. The deal value is
    // a record of the sale, not an order: it never creates a Project and is
    // not part of the customer's total project value.
    address: lead.address,
    sector: lead.sector,
    sectorOther: lead.sectorOther,
    city: lead.city,
    cityOther: lead.cityOther,
    architect: lead.architect,
    referredBy: lead.referredBy,
    quotationValue: lead.quotationValue,
    finalDealValue: lead.finalDealValue,
    // Set by hand on the lead, about the same person, so it stays true. An
    // unmarked lead gives an unmarked customer.
    messageSentAt: lead.messageSentAt,
    messageSentBy: lead.messageSentBy,
    messageSentByName: lead.messageSentByName,
    convertedFromLead: lead._id,
    // Ownership follows the lead, so a Sales Executive converting their own
    // lead ends up owning the resulting customer.
    owner: lead.owner,
    activityLog: [
      {
        type: "note",
        text: `Converted from lead: ${lead.name}`,
        date: new Date(),
        by: userId,
      },
    ],
    createdBy: userId,
  });

  lead.activityLog.push({
    type: "note",
    text: "Converted to Customer",
    date: new Date(),
    by: userId,
  });

  // Notifying here rather than at each call site means every path into a
  // conversion (inline stage dropdown, Edit modal, explicit convert route)
  // is covered by one hook. It only runs on a real conversion — the
  // idempotent early return above never reaches this point, so re-saving a
  // Converted lead can't re-notify. createNotification skips the actor, so
  // an admin who converts a lead themselves isn't told about it.
  await createNotifications(await adminIds(), {
    type: "lead_converted",
    title: "Lead converted to customer",
    body: `${lead.name} was converted to a customer.`,
    link: `/customers?customer=${customer._id}`,
    createdBy: userId,
  });

  return { customerId: String(customer._id), created: true };
}
