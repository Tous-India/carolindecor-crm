import "server-only";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";
import { hasPermission } from "@/lib/permissions.server";
import { NOT_SPAM } from "@/lib/spamFilter";
import { normalisePhone } from "@/lib/phone";
import {
  canViewRecord,
  repeatedRowsInFile,
  shapeDuplicate,
  type DuplicateCandidate,
  type DuplicateMatch,
} from "@/lib/duplicates";
import type { SessionUser } from "@/lib/session";

/** Per collection. A warning needs one link, not a list of fifty. */
const MATCH_LIMIT = 5;

export type DuplicateExclusions = {
  /** The record being edited, and the lead a customer came from. */
  leadIds?: unknown[];
  /** The record being edited, and the customer a lead became. */
  customerIds?: unknown[];
};

/**
 * Matches on the normalised number, plus — for records the backfill hasn't
 * reached — a stored phone that is already exactly those ten digits.
 */
function phoneMatch(normalised: string) {
  return {
    $or: [
      { phoneNormalized: normalised },
      { phoneNormalized: { $exists: false }, phone: normalised },
    ],
  };
}

/**
 * Raw matches in both collections. Spam leads are left out: a number that
 * only ever appeared on a spam enquiry is not a customer you already have.
 *
 * Returns nothing for an empty number — never query on "", or every record
 * with a junk phone would match every other.
 */
export async function findDuplicateRecords(phone: unknown, exclude: DuplicateExclusions = {}) {
  const normalised = normalisePhone(phone);
  if (!normalised) return { leads: [], customers: [] };

  const [leads, customers] = await Promise.all([
    Lead.find(
      {
        ...phoneMatch(normalised),
        ...NOT_SPAM,
        ...(exclude.leadIds?.length ? { _id: { $nin: exclude.leadIds } } : {}),
      },
      "name owner stage"
    )
      .sort({ createdAt: -1 })
      .limit(MATCH_LIMIT)
      .lean(),
    Customer.find(
      {
        ...phoneMatch(normalised),
        ...(exclude.customerIds?.length ? { _id: { $nin: exclude.customerIds } } : {}),
      },
      "name owner"
    )
      .sort({ createdAt: -1 })
      .limit(MATCH_LIMIT)
      .lean(),
  ]);

  return {
    leads: leads as unknown as DuplicateCandidate[],
    customers: customers as unknown as DuplicateCandidate[],
  };
}

/** Matches as this user may see them — see shapeDuplicate. */
export async function findDuplicatesForUser(
  user: SessionUser,
  phone: unknown,
  exclude: DuplicateExclusions = {}
): Promise<DuplicateMatch[]> {
  const { leads, customers } = await findDuplicateRecords(phone, exclude);
  if (leads.length === 0 && customers.length === 0) return [];

  const [leadsViewAll, customersViewAll] = await Promise.all([
    hasPermission(user, "leads.view_all"),
    hasPermission(user, "customers.view_all"),
  ]);

  return [
    ...customers.map((c) =>
      shapeDuplicate("customer", c, canViewRecord(c.owner, { id: user.id, viewAll: customersViewAll }))
    ),
    ...leads.map((l) =>
      shapeDuplicate("lead", l, canViewRecord(l.owner, { id: user.id, viewAll: leadsViewAll }))
    ),
  ];
}

/**
 * The duplicateOf pointer the website intake stored on a lead, resolved for
 * this viewer. Same visibility rule as a live check.
 */
export async function resolveDuplicateOf(
  user: SessionUser,
  duplicateOf: { kind?: string | null; id?: unknown } | null | undefined
): Promise<DuplicateMatch | null> {
  if (!duplicateOf?.id || (duplicateOf.kind !== "lead" && duplicateOf.kind !== "customer")) {
    return null;
  }
  const kind = duplicateOf.kind;
  const record =
    kind === "lead"
      ? await Lead.findById(duplicateOf.id, "name owner stage").lean()
      : await Customer.findById(duplicateOf.id, "name owner").lean();
  if (!record) return null;

  const viewAll = await hasPermission(user, kind === "lead" ? "leads.view_all" : "customers.view_all");
  return shapeDuplicate(
    kind,
    record as unknown as DuplicateCandidate,
    canViewRecord((record as { owner?: unknown }).owner, { id: user.id, viewAll })
  );
}

/**
 * For import previews: every existing match for a batch of numbers, keyed by
 * the normalised number and shaped for this user. Two queries for the whole
 * file rather than two per row.
 */
export async function duplicateMatchesByPhone(
  user: SessionUser,
  phones: unknown[]
): Promise<Map<string, DuplicateMatch[]>> {
  const normalised = [...new Set(phones.map(normalisePhone).filter(Boolean))];
  const byPhone = new Map<string, DuplicateMatch[]>();
  if (normalised.length === 0) return byPhone;

  const query = {
    $or: [
      { phoneNormalized: { $in: normalised } },
      { phoneNormalized: { $exists: false }, phone: { $in: normalised } },
    ],
  };
  const [leads, customers, leadsViewAll, customersViewAll] = await Promise.all([
    Lead.find({ ...query, ...NOT_SPAM }, "name owner stage phone phoneNormalized").lean(),
    Customer.find(query, "name owner phone phoneNormalized").lean(),
    hasPermission(user, "leads.view_all"),
    hasPermission(user, "customers.view_all"),
  ]);

  const add = (key: string, match: DuplicateMatch) => {
    const list = byPhone.get(key) ?? [];
    if (list.length < MATCH_LIMIT) list.push(match);
    byPhone.set(key, list);
  };
  for (const c of customers) {
    const key = normalisePhone(c.phoneNormalized || c.phone);
    add(key, shapeDuplicate("customer", c as unknown as DuplicateCandidate,
      canViewRecord(c.owner, { id: user.id, viewAll: customersViewAll })));
  }
  for (const l of leads) {
    const key = normalisePhone(l.phoneNormalized || l.phone);
    add(key, shapeDuplicate("lead", l as unknown as DuplicateCandidate,
      canViewRecord(l.owner, { id: user.id, viewAll: leadsViewAll })));
  }
  return byPhone;
}

export type ImportDuplicateDetail = { inFile: boolean; matches: DuplicateMatch[] };

/**
 * The duplicate section of an import preview: rows whose number already
 * exists in the CRM, rows repeating an earlier row of the same file, and for
 * each the matches this user is allowed to see. Duplicates are imported
 * unless deselected — this only makes that a decision rather than a surprise.
 */
export async function importDuplicateReport(
  user: SessionUser,
  rows: { row: number; phone: string }[]
): Promise<{ duplicateRows: number[]; duplicateDetails: Record<number, ImportDuplicateDetail> }> {
  const [existing, repeated] = await Promise.all([
    duplicateMatchesByPhone(user, rows.map((r) => r.phone)),
    Promise.resolve(new Set(repeatedRowsInFile(rows))),
  ]);

  const details: Record<number, ImportDuplicateDetail> = {};
  for (const r of rows) {
    const matches = existing.get(normalisePhone(r.phone)) ?? [];
    const inFile = repeated.has(r.row);
    if (matches.length || inFile) details[r.row] = { inFile, matches };
  }

  return {
    duplicateRows: Object.keys(details).map(Number).sort((a, b) => a - b),
    duplicateDetails: details,
  };
}
