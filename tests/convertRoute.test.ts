import { beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";
import type { NextRequest } from "next/server";

/**
 * Conversion notifies every admin, so its success path is checked here with
 * the database and notifications replaced, not against a shared database.
 */
const userId = new Types.ObjectId().toString();
let lead: InstanceType<typeof Lead> | null = null;

vi.mock("@/lib/db", () => ({ connectDB: async () => {} }));
vi.mock("@/lib/notifications", () => ({ adminIds: async () => [], createNotifications: async () => {} }));
vi.mock("@/lib/settings.server", async () => ({ getLists: async () => (await import("@/lib/lists")).DEFAULT_LISTS }));
vi.mock("@/lib/permissions.server", () => ({ requirePermission: async () => null, hasPermission: async () => true }));
vi.mock("@/lib/session", () => ({
  getSessionUser: async () => ({ id: userId, role: "admin" }),
  leadScopeFilter: async () => ({}),
  requireRecordOwnership: async () => null,
}));

const { Lead } = await import("@/models/Lead");
const { Customer } = await import("@/models/Customer");
const { POST } = await import("@/app/api/leads/[id]/convert/route");

const create = vi.spyOn(Customer, "create");
const convert = (body?: object) =>
  POST({ json: async () => body ?? JSON.parse("") } as unknown as NextRequest, {
    params: Promise.resolve({ id: String(lead!._id) }),
  });

beforeEach(() => {
  create.mockReset();
  create.mockImplementation((async (doc: object) => {
    const c = new Customer(doc);
    await c.validate();
    return c;
  }) as never);
  lead = new Lead({
    name: "A", phone: "9876543210", source: "Website", stage: "Negotiation", createdBy: userId,
    address: "House 21", sector: "Others", sectorOther: "Kakroi Road", city: "Sonipat",
    architect: "Asha", referredBy: "Ravi", quotationValue: 400000,
  });
  vi.spyOn(lead, "save").mockResolvedValue(lead as never);
  vi.spyOn(Lead, "findOne").mockResolvedValue(lead as never);
  vi.spyOn(Customer, "exists").mockResolvedValue(null as never);
  vi.spyOn(Customer, "findOne").mockResolvedValue(null as never);
  vi.spyOn(Customer, "findById").mockResolvedValue(null as never);
});

describe("POST /api/leads/[id]/convert", () => {
  it("refuses without a deal value and creates no customer", async () => {
    for (const body of [undefined, {}, { finalDealValue: "" }, { finalDealValue: -5 }]) {
      const res = await convert(body);
      expect(res.status).toBe(400);
    }
    expect(create).not.toHaveBeenCalled();
    expect(lead!.stage).toBe("Negotiation");
    expect(lead!.save).not.toHaveBeenCalled();
  });

  it("refuses a lead without a mobile until one is added", async () => {
    lead!.phone = undefined as never;
    const res = await convert({ finalDealValue: 390000 });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("Add a mobile number");
    expect(create).not.toHaveBeenCalled();
    expect(lead!.stage).toBe("Negotiation");
    expect(lead!.save).not.toHaveBeenCalled();

    lead!.phone = "9876543210";
    expect((await convert({ finalDealValue: 390000 })).status).toBe(201);
  });

  it("wins the lead and carries every site and value field to the customer", async () => {
    const res = await convert({ finalDealValue: "3,90,000" });
    expect(res.status).toBe(201);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toMatchObject({
      address: "House 21", sector: "Others", sectorOther: "Kakroi Road", city: "Sonipat",
      architect: "Asha", referredBy: "Ravi", quotationValue: 400000, finalDealValue: 390000,
    });
    expect(lead!.stage).toBe("Won");
    expect(lead!.wonAt).toBeInstanceOf(Date);
    expect(lead!.finalDealValue).toBe(390000);
  });

  it("uses the value already on the lead", async () => {
    lead!.finalDealValue = 350000;
    expect((await convert()).status).toBe(201);
  });

  it("an already converted lead still answers 409 with its customer", async () => {
    const existing = { _id: new Types.ObjectId() };
    vi.spyOn(Customer, "exists").mockResolvedValue(existing as never);
    vi.spyOn(Customer, "findOne").mockResolvedValue(existing as never);
    const res = await convert({});
    expect(res.status).toBe(409);
    expect((await res.json()).customerId).toBe(String(existing._id));
    expect(create).not.toHaveBeenCalled();
  });

  it("carries a message-sent mark across, and never makes one", async () => {
    await convert({ finalDealValue: 5 });
    expect((create.mock.calls[0] as unknown as [Record<string, unknown>])[0].messageSentAt).toBeNull();

    create.mockClear();
    const when = new Date("2026-12-01T10:00:00Z");
    lead!.set({ messageSentAt: when, messageSentBy: userId, messageSentByName: "Asha" });
    await convert({ finalDealValue: 5 });
    const made = (create.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(made.messageSentAt).toEqual(when);
    expect(made.messageSentByName).toBe("Asha");
  });
});
