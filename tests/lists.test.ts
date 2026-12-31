import { describe, expect, it } from "vitest";
import * as C from "@/lib/constants";
import { INTAKE_INTERESTS } from "@/lib/websiteInterests";
import {
  changeList, DEFAULT_LISTS, fakeLeadOption, filterOptions, findOption, formValues, isCounted, isProtected, LIST_KEYS, parseInterestedIn,
  parseListChoice, PROTECTED_VALUES, readListAction, readSavedList, readSavedLists, visibleValues,
  type ListAction, type ListKey, type Lists, type ListOption,
} from "@/lib/lists";
import { validateRows, leadTemplateExample } from "@/lib/importLeads";
import { customerTemplateExample, validateCustomerRows } from "@/lib/importCustomers";
import { checkStageChange } from "@/lib/leadStage";
import { parsePayment } from "@/lib/payments";
import { parseProjectFields } from "@/lib/projectFields";
import { parseLeadSource, parseSiteFields } from "@/lib/recordFields";

const apply = (key: ListKey, options: readonly ListOption[], action: ListAction) => {
  const r = changeList(key, options, action, "new-id");
  if (!r.ok) throw new Error(r.error);
  return r.value;
};
const refused = (key: ListKey, action: ListAction, options: readonly ListOption[] = DEFAULT_LISTS[key]) => {
  const r = changeList(key, options, action, "new-id");
  return r.ok ? null : r.error;
};
/** City with Rohtak hidden and Kundli renamed. */
const edited: Lists = {
  ...DEFAULT_LISTS,
  city: apply("city", apply("city", DEFAULT_LISTS.city, { type: "hide", id: "Rohtak", hidden: true }).options, {
    type: "rename", id: "Kundli", value: "Kundli NH-44",
  }).options,
};

describe("day one", () => {
  it("offers exactly the lists the code had", () => {
    const before: Record<ListKey, readonly string[]> = {
      sector: C.SECTORS, city: C.CITIES, source: C.SOURCES, lostReason: C.LOST_REASONS, interestedIn: C.INTERESTED_IN_OPTIONS,
      projectType: C.PROJECT_TYPES, kitchenMaterial: C.SPEC_OPTIONS, steelGrade: C.PROJECT_MATERIALS, paymentMode: C.PAYMENT_MODES,
    };
    for (const key of LIST_KEYS) expect(visibleValues(DEFAULT_LISTS, key)).toEqual([...before[key]]);
    expect(readSavedLists([])).toEqual(DEFAULT_LISTS);
  });
  it("protects every value the code looks for", () => {
    for (const key of LIST_KEYS) for (const v of PROTECTED_VALUES[key]) expect(visibleValues(DEFAULT_LISTS, key)).toContain(v);
    for (const v of Object.values(C.SOURCE_ALIASES)) expect(isProtected("source", v)).toBe(true);
    for (const v of Object.values(INTAKE_INTERESTS).flat()) expect(isProtected("interestedIn", v)).toBe(true);
    expect([C.SECTOR_OTHER, C.CITY_OTHER, C.LOST_REASON_OTHER, C.SPEC_OTHER].map((v, i) =>
      isProtected((["sector", "city", "lostReason", "kitchenMaterial"] as const)[i], v))).toEqual([true, true, true, true]);
  });
});

describe("reading a saved list", () => {
  it("falls back for that list alone when it can't be read", () => {
    for (const bad of [null, "x", [], [{ id: "a" }], [{ id: "a", value: " " }], [{ id: "a", value: "A" }, { id: "a", value: "B" }]])
      expect(readSavedList("city", bad)).toBeNull();
    const lists = readSavedLists([{ key: "list:city", value: "broken" }, { key: "list:projectType", value: [{ id: "1", value: "Door" }] }]);
    expect(lists.city).toEqual(DEFAULT_LISTS.city);
    expect(visibleValues(lists, "projectType")).toEqual(["Door"]);
  });
  it("puts back a protected value that is missing, and never hides one", () => {
    const list = readSavedList("source", [{ id: "Website", value: "Website", hidden: true }])!;
    expect(list.map((o) => o.value)).toEqual([...PROTECTED_VALUES.source.slice(0, 1), ...PROTECTED_VALUES.source.slice(1)]);
    expect(list.some((o) => o.hidden)).toBe(false);
  });
});

describe("choosing a value", () => {
  const city = (raw: unknown, opts = {}) => parseListChoice(raw, edited, "city", "City", opts);
  it("refuses a hidden option, except where the record has it or in an import", () => {
    expect(city("Rohtak").ok).toBe(false);
    expect(city("Rohtak", { stored: "Rohtak" })).toEqual({ ok: true, value: "Rohtak" });
    expect(city("Rohtak", { allowHidden: true }).ok).toBe(true);
    expect(city("Atlantis", { allowHidden: true }).ok).toBe(false);
  });
  it("reads the old name as the new one", () => {
    expect(city("Kundli")).toEqual({ ok: true, value: "Kundli NH-44" });
    expect(findOption(edited, "city", "Kundli")?.value).toBe("Kundli NH-44");
  });
  it("refuses what isn't text, and takes blank as nothing", () => {
    expect(city({ $ne: null }).ok).toBe(false);
    expect(city(["Delhi"]).ok).toBe(false);
    expect(city(" ")).toEqual({ ok: true, value: undefined });
  });
  it("shows a hidden value on the form of a record that has it, and marks it in filters", () => {
    expect(formValues(edited, "city")).not.toContain("Rohtak");
    expect(formValues(edited, "city", "Rohtak").at(-1)).toBe("Rohtak");
    expect(filterOptions(edited, "city", "All").at(-1)).toEqual({ value: "Rohtak", label: "Rohtak (hidden)" });
  });
  it("checks the interested-in tags, which nothing but the model did before", () => {
    expect(parseInterestedIn(["TV Unit", "TV Unit"], DEFAULT_LISTS)).toEqual({ ok: true, value: ["TV Unit"] });
    for (const bad of [["Boat"], "TV Unit", { a: 1 }, [["TV Unit"]]]) expect(parseInterestedIn(bad, DEFAULT_LISTS).ok).toBe(false);
    expect(parseInterestedIn(null, DEFAULT_LISTS)).toEqual({ ok: true, value: [] });
  });
});

describe("every parser uses the lists it is given", () => {
  const own = (key: ListKey, value: string): Lists => ({
    ...DEFAULT_LISTS,
    [key]: apply(key, DEFAULT_LISTS[key], { type: "add", value, group: "Interiors" }).options,
  });
  it("takes an added option", () => {
    expect(parseSiteFields({ city: "Jind" }, own("city", "Jind")).ok).toBe(true);
    expect(parseSiteFields({ sector: "Sector 99" }, own("sector", "Sector 99")).ok).toBe(true);
    expect(parseLeadSource("Radio", own("source", "Radio")).ok).toBe(true);
    expect(checkStageChange({ previous: "New", next: "Lost", given: { lostReason: "Moved" }, lists: own("lostReason", "Moved") }).ok).toBe(true);
    expect(parseProjectFields({ type: "Door" }, own("projectType", "Door")).ok).toBe(true);
    expect(parseProjectFields({ material: "SS 316" }, own("steelGrade", "SS 316")).ok).toBe(true);
    expect(parseProjectFields({ specs: [{ part: "Loft", option: "Ply" }] }, own("kitchenMaterial", "Ply")).ok).toBe(true);
    const pay = { stage: "Booking", amount: 1, receivedOn: "2026-12-01", mode: "Card" };
    expect(parsePayment(pay, own("paymentMode", "Card")).ok).toBe(true);
    expect(parsePayment(pay, DEFAULT_LISTS).ok).toBe(false);
  });
  it("a project keeps its hidden options, part by part", () => {
    const lists = { ...DEFAULT_LISTS, kitchenMaterial: apply("kitchenMaterial", DEFAULT_LISTS.kitchenMaterial, { type: "hide", id: "Boilo", hidden: true }).options };
    const stored = { specs: [{ part: "Loft", option: "Boilo" }] };
    expect(parseProjectFields({ specs: [{ part: "Loft", option: "Boilo" }] }, lists, stored).ok).toBe(true);
    expect(parseProjectFields({ specs: [{ part: "Shelf", option: "Boilo" }] }, lists, stored).ok).toBe(false);
  });
  it("a hidden reason can't be given for a new loss", () => {
    const lists = { ...DEFAULT_LISTS, lostReason: apply("lostReason", DEFAULT_LISTS.lostReason, { type: "hide", id: "Carpenter", hidden: true }).options };
    const lose = (previous: string) => checkStageChange({ previous, next: "Lost", given: { lostReason: "Carpenter" }, stored: { lostReason: "Carpenter" }, lists }).ok;
    expect(lose("New")).toBe(false);
    expect(lose("Lost")).toBe(true);
  });
  it("imports read an old export back, and templates pass their own check", () => {
    const row = { Name: "A", Phone: "9876543210", Source: "Reference", City: "Kundli" };
    expect(validateRows([row], edited).valid[0]).toMatchObject({ source: "Referral", city: "Kundli NH-44" });
    expect(validateCustomerRows([{ ...row, City: "Rohtak" }], edited).valid[0].city).toBe("Rohtak");
    // "Sonipat" hidden: the example has to move to one still offered.
    const lists = { ...edited, city: apply("city", edited.city, { type: "hide", id: "Sonipat", hidden: true }).options };
    expect(leadTemplateExample(lists).City).toBe("Panipat");
    expect(validateRows([leadTemplateExample(lists)], lists).errors).toEqual([]);
    expect(validateCustomerRows([customerTemplateExample(lists)], lists).errors).toEqual([]);
    // An option of that very name wins over the old sheet's meaning.
    expect(validateRows([{ ...row, Source: "Reference" }], own("source", "Reference")).valid[0].source).toBe("Reference");
  });
});

describe("editing a list", () => {
  it("adds, renames, hides, moves and deletes", () => {
    expect(apply("city", DEFAULT_LISTS.city, { type: "add", value: "Jind" }).options.at(-1)).toEqual({ id: "new-id", value: "Jind" });
    const renamed = apply("city", DEFAULT_LISTS.city, { type: "rename", id: "UP", value: "Uttar Pradesh" });
    expect(renamed.rename).toEqual({ from: "UP", to: "Uttar Pradesh" });
    expect(renamed.options.find((o) => o.id === "UP")).toEqual({ id: "UP", value: "Uttar Pradesh", former: ["UP"] });
    const ids = DEFAULT_LISTS.city.map((o) => o.id).reverse();
    expect(apply("city", DEFAULT_LISTS.city, { type: "reorder", ids }).options.map((o) => o.id)).toEqual(ids);
    expect(apply("city", DEFAULT_LISTS.city, { type: "delete", id: "UP" })).toMatchObject({ removed: "UP" });
  });
  it("an old name given to a new option means the new option", () => {
    const { options } = apply("city", edited.city, { type: "add", value: "Kundli" });
    expect(findOption({ ...edited, city: options }, "city", "Kundli")?.id).toBe("new-id");
    expect(options.find((o) => o.id === "Kundli")?.former).toBeUndefined();
    // And a name taken back is current, not former.
    const back = apply("city", edited.city, { type: "rename", id: "Kundli", value: "Kundli" }).options;
    expect(back.find((o) => o.id === "Kundli")?.former).toEqual(["Kundli NH-44"]);
  });
  it("refuses a bad name", () => {
    for (const value of ["", "delhi", " DELHI ", "a;b", "__x", "Not recorded", "added as customer", "x".repeat(61)])
      expect(refused("city", { type: "add", value })).toBeTruthy();
    expect(refused("city", { type: "rename", id: "UP", value: "delhi" })).toBeTruthy();
    // Only the capitals changed: the same option.
    expect(refused("city", { type: "rename", id: "Delhi", value: "DELHI" })).toBeNull();
    expect(refused("interestedIn", { type: "add", value: "Boat" })).toMatch(/Kitchens/);
  });
  it("lets a protected value only move", () => {
    for (const key of LIST_KEYS) for (const id of PROTECTED_VALUES[key]) {
      expect(refused(key, { type: "rename", id, value: "Z" })).toMatch(/used by the CRM/);
      expect(refused(key, { type: "hide", id, hidden: true })).toMatch(/used by the CRM/);
      expect(refused(key, { type: "delete", id })).toMatch(/used by the CRM/);
    }
  });
  it("keeps at least one option visible", () => {
    const one = [{ id: "1", value: "Door" }, { id: "2", value: "Gate", hidden: true }];
    expect(refused("projectType", { type: "hide", id: "1", hidden: true }, one)).toBeTruthy();
    expect(refused("projectType", { type: "delete", id: "1" }, one)).toBeTruthy();
    expect(refused("projectType", { type: "delete", id: "2" }, one)).toBeNull();
  });
  it("refuses an order that isn't the same options", () => {
    const ids = DEFAULT_LISTS.city.map((o) => o.id);
    for (const bad of [ids, ids.slice(1), [...ids, "x"], ids.map(() => ids[0])]) expect(refused("city", { type: "reorder", ids: bad })).toBeTruthy();
  });
  it("reads only actions it knows", () => {
    for (const bad of [null, {}, { type: "drop" }, { type: "add" }, { type: "hide", id: "a" }, { type: "reorder", ids: [1] }, { type: "delete", id: { $ne: 1 } }])
      expect(readListAction(bad)).toBeNull();
    expect(readListAction({ type: "add", value: "  New   Town " })).toEqual({ type: "add", value: "New Town" });
  });
});

describe("the reason counted as a fake lead", () => {
  const start = DEFAULT_LISTS.lostReason;
  const renamed = apply("lostReason", start, { type: "rename", id: "Fake Lead", value: "Not genuine" }).options;

  it("is still found after a rename, and after its old name is used again", () => {
    expect(fakeLeadOption(renamed)?.value).toBe("Not genuine");
    const again = apply("lostReason", renamed, { type: "add", value: "Fake Lead" }).options;
    expect(fakeLeadOption(again)?.value).toBe("Not genuine");
    expect(findOption({ ...DEFAULT_LISTS, lostReason: again }, "lostReason", "Fake Lead")?.id).toBe("new-id");
  });
  it("can be hidden but not deleted, whatever it is called", () => {
    expect(refused("lostReason", { type: "hide", id: "Fake Lead", hidden: true })).toBeNull();
    expect(refused("lostReason", { type: "delete", id: "Fake Lead" })).toMatch(/counted in Reports/);
    expect(refused("lostReason", { type: "delete", id: "Fake Lead" }, renamed)).toMatch(/"Not genuine" is counted/);
    expect(refused("lostReason", { type: "delete", id: "Competitor" })).toBeNull();
    expect(isCounted("source", start, "Fake Lead")).toBe(false);
  });
  it("is put back if a saved list lost it, and taken by name if it was added again", () => {
    const without = start.filter((o) => o.id !== "Fake Lead");
    expect(fakeLeadOption(readSavedList("lostReason", without)!)?.id).toBe("Fake Lead");
    const readded = readSavedList("lostReason", [...without, { id: "x1", value: "Fake Lead" }])!;
    expect(fakeLeadOption(readded)?.id).toBe("x1");
    expect(readded).toHaveLength(start.length);
    expect(readSavedList("lostReason", renamed)).toHaveLength(start.length);
  });
});
