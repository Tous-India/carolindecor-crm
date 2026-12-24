import { describe, expect, it } from "vitest";
import { isValidIndianMobile, maskPhone, normalisePhone } from "@/lib/phone";

describe("normalisePhone", () => {
  it.each([
    ["9876543210", "9876543210"],
    ["98765 43210", "9876543210"],
    ["98765-43210", "9876543210"],
    ["+91 98765 43210", "9876543210"],
    ["+91-98765-43210", "9876543210"],
    ["919876543210", "9876543210"],
    ["09876543210", "9876543210"],
    ["0 98765 43210", "9876543210"],
    ["0091 98765 43210", "9876543210"],
    ["+91 0 98765 43210", "9876543210"],
    ["(+91) 98765-43210", "9876543210"],
  ])("%s → %s", (raw, expected) => {
    expect(normalisePhone(raw)).toBe(expected);
  });

  it("never strips 91 from a number that is already ten digits", () => {
    expect(normalisePhone("9198765432")).toBe("9198765432");
  });

  it("leaves numbers it doesn't recognise as their bare digits", () => {
    expect(normalisePhone("12345")).toBe("12345");
    expect(normalisePhone("+44 20 7946 0958")).toBe("442079460958");
  });

  it("returns empty for anything without digits", () => {
    expect(normalisePhone("NA")).toBe("");
    expect(normalisePhone("")).toBe("");
    expect(normalisePhone(null)).toBe("");
    expect(normalisePhone(undefined)).toBe("");
  });

  it("accepts a number typed as a number (spreadsheets do this)", () => {
    expect(normalisePhone(9876543210)).toBe("9876543210");
  });
});

describe("isValidIndianMobile", () => {
  it("accepts ten digits starting 6-9", () => {
    for (const n of ["6000000000", "7999999999", "8123456789", "9876543210"]) {
      expect(isValidIndianMobile(n)).toBe(true);
    }
  });

  it("rejects landline-looking, short, long and empty numbers", () => {
    for (const n of ["5876543210", "1234567890", "987654321", "98765432101", ""]) {
      expect(isValidIndianMobile(n)).toBe(false);
    }
  });
});

describe("maskPhone", () => {
  it("shows only the last four digits", () => {
    expect(maskPhone("+91 98765 43210")).toBe("******3210");
    expect(maskPhone("NA")).toBe("(none)");
  });
});
