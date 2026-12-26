import "server-only";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import mongoose from "mongoose";
import type { QueryFilter } from "mongoose";
import type { LeadDoc } from "@/models/Lead";
import type { CustomerDoc } from "@/models/Customer";
import { Customer } from "@/models/Customer";
import { hasPermission } from "@/lib/permissions.server";
import type { PermissionKey } from "@/lib/permissions";

export type SessionUser = { id: string; role: string };

export async function getSessionUser() {
  const session = await getServerSession(authOptions);
  return session?.user ?? null;
}

/**
 * Session user ids are strings. find()/countDocuments() cast them to
 * ObjectId automatically via the schema, but aggregate() pipelines do NOT —
 * a raw string in $match silently matches nothing against an ObjectId
 * field. Casting here keeps both query styles correct.
 */
function ownerId(id: string) {
  return new mongoose.Types.ObjectId(id);
}

/**
 * READ breadth.
 *
 * These decide which records a role can see, and nothing else. A role
 * without the matching view_all permission stays confined to records it
 * owns, exactly as before — ownership scoping is unchanged by the permission
 * system, it is just keyed on a permission now rather than on
 * `role === "admin"`.
 */
export async function leadScopeFilter(
  user: SessionUser
): Promise<QueryFilter<LeadDoc>> {
  if (await hasPermission(user, "leads.view_all")) return {};
  return { owner: ownerId(user.id) };
}

export async function customerScopeFilter(
  user: SessionUser
): Promise<QueryFilter<CustomerDoc>> {
  if (await hasPermission(user, "customers.view_all")) return {};
  return { owner: ownerId(user.id) };
}

// Project and ServiceRequest records don't carry their own `owner` field —
// ownership is inherited from the Customer they belong to. Scope by the set
// of customer ids this user owns; customers.view_all lifts the restriction.
export async function ownedCustomerFilter(
  user: SessionUser
): Promise<Record<string, unknown>> {
  if (await hasPermission(user, "customers.view_all")) return {};
  const owned = await Customer.find({ owner: ownerId(user.id) }, "_id").lean();
  return { customer: { $in: owned.map((c) => c._id) } };
}

/**
 * The set of records a user may MODIFY, as a query filter.
 *
 * Bulk endpoints need this as a filter rather than a per-record check: the
 * id list arrives from the client and must never be trusted, so the query
 * itself has to exclude anything out of reach. Records the caller can't
 * touch simply don't match, and the handler reports them as skipped.
 *
 * Without edit_any this is "records I own", regardless of how much the
 * caller can see — view_all widens reading, not writing.
 */
export async function writableLeadFilter(
  user: SessionUser
): Promise<QueryFilter<LeadDoc>> {
  if (await hasPermission(user, "leads.edit_any")) return leadScopeFilter(user);
  return { owner: ownerId(user.id) };
}

export async function writableCustomerFilter(
  user: SessionUser
): Promise<QueryFilter<CustomerDoc>> {
  if (await hasPermission(user, "customers.edit_any")) return customerScopeFilter(user);
  return { owner: ownerId(user.id) };
}

/**
 * The Project / ServiceRequest records a user may MODIFY, as a filter on
 * their `customer` field. The bulk counterpart of findScoped… followed by
 * requireRecordOwnership(customer.owner, "customers.edit_any"), which is
 * what the single-record routes do: write access to a project is write
 * access to its customer.
 *
 * ownedCustomerFilter is NOT enough here — it is the read scope, so a role
 * holding customers.view_all without customers.edit_any would pass it for
 * every customer's projects.
 */
export async function writableOwnedCustomerFilter(
  user: SessionUser
): Promise<Record<string, unknown>> {
  const writable = await writableCustomerFilter(user);
  if (Object.keys(writable).length === 0) return {};
  const ids = await Customer.find(writable, "_id").lean();
  return { customer: { $in: ids.map((c) => c._id) } };
}

/**
 * WRITE breadth — read access does not imply write access.
 *
 * A role can hold leads.view_all (see everything) without leads.edit_any
 * (change everything), so every mutation re-checks ownership instead of
 * trusting that the read filter found the record. This is also what keeps a
 * Sales Executive's documents.delete confined to their own records: they own
 * the record or they get a 403, regardless of which document permissions
 * they hold.
 *
 * Returns a 403 response to return early, or null when the mutation is
 * allowed.
 */
export async function requireRecordOwnership(
  user: SessionUser,
  recordOwner: unknown,
  editAnyKey: PermissionKey
): Promise<NextResponse | null> {
  if (String(recordOwner) === user.id) return null;
  if (await hasPermission(user, editAnyKey)) return null;
  return NextResponse.json(
    { error: "You can only modify records you own" },
    { status: 403 }
  );
}
