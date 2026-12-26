import { describe, expect, it } from "vitest";
import { countProblems, dependencyProblems, formatList, formatRow, linkedRecordId, parseList } from "../scripts/cleanupRules";

const A = "a".repeat(24);
const B = "b".repeat(24);
const FP = "0123456789abcdef";
const row = (collection: string, id = A) => `${collection} | ${id} | ${FP} | 2026-12-26T06:00Z | x`;
const file = (rows: string[]) => formatList({ database: "carolcrm", listedAt: new Date("2026-12-26T06:00:00Z"), counts: { leads: 2 }, rows });

describe("the list file", () => {
  it("round-trips, and is not approved until a person says so", () => {
    const text = file([formatRow({ collection: "leads", id: A, fingerprint: FP, created: "2026-12-26", about: "ZZ | TEST\nname" })]);
    const list = parseList(text);
    expect(list).toMatchObject({ database: "carolcrm", counts: { leads: 2 }, approved: false, rows: [{ collection: "leads", id: A, fingerprint: FP }] });
    expect(parseList("\uFEFF" + text.replace("approved: NO", "approved: yes").replace(/\n/g, "\r\n")).approved).toBe(true);
  });

  it("keeps a record whose line is removed or commented out", () => {
    expect(parseList(file([`# ${row("leads")}`, row("leads", B)])).rows.map((r) => r.id)).toEqual([B]);
  });

  it("refuses protected collections, wildcards, short ids and repeats", () => {
    for (const bad of [row("users"), row("rolepermissions"), row("_meta"), row("leads", "*"), row("leads", "abc"), "leads", "*"]) {
      expect(() => parseList(file([bad]))).toThrow();
    }
    expect(() => parseList(file([row("leads"), row("leads")]))).toThrow(/twice/);
    expect(() => parseList(row("leads"))).toThrow();
  });
});

describe("linkedRecordId", () => {
  it("finds the record, and nothing in links that name none", () => {
    expect(linkedRecordId(`/leads?lead=${A}`)).toBe(A);
    expect(linkedRecordId(`/leads/followups?lead=${A}`)).toBe(A);
    expect(linkedRecordId(`/customers?customer=${B}`)).toBe(B);
    for (const none of ["/leads", "/customers", "/leads?owner=unassigned", "/settings?tab=password", `/team?lead=${A}`, null]) {
      expect(linkedRecordId(none)).toBeNull();
    }
  });
});

describe("countProblems", () => {
  const base = { leads: 5, customers: 2, notifications: 9, auditlogs: 1, users: 1, _meta: 1 };
  it("accepts new enquiries and their notifications", () => {
    expect(countProblems(base, { ...base, leads: 7, notifications: 11 })).toEqual([]);
  });
  it("stops on anything gone, or anything else added", () => {
    expect(countProblems(base, { ...base, leads: 4 })).toHaveLength(1);
    expect(countProblems(base, { ...base, customers: 3 })).toHaveLength(1);
    expect(countProblems(base, { ...base, users: 2 })).toHaveLength(1);
    expect(countProblems(base, { ...base, extra: 1 })).toHaveLength(1);
  });
});

describe("dependencyProblems", () => {
  const input = {
    leads: new Set([A]), customers: new Set([B]), projects: new Set<string>(), servicerequests: new Set<string>(),
    allCustomers: [{ id: B, convertedFromLead: A }], allProjects: [], allServiceRequests: [],
  };
  it("is happy when everything connected is listed", () => expect(dependencyProblems(input)).toEqual([]));
  it("stops when a kept record would point at a deleted one", () => {
    expect(dependencyProblems({ ...input, customers: new Set() })).toHaveLength(1);
    expect(dependencyProblems({ ...input, allProjects: [{ id: "p", customer: B }], allServiceRequests: [{ id: "s", customer: B }] })).toHaveLength(2);
  });
});
