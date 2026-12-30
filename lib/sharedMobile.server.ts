import "server-only";
import type { QueryFilter } from "mongoose";
import { Lead, type LeadDoc } from "@/models/Lead";
import { NOT_SPAM } from "@/lib/spamFilter";
import { sharingMobile } from "@/lib/sharedMobile";

/**
 * Leads sharing a mobile, among the leads this user may see. Won and
 * converted leads count, since a repeat enquiry from a customer is still a
 * repeat; spam doesn't. The dashboard box and the list it opens both come
 * from here, so the number always matches the rows.
 *
 * Someone limited to their own leads is told only about pairs they own both
 * halves of: anything else would reveal another person's lead.
 */
export async function leadIdsSharingMobile(scope: QueryFilter<LeadDoc>) {
  const leads = await Lead.find(
    { ...scope, ...NOT_SPAM } as QueryFilter<LeadDoc>,
    "phone phoneNormalized"
  ).lean();
  return sharingMobile(leads).map((l) => l._id);
}
