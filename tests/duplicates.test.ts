import { describe, expect, it } from "vitest";
import {
  canViewRecord,
  duplicateHref,
  repeatedRowsInFile,
  samePhone,
  shapeDuplicate,
} from "@/lib/duplicates";

const ME = "64b000000000000000000001";
const SOMEONE_ELSE = "64b000000000000000000002";

describe("samePhone", () => {
  it("treats spacing, dashes, +91 and a leading 0 as the same number", () => {
    expect(samePhone("+91 98765-43210", "09876543210")).toBe(true);
    expect(samePhone("98765 43210", "919876543210")).toBe(true);
  });

  it("does not match different numbers", () => {
    expect(samePhone("9876543210", "9876543211")).toBe(false);
  });

  it("never matches two empty or junk numbers to each other", () => {
    expect(samePhone("", "")).toBe(false);
    expect(samePhone("NA", "n/a")).toBe(false);
  });
});

describe("canViewRecord", () => {
  it("view_all sees everything, including unassigned records", () => {
    expect(canViewRecord(SOMEONE_ELSE, { id: ME, viewAll: true })).toBe(true);
    expect(canViewRecord(null, { id: ME, viewAll: true })).toBe(true);
  });

  it("without view_all, only own records", () => {
    expect(canViewRecord(ME, { id: ME, viewAll: false })).toBe(true);
    expect(canViewRecord(SOMEONE_ELSE, { id: ME, viewAll: false })).toBe(false);
    expect(canViewRecord(null, { id: ME, viewAll: false })).toBe(false);
  });
});

describe("shapeDuplicate", () => {
  const lead = { _id: "lead1", name: "Rahul Sharma", owner: SOMEONE_ELSE, stage: "Site Visit" };

  it("a visible match carries a name, stage and link", () => {
    const match = shapeDuplicate("lead", lead, true);
    expect(match).toEqual({
      kind: "lead",
      visible: true,
      id: "lead1",
      name: "Rahul Sharma",
      stage: "Site Visit",
    });
    if (match.visible) expect(duplicateHref(match)).toBe("/leads?lead=lead1");
  });

  it("a match the viewer can't open reveals nothing but its kind", () => {
    const match = shapeDuplicate("lead", lead, false);
    expect(match).toEqual({ kind: "lead", visible: false });
    expect(JSON.stringify(match)).not.toContain("Rahul");
    expect(JSON.stringify(match)).not.toContain("lead1");
  });

  it("customers link to the customer list and carry no stage", () => {
    const match = shapeDuplicate("customer", { _id: "c1", name: "Anita", stage: "Won" }, true);
    expect(match).toEqual({ kind: "customer", visible: true, id: "c1", name: "Anita" });
    if (match.visible) expect(duplicateHref(match)).toBe("/customers?customer=c1");
  });
});

describe("repeatedRowsInFile", () => {
  it("flags every repeat after the first, comparing normalised numbers", () => {
    expect(
      repeatedRowsInFile([
        { row: 2, phone: "9876543210" },
        { row: 3, phone: "+91 98765 43210" },
        { row: 4, phone: "9123456789" },
        { row: 5, phone: "098765-43210" },
      ])
    ).toEqual([3, 5]);
  });

  it("ignores rows with no usable number", () => {
    expect(
      repeatedRowsInFile([
        { row: 2, phone: "NA" },
        { row: 3, phone: "NA" },
      ])
    ).toEqual([]);
  });
});
