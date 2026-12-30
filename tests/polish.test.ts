import { beforeEach, describe, expect, it, vi } from "vitest";
import { Types } from "mongoose";
import type { NextRequest } from "next/server";
import { indiaDayRange, rangeFor, rangeParams } from "@/lib/dateRange";
import { parseSelectedExport } from "@/lib/exportFile";
import { messageSentFilter } from "@/lib/messageSent";
import { todayInIndia } from "@/lib/payments";
import { sharingMobile } from "@/lib/sharedMobile";
import { notSpamText } from "@/lib/spamFilter";
import { describeBulkResult } from "@/components/useBulkSelection";
import { MODAL_BODY, MODAL_PANEL } from "@/lib/modalCard";

/*
 * Restoring a website enquiry from spam notifies every admin, so that path is
 * checked here with the database replaced, never against a shared one.
 */
const me = new Types.ObjectId().toString();
const notify = vi.fn();
let granted = new Set<string>();

vi.mock("@/lib/db", () => ({ connectDB: async () => {} }));
vi.mock("next-auth", () => ({
  getServerSession: async () => ({ user: { id: me, name: "Asha", role: "sales_executive" } }),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/notifications", () => ({
  adminIds: async () => ["admin"],
  createNotification: async () => {},
  createNotifications: async (...args: unknown[]) => notify(...args),
}));
vi.mock("@/lib/settings.server", async () => ({ getLists: async () => (await import("@/lib/lists")).DEFAULT_LISTS }));
vi.mock("@/lib/permissions.server", () => ({
  hasPermission: async (_u: unknown, key: string) => granted.has(key),
  requirePermission: async () => null,
}));

const { Lead } = await import("@/models/Lead");
const { Customer } = await import("@/models/Customer");
const { buildLeadListFilter } = await import("@/lib/listFilters");
const bulkLeads = (await import("@/app/api/leads/bulk-update/route")).POST;

const own = { owner: new Types.ObjectId(me) };
const chain = (rows: unknown[]) => ({ lean: async () => rows }) as never;

beforeEach(() => {
  vi.restoreAllMocks();
  notify.mockReset();
  granted = new Set();
  vi.spyOn(Customer, "distinct").mockResolvedValue([] as never);
});

describe("leads sharing a mobile", () => {
  it("matches the same mobile however it was typed, and never a blank", () => {
    const leads = [
      { _id: 1, phone: "+91 98765 43210" },
      { _id: 2, phone: "9876543210", phoneNormalized: "9876543210" },
      { _id: 3, phone: "9876500000", phoneNormalized: "9876500000" },
      { _id: 4 },
      { _id: 5, phone: "", phoneNormalized: "" },
      { _id: 6, phone: null },
    ];
    expect(sharingMobile(leads).map((l) => l._id)).toEqual([1, 2]);
    expect(sharingMobile([])).toEqual([]);
  });
});

describe("enquiry date filter", () => {
  const today = new Date("2026-12-30T00:00:00Z"); // a Wednesday

  it("builds each window from the given day", () => {
    expect(rangeFor("today", today)).toEqual({ from: "2026-12-30", to: "2026-12-30" });
    expect(rangeFor("week", today)).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    expect(rangeFor("month", today)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(rangeFor("year", today)).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(rangeParams("all", "2026-01-01", "", today)).toEqual({});
    expect(rangeParams("custom", "2026-01-01", "", today)).toEqual({ from: "2026-01-01", to: undefined });
  });

  it("starts the new day at midnight in India", () => {
    const at = (t: string) => rangeFor("today", todayInIndia(new Date(t))).from;
    expect(at("2026-12-30T18:29:59Z")).toBe("2026-12-30");
    expect(at("2026-12-30T18:30:00Z")).toBe("2026-12-31");
  });

  it("covers whole Indian days, for a date and for a timestamp", () => {
    const r = indiaDayRange("2026-12-30", "2026-12-30")!;
    const inside = (t: string) => new Date(t) >= r.$gte! && new Date(t) < r.$lt!;
    expect(inside("2026-12-30T00:00:00Z")).toBe(true); // a stored enquiry date
    expect(inside("2026-12-31T00:00:00Z")).toBe(false);
    expect(inside("2026-12-29T18:30:00Z")).toBe(true); // 00:00 in India
    expect(inside("2026-12-29T18:29:59Z")).toBe(false);
    expect(inside("2026-12-30T18:30:00Z")).toBe(false);
  });

  it("ignores what isn't a date", () => {
    expect(indiaDayRange("", null)).toBeNull();
    expect(indiaDayRange("nonsense", "2026-99-99")).toBeNull();
  });
});

describe("the lead list filter", () => {
  it("keeps every filter alongside the user's own-records limit", async () => {
    const a = new Types.ObjectId();
    const find = vi.spyOn(Lead, "find").mockReturnValue(
      chain([{ _id: a, phone: "9876543210" }, { _id: new Types.ObjectId(), phone: "98765 43210" }, { _id: new Types.ObjectId() }])
    );
    vi.mocked(Customer.distinct).mockResolvedValue([a] as never);
    const f = await buildLeadListFilter(
      { id: me, role: "sales_executive" },
      new URLSearchParams("sharedMobile=1&messageSent=no&from=2026-12-01&to=2026-12-31&owner=someone-else&city=Delhi")
    );
    expect(find.mock.calls[0][0]).toMatchObject(own); // pairs come from own leads only
    expect(f).toMatchObject({ ...own, city: "Delhi", isSpam: { $ne: true } });
    const and = f.$and as Record<string, unknown>[];
    expect(and).toHaveLength(3);
    expect(and[0]).toEqual({ messageSentAt: null });
    expect((and[1]._id as { $in: unknown[] }).$in).toHaveLength(2);
    // The converted half of a pair stays in the list.
    expect(f._id).toBeUndefined();
    expect(f.stage).toBeUndefined();
  });

  it("filters by message sent, and leaves the list alone otherwise", () => {
    expect(messageSentFilter("yes")).toEqual({ messageSentAt: { $ne: null } });
    expect(messageSentFilter("no")).toEqual({ messageSentAt: null });
    expect(messageSentFilter(null)).toBeNull();
    expect(messageSentFilter("other")).toBeNull();
  });
});

describe("bulk spam", () => {
  const run = async (operation: object, ids = ["a", "b", "c", "d"]) => {
    const res = await bulkLeads({ json: async () => ({ ids, operation }) } as unknown as NextRequest);
    return { status: res.status, body: await res.json() };
  };
  const lead = (x: object) => ({ _id: new Types.ObjectId(), name: "ZZ", source: "BNI", owner: me, spamReasons: [], ...x });

  it("marks, skipping customers and leads already marked, inside own records", async () => {
    const [plain, customer, already] = [lead({}), lead({}), lead({ isSpam: true })];
    const find = vi.spyOn(Lead, "find").mockReturnValue(chain([plain, customer, already]));
    const write = vi.spyOn(Lead, "bulkWrite").mockResolvedValue({} as never);
    vi.mocked(Customer.distinct).mockResolvedValue([customer._id] as never);
    const { body } = await run({ type: "spam", spam: true });
    expect(find.mock.calls[0][0]).toMatchObject(own);
    expect(body).toMatchObject({ changed: 1, skipped: 1, unchanged: 1, converted: 1 });
    expect(write.mock.calls[0][0]).toHaveLength(1);
    expect(notify).not.toHaveBeenCalled();
  });

  it("restores, clearing the reasons, with one notice for the batch", async () => {
    vi.spyOn(Lead, "find").mockReturnValue(
      chain([
        lead({ isSpam: true, spamReasons: ["manual"] }),
        lead({ isSpam: true, source: "Website", owner: null }),
        lead({ isSpam: true, source: "Website", owner: null }),
      ])
    );
    const write = vi.spyOn(Lead, "bulkWrite").mockResolvedValue({} as never);
    const { body } = await run({ type: "spam", spam: false });
    expect(body.changed).toBe(3);
    const first = (write.mock.calls[0][0] as unknown as { updateOne: { update: { $set: object } } }[])[0];
    expect(first.updateOne.update.$set).toEqual({ isSpam: false, spamReasons: [] });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][1].title).toBe("2 website enquiries restored from spam");
  });

  it("refuses a request that doesn't say which way", async () => {
    expect((await run({ type: "spam" })).status).toBe(400);
    expect((await run({ type: "messageSent", sent: "yes" })).status).toBe(400);
  });

  it("names the flags it cleared", () => {
    expect(notSpamText([])).toBe("Marked as not spam");
    expect(notSpamText(["manual"])).toMatch(/^Marked as not spam \(was flagged: .+\)$/);
  });
});

describe("export selected", () => {
  it("takes only real ids and a known format", () => {
    const id = new Types.ObjectId().toString();
    expect(parseSelectedExport({ ids: [id, "x", 4, { $ne: null }], format: "xlsx" })).toEqual({ ok: true, ids: [id], format: "xlsx" });
    expect(parseSelectedExport({ ids: [id], format: "exe" })).toMatchObject({ format: "csv" });
    for (const bad of [null, {}, { ids: [] }, { ids: "all" }, { ids: ["x"] }]) {
      expect(parseSelectedExport(bad).ok).toBe(false);
    }
  });
});

describe("what a bulk action reports", () => {
  it("says what was left alone and why", () => {
    expect(
      describeBulkResult({ requested: 5, changed: 1, skipped: 1, unchanged: 1, converted: 2 }, "lead", "marked as spam")
    ).toBe("1 lead marked as spam, 2 skipped — already a customer, 1 needed no change, 1 skipped — not yours to change");
  });
});

describe("dialogs", () => {
  it("scroll inside, never as a whole", () => {
    expect(MODAL_BODY).toContain("relative");
    expect(MODAL_PANEL).toContain("overflow-clip");
  });
});
