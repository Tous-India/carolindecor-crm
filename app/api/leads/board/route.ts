import { NextResponse } from "next/server";
import type { QueryFilter } from "mongoose";
import { connectDB } from "@/lib/db";
import { Lead, type LeadDoc } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import { customerScopeFilter, getSessionUser, leadScopeFilter } from "@/lib/session";
import { NOT_SPAM } from "@/lib/spamFilter";

/**
 * Cards for the board: every stage, Won and Lost included, because dropping
 * a card there is half the point. A converted lead is a win whatever its
 * stage says (lib/leadMetrics), so it sits under Won, marked as a customer.
 * Scope is the caller's own; the link to the customer is only for someone
 * who may see that customer.
 */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  await connectDB();
  const [leadScope, customerScope] = await Promise.all([leadScopeFilter(user), customerScopeFilter(user)]);
  const converted = { convertedFromLead: { $ne: null } };
  const [customers, reachable, found] = await Promise.all([
    Customer.find(converted, "convertedFromLead createdAt finalDealValue").lean(),
    Customer.find({ ...customerScope, ...converted }, "_id").lean(),
    Lead.find(
      { ...leadScope, ...NOT_SPAM } as QueryFilter<LeadDoc>,
      "name phone stage city cityOther sector sectorOther owner quotationValue finalDealValue nextFollowUpDate wonAt isHot createdAt updatedAt"
    )
      .sort({ isHot: -1, updatedAt: -1 })
      .populate("owner", "name email")
      .lean(),
  ]);

  const customerOf = new Map(customers.map((c) => [String(c.convertedFromLead), c]));
  const canOpen = new Set(reachable.map((c) => String(c._id)));
  const leads = found.map((lead) => {
    const customer = customerOf.get(String(lead._id));
    if (!customer) return lead;
    return {
      ...lead,
      stage: "Won",
      // The same fallbacks as Reports.
      wonAt: lead.wonAt ?? customer.createdAt,
      finalDealValue: lead.finalDealValue ?? customer.finalDealValue,
      isCustomer: true,
      convertedCustomerId: canOpen.has(String(customer._id)) ? String(customer._id) : null,
    };
  });
  return NextResponse.json({ leads });
}
