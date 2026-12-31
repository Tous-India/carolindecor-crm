import "server-only";
import type { QueryFilter } from "mongoose";
import { Customer } from "@/models/Customer";
import { Lead, type LeadDoc } from "@/models/Lead";
import { Payment } from "@/models/Payment";
import { Project } from "@/models/Project";
import { User } from "@/models/User";
import { leadScopeFilter, ownedCustomerFilter, type SessionUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions.server";
import { computeForecast, computeReport, type Conversion, type Receipt, type ReportLead } from "@/lib/reports";
import { cityLabel } from "@/lib/recordFields";
import { getSettings } from "@/lib/settings.server";
import { fakeLeadOption, findOption } from "@/lib/lists";
import { NOT_SPAM } from "@/lib/spamFilter";
import { UNASSIGNED_LABEL } from "@/lib/constants";

/** Where money came from when the customer was added directly, with no lead behind them. */
const DIRECT = "Added as customer";

/** Payments in the user's reach, each labelled with whose it was and where they came from. */
async function loadReceipts(user: SessionUser): Promise<Receipt[]> {
  const projects = await Project.find(await ownedCustomerFilter(user), "customer").lean();
  const [payments, customers] = await Promise.all([
    Payment.find(
      { project: { $in: projects.map((p) => p._id) }, cancelledAt: null },
      "project amount receivedOn"
    ).lean(),
    Customer.find(
      { _id: { $in: projects.map((p) => p.customer) } },
      "city cityOther owner convertedFromLead"
    ).lean(),
  ]);
  const leads = await Lead.find(
    { _id: { $in: customers.map((c) => c.convertedFromLead).filter(Boolean) } } as QueryFilter<LeadDoc>,
    "source"
  ).lean();
  const sourceOf = new Map(leads.map((l) => [String(l._id), l.source]));
  const customerOf = new Map(customers.map((c) => [String(c._id), c]));
  const projectOf = new Map(projects.map((p) => [String(p._id), String(p.customer)]));

  return payments.map((p) => {
    const customer = customerOf.get(projectOf.get(String(p.project)) ?? "");
    return {
      amount: p.amount,
      on: p.receivedOn,
      city: customer ? cityLabel(customer) : "",
      source: sourceOf.get(String(customer?.convertedFromLead)) ?? DIRECT,
      owner: customer?.owner ? String(customer.owner) : UNASSIGNED_LABEL,
    };
  });
}

/**
 * Everything the Reports page and its export show, within the user's own
 * reach. Money received is loaded only for someone who may view payments;
 * without that, reports.view alone would be a way around it.
 */
export async function loadReport(user: SessionUser, period: { from?: Date | null; to?: Date | null }) {
  const canSeePayments = await hasPermission(user, "payments.view");
  const [leads, customers, receipts, { lists, business }] = await Promise.all([
    Lead.find(
      { ...(await leadScopeFilter(user)), ...NOT_SPAM } as QueryFilter<LeadDoc>,
      "stage isSpam source city cityOther owner createdAt enquiryDate wonAt lostReason quotationValue finalDealValue"
    ).lean(),
    Customer.find({ convertedFromLead: { $ne: null } }, "convertedFromLead createdAt finalDealValue").lean(),
    canSeePayments ? loadReceipts(user) : Promise.resolve([]),
    getSettings(),
  ]);

  const conversions = new Map<string, Conversion>(
    customers.map((c) => [String(c.convertedFromLead), { at: c.createdAt, finalDealValue: c.finalDealValue }])
  );
  const ownerIds = [...new Set([...leads.map((l) => l.owner && String(l.owner)), ...receipts.map((r) => r.owner)])].filter(
    (id): id is string => !!id && id !== UNASSIGNED_LABEL
  );
  const owners = await User.find({ _id: { $in: ownerIds } }, "name").lean();

  const fake = fakeLeadOption(lists.lostReason);
  const rows = leads as unknown as ReportLead[];
  return {
    canSeePayments,
    fakeName: fake?.value,
    report: computeReport({
      leads: rows,
      conversions,
      receipts,
      ...period,
      ownerNames: new Map(owners.map((o) => [String(o._id), o.name])),
      isFake: (reason) => !!fake && findOption(lists, "lostReason", reason)?.id === fake.id,
    }),
    forecast: computeForecast(rows, new Set(conversions.keys()), business.forecastPercents),
  };
}
