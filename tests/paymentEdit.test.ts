import { expect, it } from "vitest";
import { paymentChanges } from "@/lib/payments";

const saved = { stage: "Booking" as const, amount: 70000, receivedOn: new Date("2026-12-01"), mode: "UPI", reference: "R1", note: "" };

it("says what an edit changed, old and new", () => {
  expect(paymentChanges(saved, { ...saved })).toEqual([]);
  expect(paymentChanges({ ...saved, reference: null }, { ...saved, reference: "" })).toEqual([]);
  expect(
    paymentChanges(saved, { stage: "Production", amount: 75000.5, receivedOn: new Date("2026-12-02"), mode: "Cash", reference: "", note: "late" })
  ).toEqual([
    "Stage changed from Booking to Production",
    "Amount changed from ₹70,000 to ₹75,000.5",
    "Date received changed from 1 Dec 2026 to 2 Dec 2026",
    "Mode changed from UPI to Cash",
    'Reference changed from "R1" to blank',
    'Note changed from blank to "late"',
  ]);
});
