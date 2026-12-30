import { describe, expect, it } from "vitest";
import { callNotes, callText, isManualEntry, lastContactAfter, parseCallMinutes } from "@/lib/activityEntries";
import { stageChangeText } from "@/lib/leadStage";
import { MESSAGE_NOT_SENT_TEXT, MESSAGE_SENT_TEXT } from "@/lib/messageSent";
import { moneyChangeNotes } from "@/lib/recordFields";
import { MARKED_SPAM_TEXT, notSpamText } from "@/lib/spamFilter";
import { WHATSAPP_OPENED_TEXT } from "@/lib/whatsapp";

const note = (text: string, manual?: boolean) => isManualEntry({ type: "note", text, manual });

describe("which entries may be changed", () => {
  it("nothing the CRM writes itself", () => {
    const automatic = [
      stageChangeText("New", "Contacted"),
      "Owner changed from Unassigned to Asha", "Owner changed from someone to someone",
      ...moneyChangeNotes({}, { quotationValue: 5, finalDealValue: 6 }),
      "Lost reason: Other — moved", "Marked as hot", "Unmarked as hot",
      "Follow-up date changed from none to 01/01/2027", "Follow-up date changed from 01/01/2027 to none",
      MARKED_SPAM_TEXT, "Marked as spam during the existing-spam review (link in the enquiry)",
      notSpamText([]), notSpamText(["manual"]), MESSAGE_SENT_TEXT, MESSAGE_NOT_SENT_TEXT, WHATSAPP_OPENED_TEXT,
      "Converted to Customer", "Converted from lead: Asha", "Created by import from a spreadsheet (row 4).",
      "Enquiry from the website contact form.\nMessage: hello",
    ];
    expect(automatic.filter((t) => note(t))).toEqual([]);
    expect(isManualEntry({ type: "stage_change", text: "anything", manual: true })).toBe(false);
  });
  it("every call and typed note, marked or older", () => {
    expect(isManualEntry({ type: "call", text: "Connected" })).toBe(true);
    expect(note("Asked for a price")).toBe(true);
    expect(note("Marked as hot by the client himself")).toBe(true);
    // Typed since the mark exists: what it says no longer matters.
    expect(note("Lost reason: none yet", true)).toBe(true);
  });
});

describe("a call's text", () => {
  it("goes together and comes apart", () => {
    for (const [minutes, notes] of [[5, "Price — asked"], [null, "3 min talk"], [0, ""], [null, ""]] as const)
      expect(callNotes({ text: callText("No answer", minutes, notes), outcome: "No answer" })).toBe(notes);
    expect(callText("Connected", 5, "x")).toBe("Connected · 5 min — x");
  });
  it("reads minutes", () => {
    expect(["", null, "5", 4.6].map(parseCallMinutes)).toEqual([null, null, 5, 5]);
    expect(["x", -1, 1441].map(parseCallMinutes)).toEqual([undefined, undefined, undefined]);
  });
});

describe("last contacted after a call is changed", () => {
  const at = (day: number, ms = 0) => new Date(Date.UTC(2026, 11, day) + ms);
  const call = (day: number, outcome = "Connected") => ({ type: "call", outcome, date: at(day) });
  it("goes back to the latest call that still counts", () => {
    expect(lastContactAfter(at(20, 9), call(20), null, [call(3), call(9), call(12, "Busy")])).toEqual(at(9));
    expect(lastContactAfter(at(20, 9), call(20), call(20, "Busy"), [])).toBeNull();
  });
  it("leaves alone a date this call didn't set", () => {
    expect(lastContactAfter(at(22), call(20), null, [])).toBeUndefined();
    expect(lastContactAfter(at(20), call(20, "Busy"), null, [])).toBeUndefined();
    expect(lastContactAfter(at(22), call(20, "Busy"), call(20), [])).toBeUndefined();
  });
  it("counts a call corrected to Connected", () => {
    expect(lastContactAfter(null, call(20, "Busy"), call(20), [])).toEqual(at(20));
  });
});
