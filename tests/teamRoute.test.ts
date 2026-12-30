import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
import mongoose, { Types } from "mongoose";
import type { NextRequest } from "next/server";

/**
 * Who may change a member, and the rule that one active Admin always remains.
 * Checked with the database replaced: the shared test database has a real
 * Admin, and these refusals must never be tried on them.
 */
const me = new Types.ObjectId().toString();
const them = new Types.ObjectId().toString();
let held: string[] = [];

vi.mock("@/lib/db", () => ({ connectDB: async () => {} }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn(async () => {}) }));
vi.mock("@/lib/notifications", () => ({ adminIds: async () => [], createNotifications: async () => {} }));
vi.mock("@/lib/session", () => ({ getSessionUser: async () => ({ id: me, email: "me@example.test", role: "admin" }) }));
vi.mock("@/lib/permissions.server", () => ({
  loadRolePermissions: async () => ({ admin: ["permissions.manage"], manager: [], sales_executive: [] }),
  requirePermission: async (_u: unknown, key: string) =>
    held.includes(key) ? null : Response.json({ error: "Forbidden" }, { status: 403 }),
}));

const { User } = await import("@/models/User");
const { Setting } = await import("@/models/Setting");
const { recordAudit } = await import("@/lib/audit");
const route = await import("@/app/api/team/[id]/route");
const status = await import("@/app/api/team/[id]/status/route");
const permissions = await import("@/app/api/team/[id]/permissions/route");

const passwordHash = await bcrypt.hash("right", 4);
const target = { _id: them, name: "Asha", role: "admin", status: "active", permissions: ["permissions.manage"], email: "asha@example.test", passwordHash };
const on = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (body: object) => ({ json: async () => body }) as unknown as NextRequest;
const patch = (body: object, id = them) => route.PATCH(send(body), on(id));

const count = vi.spyOn(User, "countDocuments");
const save = vi.spyOn(User, "findOneAndUpdate");
const exists = vi.spyOn(User, "exists");
const remove = vi.spyOn(User, "deleteOne");
const update = vi.spyOn(User, "updateOne");
vi.spyOn(Setting, "init").mockResolvedValue(Setting as never);
const lock = vi.spyOn(Setting, "updateOne").mockResolvedValue({} as never);
vi.spyOn(mongoose.connection, "transaction").mockImplementation(((fn: (s: unknown) => unknown) => fn(null)) as never);

/** Other active Admins, and other active holders of permissions.manage. */
const others = (admins: number, managers = 1) =>
  count.mockImplementation((async (f: { role?: string }) => (f.role === "admin" ? admins : managers)) as never);

beforeEach(() => {
  held = ["team.edit_role", "team.remove", "permissions.manage"];
  for (const m of [count, save, exists, remove, update, vi.mocked(recordAudit)]) m.mockReset();
  vi.spyOn(User, "findById").mockResolvedValue(target as never);
  save.mockResolvedValue(target as never);
  exists.mockResolvedValue(null as never);
  others(1);
});

describe("the last Admin", () => {
  it("can't be moved to another role, removed, deactivated or stripped of permissions.manage", async () => {
    others(0);
    for (const res of [
      await patch({ role: "manager" }),
      await route.DELETE(send({}), on(them)),
      await status.PATCH(send({ status: "deactivated" }), on(them)),
      // A Manager holding permissions.manage is left, so only the Admin rule refuses it.
      await permissions.PUT(send({ permissions: [] }), on(them)),
    ]) {
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain("only active Admin");
    }
    expect(save).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("can change role when another active Admin is left", async () => {
    expect((await patch({ role: "manager" })).status).toBe(200);
    expect(save.mock.calls[0][1]).toEqual({ role: "manager" });
  });

  it("the check waits for any other such change, and looks only at Admins who can manage permissions", async () => {
    update.mockResolvedValue({} as never);
    vi.spyOn(User, "findById").mockReturnValue(Object.assign(Promise.resolve(target), { lean: async () => target }) as never);
    lock.mockClear();
    const order: string[] = [];
    lock.mockImplementation((async () => void order.push("lock")) as never);
    count.mockImplementation((async (f: object) => (order.push(JSON.stringify(f)), 1)) as never);
    expect((await permissions.PUT(send({ permissions: [] }), on(them))).status).toBe(200);
    expect(order[0]).toBe("lock");
    expect(order.at(-1)).toContain('"role":"admin","status":"active","permissions":"permissions.manage"');
  });

  it("nobody can change their own role", async () => {
    vi.spyOn(User, "findById").mockResolvedValue({ ...target, _id: me } as never);
    expect((await patch({ role: "manager" }, me)).status).toBe(400);
    expect(save).not.toHaveBeenCalled();
  });
});

describe("a member's email", () => {
  it("is tidied, ends their sessions and reset link, and is recorded", async () => {
    const res = await patch({ email: "  New@Example.TEST " });
    expect(res.status).toBe(200);
    expect(save.mock.calls[0][0]).toEqual({ _id: them, email: "asha@example.test" });
    expect(save.mock.calls[0][1]).toEqual({
      email: "new@example.test",
      $inc: { sessionVersion: 1 },
      $unset: { resetToken: 1, resetTokenExpiry: 1 },
    });
    expect(vi.mocked(recordAudit).mock.calls[0][0]).toMatchObject({
      action: "member_email_changed",
      detail: "Sign-in email of Asha changed from asha@example.test to new@example.test.",
    });
  });

  it("is refused without permissions.manage, when invalid, and when taken", async () => {
    held = ["team.edit_role"];
    expect((await patch({ email: "new@example.test" })).status).toBe(403);
    held.push("permissions.manage");
    expect((await patch({ email: "nonsense" })).status).toBe(400);
    exists.mockResolvedValue({ _id: me } as never);
    expect((await patch({ email: "new@example.test" })).status).toBe(409);
    expect(save).not.toHaveBeenCalled();
  });

  it("is refused when two people take the same address at once", async () => {
    save.mockRejectedValue(Object.assign(new Error("dup"), { code: 11000 }));
    expect((await patch({ email: "new@example.test" })).status).toBe(409);
  });

  it("needs your password when it is your own", async () => {
    vi.spyOn(User, "findById").mockResolvedValue({ ...target, _id: me } as never);
    expect((await patch({ email: "new@example.test" }, me)).status).toBe(400);
    expect((await patch({ email: "new@example.test", currentPassword: "wrong" }, me)).status).toBe(400);
    expect((await patch({ email: "new@example.test", currentPassword: "right" }, me)).status).toBe(200);
  });

  it("the same address again signs nobody out", async () => {
    expect((await patch({ name: "Asha K", email: "ASHA@example.test" })).status).toBe(200);
    expect(save.mock.calls[0][1]).toEqual({ name: "Asha K" });
    expect(recordAudit).not.toHaveBeenCalled();
  });
});
