import { describe, expect, it } from "vitest";
import { DEFAULT_LISTS } from "@/lib/lists";
import {
  indiaDay,
  overpaymentBy,
  parsePayment,
  parseStagePlan,
  samePayment,
  stageAmounts,
  summarisePayments,
  todayInIndia,
  totalReceived,
} from "@/lib/payments";
import { parseProjectFields, parseSpecs } from "@/lib/projectFields";
import { formatCurrency } from "@/lib/format";
import { DEFAULT_ROLE_PERMISSIONS } from "@/lib/permissions";

const STANDARD = [30, 40, 25, 5];
const today = new Date("2026-12-26T00:00:00Z");
const pay = (stage: string, amount: number, cancelledAt: Date | null = null) => ({ stage, amount, cancelledAt });
const paise = (n: number[]) => n.reduce((s, x) => s + Math.round(x * 100), 0);

describe("stage amounts", () => {
  it("splits a round contract 30/40/25/5", () => {
    expect(stageAmounts(390000, STANDARD)).toEqual([117000, 156000, 97500, 19500]);
  });
  it("always adds up exactly, never negative, for awkward amounts and splits", () => {
    const splits = [STANDARD, [33.33, 33.33, 33.34, 0], [50, 50, 0, 0], [0, 0, 0, 100], [12.5, 37.5, 45, 5]];
    const amounts = [0.01, 1, 2, 3, 7, 99.99, 101, 333333, 456789.37, 1279458, 999999999.99];
    for (const split of splits)
      for (const amount of amounts) {
        const got = stageAmounts(amount, split);
        expect(paise(got)).toBe(Math.round(amount * 100));
        expect(Math.min(...got)).toBeGreaterThanOrEqual(0);
      }
  });
  it("puts the rounding difference in the last stage", () => {
    expect(stageAmounts(101, STANDARD)).toEqual([30, 40, 25, 6]);
    expect(stageAmounts(2, STANDARD)).toEqual([0, 0, 0, 2]);
    expect(stageAmounts(1000.55, STANDARD)).toEqual([300, 400, 250, 50.55]);
  });
});

describe("summary", () => {
  const project = { amount: 100000 };
  it("starts with nothing", () => {
    const s = summarisePayments(project, [], today);
    expect(s).toMatchObject({ received: 0, balance: 100000, status: "Not Started" });
    expect(s.stages.map((x) => x.status)).toEqual(["Pending", "Pending", "Pending", "Pending"]);
    expect(s.nextDue).toMatchObject({ stage: "Booking", amount: 30000 });
  });
  it("adds several part payments to a stage", () => {
    const part = summarisePayments(project, [pay("Booking", 10000), pay("Booking", 5000.5)], today);
    expect(part.stages[0]).toMatchObject({ received: 15000.5, balance: 14999.5, status: "Partial" });
    expect(part.status).toBe("Partially Paid");
    const full = summarisePayments(project, [pay("Booking", 10000), pay("Booking", 20000)], today);
    expect(full.stages[0].status).toBe("Paid");
    expect(full.nextDue).toMatchObject({ stage: "Production", amount: 40000 });
  });
  it("ignores cancelled payments", () => {
    const list = [pay("Booking", 30000, today), pay("Booking", 100)];
    expect(totalReceived(list)).toBe(100);
    expect(summarisePayments(project, list, today)).toMatchObject({ received: 100, balance: 99900 });
    expect(summarisePayments(project, [pay("Booking", 30000, today)], today).status).toBe("Not Started");
  });
  it("keeps the stage balances adding up when one stage is overpaid", () => {
    const s = summarisePayments(project, [pay("Booking", 70000)], today);
    expect(s.stages[0]).toMatchObject({ balance: -40000, status: "Paid" });
    expect(s.stages.reduce((t, x) => t + x.balance, 0)).toBe(s.balance);
    expect(s.nextDue).toEqual({ stage: "Production", amount: 30000, dueDate: null, overdue: false });
  });
  it("is fully paid whichever stage the money went to, and chases nobody", () => {
    const plan = [["Booking", 30], ["Production", 40], ["Before Installation", 25], ["Handover", 5]].map(([stage, percent]) => ({
      stage, percent, dueDate: "2026-01-01",
    })) as never;
    const s = summarisePayments({ amount: 100000, stagePlan: plan }, [pay("Booking", 100000)], today);
    expect(s).toMatchObject({ status: "Fully Paid", balance: 0, nextDue: null, hasOverdue: false, overdueAmount: 0 });
    expect(s.stages.every((x) => x.status === "Paid")).toBe(true);
  });
  it("shows a contract cut below what was received as overpaid", () => {
    const s = summarisePayments({ amount: 50000 }, [pay("Booking", 60000)], today);
    expect(s).toMatchObject({ balance: -10000, status: "Fully Paid", nextDue: null });
  });
  it("is overdue only once the due day has passed", () => {
    const plan = (day: string) =>
      [["Booking", 30, day], ["Production", 40, null], ["Before Installation", 25, null], ["Handover", 5, null]].map(
        ([stage, percent, dueDate]) => ({ stage, percent, dueDate })
      ) as never;
    const on = (day: string, p: ReturnType<typeof pay>[] = []) =>
      summarisePayments({ amount: 100000, stagePlan: plan(day) }, p, today);
    expect(on("2026-12-26").stages[0].status).toBe("Pending");
    expect(on("2026-12-25").stages[0].status).toBe("Overdue");
    expect(on("2026-12-25", [pay("Booking", 1)])).toMatchObject({ hasOverdue: true, overdueAmount: 29999 });
    expect(on("2026-12-25", [pay("Booking", 30000)]).hasOverdue).toBe(false);
    // Paid under another stage: never asks for more than is owed.
    expect(on("2026-12-25", [pay("Production", 90000)]).overdueAmount).toBe(10000);
  });
});

describe("overpayment", () => {
  it("is the part above the balance", () => {
    expect(overpaymentBy(1000, 1000)).toBe(0);
    expect(overpaymentBy(1000, 1000.01)).toBe(0.01);
    expect(overpaymentBy(0, 5)).toBe(5);
    expect(overpaymentBy(-50, 5)).toBe(5);
    expect(overpaymentBy(0.3, 0.1 + 0.2)).toBe(0);
  });
});

describe("reading requests", () => {
  const plan = (percents: unknown[]) =>
    ["Booking", "Production", "Before Installation", "Handover"].map((stage, i) => ({ stage, percent: percents[i] }));
  it("needs percentages that total exactly 100", () => {
    expect(parseStagePlan(plan([33.33, 33.33, 33.34, 0])).ok).toBe(true);
    expect(parseStagePlan(plan(["30", "40", "25", "5"])).ok).toBe(true);
    for (const bad of [[30, 40, 25, 4], [30, 40, 25, 5.01], [110, -10, 0, 0], ["", 40, 25, 35], [33.333, 33.333, 33.334, 0]])
      expect(parseStagePlan(plan(bad)).ok).toBe(false);
    expect(parseStagePlan(plan([30, 40, 25, 5]).slice(0, 3)).ok).toBe(false);
  });
  const good = { stage: "Booking", amount: "70,000", receivedOn: "2026-12-01", mode: "UPI", reference: " R1 " };
  it("reads a payment", () => {
    const r = parsePayment(good, DEFAULT_LISTS);
    expect(r).toMatchObject({ ok: true, value: { amount: 70000, reference: "R1", note: "" } });
    if (r.ok) {
      expect(samePayment({ ...r.value }, r.value)).toBe(true);
      expect(samePayment({ ...r.value, amount: 1 }, r.value)).toBe(false);
    }
  });
  it("refuses a payment that is not one", () => {
    for (const bad of [{ amount: 0 }, { amount: -5 }, { amount: "" }, { amount: "1.005" }, { stage: "Deposit" }, { mode: "" }, { receivedOn: "" }, { receivedOn: "2099-01-01" }])
      expect(parsePayment({ ...good, ...bad }, DEFAULT_LISTS).ok).toBe(false);
  });
  it("assumes no specification, and needs a name for Other", () => {
    expect(parseSpecs([{ part: "Loft", option: "" }], DEFAULT_LISTS)).toEqual({ ok: true, value: [] });
    expect(parseSpecs([{ part: "Shelf", option: "Other" }], DEFAULT_LISTS).ok).toBe(false);
    expect(parseSpecs([{ part: "Shelf", option: "HDHMR" }, { part: "Base Box", option: "Other", other: "Ply" }], DEFAULT_LISTS)).toEqual({
      ok: true,
      value: [{ part: "Base Box", option: "Other", other: "Ply" }, { part: "Shelf", option: "HDHMR" }],
    });
  });
  it("returns only the project fields that were sent", () => {
    expect(parseProjectFields({ status: "Design" }, DEFAULT_LISTS)).toEqual({ ok: true, value: { status: "Design" } });
    expect(parseProjectFields({ amount: "" }, DEFAULT_LISTS).ok).toBe(false);
  });
});

it("uses the Indian calendar day, not the server's", () => {
  expect(todayInIndia(new Date("2026-03-31T18:29:00Z")).toISOString()).toBe("2026-03-31T00:00:00.000Z");
  expect(todayInIndia(new Date("2026-03-31T18:30:00Z")).toISOString()).toBe("2026-04-01T00:00:00.000Z");
  expect(indiaDay("2026-04-01T00:00:00Z").toISOString()).toBe("2026-04-01T00:00:00.000Z");
});

it("groups digits the Indian way", () => {
  expect([390000, 1000.5, -500, 0].map(formatCurrency)).toEqual(["₹3,90,000", "₹1,000.50", "-₹500", "₹0"]);
});

it("gives payments to Admin only for now", () => {
  for (const key of ["payments.view", "payments.manage"] as const) {
    expect(DEFAULT_ROLE_PERMISSIONS.admin).toContain(key);
    expect(DEFAULT_ROLE_PERMISSIONS.manager).not.toContain(key);
    expect(DEFAULT_ROLE_PERMISSIONS.sales_executive).not.toContain(key);
  }
});
