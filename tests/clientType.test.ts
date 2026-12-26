import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { parseClientType } from "@/lib/clientType";
import { CLIENT_TYPES } from "@/lib/constants";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";

/**
 * Client Type left on "Select" used to 500 on create and edit: the form sends
 * "", which the model's enum rejects. Model checks here run with validate(),
 * which needs no database connection.
 */
describe("parseClientType", () => {
  it("treats blank as no value", () => {
    for (const raw of ["", "   ", null, undefined]) {
      expect(parseClientType(raw)).toEqual({ ok: true, value: undefined });
    }
  });

  it("accepts every listed client type, trimmed", () => {
    for (const t of CLIENT_TYPES) {
      expect(parseClientType(t)).toEqual({ ok: true, value: t });
      expect(parseClientType(`  ${t} `)).toEqual({ ok: true, value: t });
    }
  });

  it("rejects anything else with a message naming the choices", () => {
    const r = parseClientType("Landlord");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain('"Landlord" is not valid');
      expect(r.error).toContain("Homeowner");
      expect(r.error).toContain("leave it on Select");
    }
    expect(parseClientType("homeowner").ok).toBe(false); // exact, as the model is
    expect(parseClientType(3).ok).toBe(false);
    expect(parseClientType(["Homeowner"]).ok).toBe(false);
  });

  it("caps a long bad value in the message", () => {
    const r = parseClientType("x".repeat(500));
    expect(!r.ok && r.error.length < 300).toBe(true);
  });
});

describe("what the routes now hand the models", () => {
  const createdBy = new Types.ObjectId();
  const lead = (clientType: unknown) =>
    new Lead({ name: "A", phone: "9876543210", source: "Referral", createdBy, clientType });

  it('the raw "" the form sends is what the model rejected (the old 500)', async () => {
    await expect(lead("").validate()).rejects.toThrow(/clientType/);
  });

  it("a new lead or customer left on Select is valid, with no client type", async () => {
    const l = lead(parseClientType("").ok ? undefined : "x");
    await expect(l.validate()).resolves.toBeUndefined();
    expect(l.clientType).toBeUndefined();

    const c = new Customer({ name: "A", phone: "9876543210", createdBy, clientType: undefined });
    await expect(c.validate()).resolves.toBeUndefined();
  });

  it("editing back to Select clears an existing client type", async () => {
    const l = lead("Homeowner");
    l.isNew = false; // as if loaded from the database
    const parsed = parseClientType("");
    l.set("clientType", parsed.ok ? parsed.value : "invalid");
    await expect(l.validate()).resolves.toBeUndefined();
    expect(l.clientType).toBeUndefined();
    expect(l.isModified("clientType")).toBe(true); // saved as an $unset
  });

  it("editing an old lead that never had a client type no longer fails", async () => {
    const l = lead(undefined);
    l.isNew = false;
    const parsed = parseClientType(""); // what the Edit form sends for it
    l.set("clientType", parsed.ok ? parsed.value : "invalid");
    l.set("name", "Renamed");
    await expect(l.validate()).resolves.toBeUndefined();
  });
});
