import { describe, it, expect, vi, beforeEach } from "vitest";
import mongoose from "mongoose";

/**
 * The bulk routes never trust the id list: they AND it with these filters.
 * What matters is that write breadth follows edit_any, never view_all — a
 * role that can see everyone's records must still only bulk-change its own.
 * (The end-to-end version, through the real routes, is section 7 of
 * scripts/verify-phase1.ts.)
 */

let granted = new Set<string>();
const ownedCustomers = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
const customerFind = vi.fn();

vi.mock("next-auth", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/permissions.server", () => ({
  hasPermission: async (_u: unknown, key: string) => granted.has(key),
}));
vi.mock("@/models/Customer", () => ({
  Customer: {
    find: (filter: unknown) => {
      customerFind(filter);
      return { lean: async () => ownedCustomers.map((_id) => ({ _id })) };
    },
  },
}));

const session = await import("@/lib/session");
const user = { id: new mongoose.Types.ObjectId().toString(), role: "sales_executive" };
const own = { owner: new mongoose.Types.ObjectId(user.id) };

beforeEach(() => {
  granted = new Set();
  customerFind.mockClear();
});

describe("leads", () => {
  it("a sales executive writes only their own leads", async () => {
    expect(await session.writableLeadFilter(user)).toEqual(own);
  });

  it("view_all does not widen writing", async () => {
    granted = new Set(["leads.view_all"]);
    expect(await session.writableLeadFilter(user)).toEqual(own);
  });

  it("edit_any without view_all still can't reach unseen leads", async () => {
    granted = new Set(["leads.edit_any"]);
    expect(await session.writableLeadFilter(user)).toEqual(own);
  });

  it("view_all + edit_any reaches everything", async () => {
    granted = new Set(["leads.view_all", "leads.edit_any"]);
    expect(await session.writableLeadFilter(user)).toEqual({});
  });
});

describe("customers", () => {
  it("view_all does not widen writing", async () => {
    granted = new Set(["customers.view_all"]);
    expect(await session.writableCustomerFilter(user)).toEqual(own);
  });
});

describe("projects and service requests (owned through the customer)", () => {
  it("a sales executive reaches only projects of customers they own", async () => {
    const f = await session.writableOwnedCustomerFilter(user);
    expect(customerFind).toHaveBeenCalledWith(own);
    expect(f).toEqual({ customer: { $in: ownedCustomers } });
  });

  it("customers.view_all alone does NOT reach other people's projects (the bulk-delete bug)", async () => {
    granted = new Set(["customers.view_all", "projects.manage"]);
    expect(await session.ownedCustomerFilter(user)).toEqual({}); // reading: everything
    const f = await session.writableOwnedCustomerFilter(user); // writing: own only
    expect(customerFind).toHaveBeenLastCalledWith(own);
    expect(f).toEqual({ customer: { $in: ownedCustomers } });
  });

  it("view_all + edit_any reaches every project", async () => {
    granted = new Set(["customers.view_all", "customers.edit_any"]);
    expect(await session.writableOwnedCustomerFilter(user)).toEqual({});
    expect(customerFind).not.toHaveBeenCalled();
  });
});
