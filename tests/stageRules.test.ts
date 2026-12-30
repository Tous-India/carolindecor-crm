import { describe, expect, it } from "vitest";
import { DEFAULT_LISTS } from "@/lib/lists";
import { checkStageChange as check } from "@/lib/leadStage";
import { validateRows, leadTemplateExample, IMPORT_HEADERS } from "@/lib/importLeads";
import { SOURCES, STAGES } from "@/lib/constants";
import { whatsappUrl } from "@/lib/whatsapp";

const checkStageChange = (input: Omit<Parameters<typeof check>[0], "lists">) => check({ ...input, lists: DEFAULT_LISTS });
const ok = (input: Parameters<typeof checkStageChange>[0]) => checkStageChange(input).ok;

describe("entering Lost", () => {
  const enter = (given: object) => checkStageChange({ previous: "Contacted", next: "Lost", given: given as never });
  it("needs a listed reason", () => {
    expect(enter({}).ok).toBe(false);
    expect(enter({ lostReason: "" }).ok).toBe(false);
    expect(enter({ lostReason: "Bored" }).ok).toBe(false);
    expect(enter({ lostReason: "Competitor" })).toEqual({ ok: true, set: { lostReason: "Competitor", lostNote: "" } });
  });
  it("needs a note with Other", () => {
    expect(enter({ lostReason: "Other", lostNote: "  " }).ok).toBe(false);
    expect(enter({ lostReason: "Other", lostNote: "Moved abroad" }).ok).toBe(true);
  });
  it("does not reuse the reason from an earlier loss", () => {
    expect(ok({ previous: "Negotiation", next: "Lost", given: {}, stored: { lostReason: "Competitor" } })).toBe(false);
  });
});

describe("entering Won", () => {
  it("needs a deal value, given or already recorded", () => {
    expect(ok({ previous: "Negotiation", next: "Won", given: {} })).toBe(false);
    expect(ok({ previous: "Negotiation", next: "Won", given: { finalDealValue: "" } })).toBe(false);
    expect(ok({ previous: "Negotiation", next: "Won", given: { finalDealValue: 0 } })).toBe(false);
    expect(ok({ previous: "Negotiation", next: "Won", given: {}, stored: { finalDealValue: 5 } })).toBe(true);
    // Blanking the field in the same request is not "already recorded".
    expect(ok({ previous: "Negotiation", next: "Won", given: { finalDealValue: "" }, stored: { finalDealValue: 5 } })).toBe(false);
    expect(checkStageChange({ previous: "New", next: "Won", given: { finalDealValue: "3,90,000" } })).toEqual({ ok: true, set: { finalDealValue: 390000 } });
  });
});

describe("staying Won or Lost", () => {
  it("leads closed before these fields existed can still be edited", () => {
    expect(ok({ previous: "Lost", next: "Lost", given: { phone: "1" } })).toBe(true);
    expect(ok({ previous: "Lost", next: "Lost", given: { lostReason: "", lostNote: "" } })).toBe(true);
    expect(ok({ previous: "Won", next: "Won", given: {} })).toBe(true);
    expect(ok({ previous: "Won", next: "Won", given: { finalDealValue: "" } })).toBe(true);
  });
  it("what was recorded can't be blanked out", () => {
    expect(ok({ previous: "Lost", next: "Lost", given: { lostReason: "" }, stored: { lostReason: "Competitor" } })).toBe(false);
    expect(ok({ previous: "Won", next: "Won", given: { finalDealValue: "" }, stored: { finalDealValue: 5 } })).toBe(false);
    expect(ok({ previous: "New", next: "New", given: { finalDealValue: "" }, stored: { finalDealValue: 5 }, isConverted: true })).toBe(false);
  });
});

it("other stages need nothing, unknown stages are refused", () => {
  for (const s of STAGES.filter((s) => s !== "Won" && s !== "Lost")) expect(ok({ previous: "New", next: s, given: {} })).toBe(true);
  expect(ok({ previous: "New", next: "Converted", given: {} })).toBe(false);
  expect(ok({ previous: "New", next: null, given: {} })).toBe(false);
});

describe("lead import", () => {
  const row = (extra: object) => validateRows([{ Name: "A", Phone: "9876543210", Source: "Website", ...extra }], DEFAULT_LISTS);
  it("accepts its own template", () => {
    expect(Object.keys(leadTemplateExample(DEFAULT_LISTS)).sort()).toEqual([...IMPORT_HEADERS].sort());
    expect(validateRows([leadTemplateExample(DEFAULT_LISTS)], DEFAULT_LISTS).errors).toEqual([]);
  });
  it("reads the sheet's names for existing sources without adding them", () => {
    expect(["Reference", "architect", "Repeat"].map((Source) => row({ Source }).valid[0].source)).toEqual(["Referral", "Architect / Designer", "Existing Client"]);
    expect(SOURCES).not.toContain("Reference");
  });
  it("applies the Won and Lost rules", () => {
    expect(row({ Stage: "Won" }).errors).toHaveLength(1);
    expect(row({ Stage: "Lost" }).errors).toHaveLength(1);
    expect(row({ Stage: "Won", "Final Deal Value": "390000" }).valid[0].finalDealValue).toBe(390000);
    expect(row({ Stage: "Lost", "Lost Reason": "Carpenter" }).valid[0].lostReason).toBe("Carpenter");
  });
  it("reads site columns, dates and the Other text", () => {
    const { valid, errors } = row({ City: "Other", "City (Other)": "Jind", "Sector / Society": "Sector 14", "Enquiry Date": "05/01/2026" });
    expect(errors).toEqual([]);
    expect(valid[0]).toMatchObject({ city: "Other", cityOther: "Jind", sector: "Sector 14", enquiryDate: "2026-01-05" });
    expect(row({ City: "Atlantis" }).errors).toHaveLength(1);
    expect(row({ "Enquiry Date": "soon" }).errors).toHaveLength(1);
  });
});

describe("whatsappUrl", () => {
  it("is 91 plus ten digits, for valid mobiles only", () => {
    expect(whatsappUrl("+91 90341-88816")).toBe("https://wa.me/919034188816");
    expect(whatsappUrl("9034188816", "Hi & ₹5")).toBe("https://wa.me/919034188816?text=Hi%20%26%20%E2%82%B95");
    for (const bad of ["", "NA", "1234567890", "90341", undefined]) expect(whatsappUrl(bad)).toBeNull();
  });
});
