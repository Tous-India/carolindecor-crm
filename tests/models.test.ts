import { describe, expect, it } from "vitest";
import { Types } from "mongoose";
import { Lead } from "@/models/Lead";
import { Customer } from "@/models/Customer";

/**
 * The validate hook is what keeps phoneNormalized in step with phone on every
 * save path. validate() runs without a database connection.
 */
describe("phoneNormalized hook", () => {
  const createdBy = new Types.ObjectId();

  it("sets it on a new lead from whatever was typed", async () => {
    const lead = new Lead({ name: "A", phone: "+91 98765-43210", source: "Website", createdBy });
    await lead.validate();
    expect(lead.phoneNormalized).toBe("9876543210");
    expect(lead.phone).toBe("+91 98765-43210");
  });

  it("follows a changed phone", async () => {
    const lead = new Lead({ name: "A", phone: "9876543210", source: "Website", createdBy });
    await lead.validate();
    lead.phone = "0 91234 56789";
    await lead.validate();
    expect(lead.phoneNormalized).toBe("9123456789");
  });

  it("works for customers too", async () => {
    const c = new Customer({ name: "B", phone: "091234-56789", createdBy });
    await c.validate();
    expect(c.phoneNormalized).toBe("9123456789");
  });

  it("an ordinary lead must have a mobile, and a customer always must", async () => {
    for (const phone of [undefined, "", "  "]) {
      await expect(new Lead({ name: "A", phone, source: "Website", createdBy }).validate()).rejects.toThrow("phone");
      await expect(new Customer({ name: "A", phone, createdBy }).validate()).rejects.toThrow("phone");
    }
  });

  it("a tracking sheet lead without one leaves both fields unset, never blank", async () => {
    for (const phone of [undefined, "", "  "]) {
      const lead = new Lead({ name: "A", ...(phone === undefined ? {} : { phone }), sheetKey: "noMobile:a:2026-09-05", createdBy });
      await lead.validate();
      expect(lead.toObject()).not.toHaveProperty("phone");
      expect(lead.toObject()).not.toHaveProperty("phoneNormalized");
      lead.phone = "98765 43210";
      await lead.validate();
      expect(lead.phoneNormalized).toBe("9876543210");
    }
  });

  it("new leads are not spam and have no duplicate pointer by default", async () => {
    const lead = new Lead({ name: "A", phone: "9876543210", source: "Website", createdBy });
    await lead.validate();
    expect(lead.isSpam).toBe(false);
    expect(lead.spamReasons).toEqual([]);
    expect(lead.duplicateOf).toBeNull();
    expect(lead.wonAt).toBeNull();
  });
});
