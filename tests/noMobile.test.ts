import { describe, expect, it, vi } from "vitest";
import { DEFAULT_LISTS } from "@/lib/lists";
import { buildLeadActions } from "@/lib/recordActions";
import { samePhone, repeatedRowsInFile } from "@/lib/duplicates";
import { hasPhone } from "@/lib/recordFields";
import { validateRows } from "@/lib/importLeads";
import { whatsappUrl } from "@/lib/whatsapp";
import type { LeadClient } from "@/lib/types";

vi.mock("@/lib/permissions.server", () => ({ hasPermission: async () => true }));
const { Lead } = await import("@/models/Lead");
const { Customer } = await import("@/models/Customer");
const { findDuplicateRecords, duplicateMatchesByPhone } = await import("@/lib/duplicates.server");

const NONE = [undefined, null, "", "  "];

describe("a lead without a mobile", () => {
  const keys = (lead: Partial<LeadClient>) => {
    const act = () => {};
    return buildLeadActions({
      lead: { _id: "1", name: "A", stage: "New", ...lead } as LeadClient,
      canDelete: true, onView: act, onEdit: act, onDelete: act, onLogCall: act, onWhatsApp: act,
      onToggleHot: act, onConvert: act, onViewCustomer: act, onToggleSpam: act,
    }).map((a) => a.key);
  };

  it("has no call, WhatsApp or convert button, and keeps the rest", () => {
    expect(keys({})).toEqual(["view", "edit", "hot", "spam", "delete"]);
    expect(keys({ phone: "9876543210" })).toEqual(["view", "edit", "hot", "call", "whatsapp", "convert", "spam", "delete"]);
    expect(whatsappUrl(undefined)).toBeNull();
  });
  it("still links to its customer if it already has one", () => {
    expect(keys({ convertedCustomerId: "2" })).toContain("linked");
  });
  it("is never a duplicate, and the database isn't even asked", async () => {
    const asked = [vi.spyOn(Lead, "find"), vi.spyOn(Customer, "find")];
    for (const phone of NONE) {
      expect(samePhone(phone, phone)).toBe(false);
      expect(await findDuplicateRecords(phone)).toEqual({ leads: [], customers: [] });
    }
    expect((await duplicateMatchesByPhone({ id: "1" } as never, NONE)).size).toBe(0);
    expect(repeatedRowsInFile([{ row: 2, phone: "" }, { row: 3, phone: "" }])).toEqual([]);
    for (const find of asked) expect(find).not.toHaveBeenCalled();
  });
});

describe("every form and the normal importer still need a mobile", () => {
  it("hasPhone refuses blanks", () => {
    for (const phone of NONE) expect(hasPhone(phone)).toBe(false);
    expect(hasPhone("9876543210") && hasPhone(9876543210)).toBe(true);
  });
  it("the importer names the row", () => {
    const { valid, errors } = validateRows([{ Name: "A", Source: "Website" }], DEFAULT_LISTS);
    expect(valid).toEqual([]);
    expect(errors).toEqual([expect.objectContaining({ message: "Phone is required." })]);
  });
});
