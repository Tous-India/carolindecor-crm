import { describe, expect, it } from "vitest";
import { DEFAULT_LISTS } from "@/lib/lists";
import { planDeals, planLeads, readLeadRows, readPaymentRows } from "@/lib/trackerImport";
import { trackerWorkbook, utc, type FakeLead, type FakePayment } from "./trackerWorkbook";

const good: FakeLead = {
  Date: utc("2026-09-05"), Client: "ZZ TEST One", Mobile: 9000000001, "Enquiry Source": "Reference",
  "Lead User": "Asha", "Lead Status": "New",
};
const plan = (leads: FakeLead[], existing: Parameters<typeof planLeads>[1] = [], users: Parameters<typeof planLeads>[2] = []) =>
  planLeads(readLeadRows(trackerWorkbook(leads)), existing, users, DEFAULT_LISTS);
const problems = (over: FakeLead) => {
  const [p] = plan([{ ...good, ...over }]);
  expect(p.lead).toBeNull();
  expect(p.outcome).toBe("decide");
  return p.problems.join("; ");
};

describe("reading the leads tab", () => {
  it("finds tab and headers despite trailing spaces, and doesn't count formula rows", () => {
    expect(readLeadRows(trackerWorkbook([good, good])).map((r) => r.row)).toEqual([2, 3]);
  });
  it("stops when a column is missing", () => {
    const book = trackerWorkbook([good]);
    book.worksheets[1].getCell("M1").value = "Something else";
    expect(() => readLeadRows(book)).toThrow("missing: Lead Status");
  });
  it("keeps dates, S.No, both notes and the salesperson", () => {
    const [p] = plan([{
      ...good, Address: 1204, "Last Contacted": utc("2026-09-10"), "Next Follow-up Date": utc("2026-10-01"),
      Notes: "first", "Notes / Remarks": "second", "Product Name": "Kitchen", "Quotation Value": 350000,
    }]);
    expect(p).toMatchObject({ outcome: "create", problems: [] });
    expect(p.lead).toMatchObject({
      sheetKey: "9000000001:2026-09-05", sheetSerial: 1, sheetSalesperson: "Asha", phone: "9000000001",
      enquiryDate: "2026-09-05", lastContactedAt: "2026-09-10", nextFollowUpDate: "2026-10-01", address: "1204",
      source: "Referral", interestedIn: ["Kitchen (layout not decided)"], quotationValue: 350000, finalDealValue: null,
      notes: ["first", "second"], owner: null,
    });
  });
});

describe("never guesses", () => {
  it.each([
    [{ Mobile: 1234567890 }, "Not a valid Indian mobile number"],
    [{ Mobile: "98765 4321" }, "Not a valid Indian mobile number"],
    [{ "Lead Status": "" }, "No lead status"],
    [{ "Lead Status": "Contactd" }, 'Unknown Lead Status: "Contactd"'],
    [{ "Enquiry Source": "Online" }, 'Unknown Enquiry Source: "Online"'],
    [{ City: "Sonepat" }, 'Unknown City: "Sonepat"'],
    [{ "Product Name": "Almirah" }, 'Unknown Product Name: "Almirah"'],
    [{ Date: "" }, "No enquiry date"],
    [{ Date: "5 Sept" }, `Date can't be right: "5 Sept"`],
    [{ Date: utc("2099-01-01") }, "Date can't be right"],
    [{ "Lead Status": "Lost" }, "Choose why this lead was lost"],
    [{ "Lead Status": "Won" }, "Enter the final deal value"],
    [{ "Quotation Value": "3.5 lakh" }, "is not a number"],
  ])("%j", (over, message) => {
    expect(problems(over as FakeLead)).toContain(message);
  });
  it("lists every problem in a row, not just the first", () => {
    const [p] = plan([{ ...good, Mobile: 123, City: "Sonepat", "Lead Status": "" }]);
    expect(p.problems).toEqual(["Not a valid Indian mobile number", "No lead status", 'Unknown City: "Sonepat"']);
  });
  it("points out Others with no name", () => {
    expect(plan([{ ...good, "Sector / Society": "Others" }])[0].remarks.join()).toContain("Sector is Others");
  });
});

describe("blanks the owner has ruled on", () => {
  const one = (over: FakeLead) => plan([{ ...good, ...over }])[0];
  it("no status and no source: New, source empty", () => {
    const p = one({ "Lead Status": "", "Enquiry Source": "" });
    expect(p).toMatchObject({ outcome: "create", lead: { stage: "New", source: undefined, sheetSalesperson: "Asha" } });
    expect(p.remarks.join()).toMatch(/set to New.*left empty/);
  });
  it("Lost with no source stays Lost, source empty", () => {
    expect(one({ "Lead Status": "Lost", "Lost Reason": "Carpenter", "Enquiry Source": "" }))
      .toMatchObject({ outcome: "create", lead: { stage: "Lost", source: undefined, lostReason: "Carpenter" } });
  });
  it("no name: says so, and keeps the mobile", () => {
    expect(one({ Client: "" }).lead).toMatchObject({ name: "Name not recorded", phone: "9000000001" });
  });
  it("no mobile: ready, left unset, never blank or invented", () => {
    const p = one({ Mobile: "" });
    expect(p).toMatchObject({ outcome: "create", waitingFor: [], problems: [], lead: { sheetKey: "noMobile:zz test one:2026-09-05" } });
    expect(p.lead!.phone).toBeUndefined();
    expect(p.remarks).toContain("No mobile: left empty");
  });
  it("something typed that isn't a number still needs a decision", () => {
    expect(problems({ Mobile: "NA" })).toContain("Not a valid Indian mobile number");
  });
  it("every Won row is held, and says when its source is missing", () => {
    const won = { "Lead Status": "Won", "Final Deal Value": 5 };
    expect(one(won)).toMatchObject({ outcome: "held", waitingFor: ["Payments to be confirmed"], lead: null });
    expect(one({ ...won, "Enquiry Source": "" }).waitingFor).toContain("Enquiry source");
    expect(one({ ...won, Mobile: "" })).toMatchObject({ outcome: "held", lead: null, waitingFor: ["Payments to be confirmed", "Mobile missing"] });
  });
});

describe("salesperson", () => {
  const owner = (users: { id: string; name: string }[]) => plan([good], [], users)[0];
  it("assigns only an exact, single match", () => {
    expect(owner([{ id: "1", name: "asha " }]).lead?.owner).toBe("1");
    expect(owner([{ id: "1", name: "Asha" }, { id: "2", name: "Asha" }]).lead?.owner).toBeNull();
  });
  it("shows a near match without assigning it", () => {
    const p = owner([{ id: "1", name: "Asha Verma" }]);
    expect(p.lead).toMatchObject({ owner: null, sheetSalesperson: "Asha" });
    expect(p.remarks.join()).toContain("may be Asha Verma");
  });
});

describe("duplicates and repeat runs", () => {
  it("lists both rows that share a mobile, however it is typed", () => {
    const both = plan([good, { ...good, Mobile: "+91 90000 00001", Date: utc("2026-09-06") }]);
    expect(both.map((p) => p.problems)).toEqual([["Same mobile as sheet row 3"], ["Same mobile as sheet row 2"]]);
  });
  it("lists a mobile the CRM already has", () => {
    const [p] = plan([good], [{ kind: "customer", phoneNormalized: "9000000001" }]);
    expect(p).toMatchObject({ outcome: "decide", problems: ["Mobile already belongs to a customer in the CRM"] });
  });
  it("finds that mobile on an old record that only has the number as typed", () => {
    const [p] = plan([good], [{ kind: "lead", phone: "+91 90000-00001" }]);
    expect(p.problems).toEqual(["Mobile already belongs to a lead in the CRM"]);
  });
  it("recognises an imported row after the sheet is reordered or the CRM number is corrected", () => {
    const existing = [{ kind: "lead" as const, phoneNormalized: "9111111111", sheetKey: "9000000001:2026-09-05" }];
    const rows = plan([{ ...good, Mobile: 9000000002 }, good], existing);
    expect(rows.map((p) => p.outcome)).toEqual(["create", "already imported"]);
  });
});

describe("rows without a mobile", () => {
  const none = { ...good, Mobile: "" };
  const saved = (rows: ReturnType<typeof plan>) => rows.map((p) => ({ kind: "lead" as const, sheetKey: p.lead!.sheetKey }));

  it("are never duplicates of each other, even with the same name and day", () => {
    const rows = plan([none, none, { ...none, Client: "" }, { ...none, Client: "" }]);
    expect(rows.map((p) => [p.outcome, p.problems])).toEqual(Array(4).fill(["create", []]));
    expect(new Set(rows.map((p) => p.lead!.sheetKey)).size).toBe(4);
  });
  it("don't match a CRM record that has no mobile either", () => {
    expect(plan([none], [{ kind: "lead" }, { kind: "lead", phone: "", phoneNormalized: "" }])[0].outcome).toBe("create");
  });
  it("are recognised on a second run, in any order", () => {
    const sheet = [none, { ...none, Client: "ZZ TEST Two" }, none];
    const existing = saved(plan(sheet));
    expect(plan([sheet[1], sheet[2], sheet[0]], existing).every((p) => p.outcome === "already imported")).toBe(true);
  });
  it("ask when the sheet gains the mobile after the import", () => {
    expect(plan([good], saved(plan([none])))[0]).toMatchObject({
      outcome: "decide", problems: ["May be a lead already imported without its mobile"],
    });
  });
});

describe("won deals", () => {
  const won = (n: number, over: FakeLead = {}): FakeLead => ({
    ...good, Client: `ZZ TEST ${n}`, Mobile: 9000000000 + n, "Lead Status": "Won", "Final Deal Value": 100000.1 * n, ...over,
  });
  const pay = (n: number, booking?: FakePayment["booking"]): FakePayment => ({
    client: `ZZ TEST ${n}`, mobile: 9000000000 + n, deal: 100000.1 * n, booking,
  });
  const deals = (leads: FakeLead[], payments: FakePayment[]) => {
    const book = trackerWorkbook(leads, payments);
    return planDeals(readLeadRows(book), readPaymentRows(book), DEFAULT_LISTS);
  };

  it("adds up in paise and takes the won date from the first payment", () => {
    const r = deals(
      [won(1, { "Advance Received": "Yes" }), won(2)],
      [pay(1, [5000.1, utc("2026-09-15"), "Cash"]), pay(2)]
    );
    expect(r).toMatchObject({ dealTotal: 300000.3, receivedTotal: 5000.1, notShown: [] });
    expect(r.deals[0]).toMatchObject({ leadRow: 2, wonOn: "2026-09-15", warnings: [] });
    expect(r.deals[0].payments).toEqual([{ stage: "Booking", amount: 5000.1, date: "2026-09-15", mode: "Cash" }]);
    expect(r.deals[1]).toMatchObject({ received: 0, wonOn: null });
  });
  it("warns when the money sits beside a client whose own row says no advance", () => {
    const r = deals(
      [won(1), won(2, { "Advance Received": "Yes" })],
      [pay(1, [5000, utc("2026-09-15"), "Cash"]), pay(2)]
    );
    expect(r.deals[0].warnings.join()).toContain("doesn't say this client paid");
    expect(r.deals[1].warnings.join()).toContain("no money is shown here");
  });
  it("warns about a payment before the enquiry, a missing mode and more than the deal", () => {
    const r = deals([won(1, { "Advance Received": "Yes" })], [pay(1, [200000, utc("2026-09-01"), ""])]);
    const text = r.deals[0].warnings.join("; ");
    expect(text).toContain("before the enquiry");
    expect(text).toContain("has no mode");
    expect(text).toContain("More received than the deal value");
  });
  it("lists a Won lead the payments tab doesn't show", () => {
    expect(deals([won(1), won(2)], [pay(1)]).notShown).toEqual([3]);
  });
});
