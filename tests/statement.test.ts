import { describe, expect, it, vi } from "vitest";
import { DEFAULT_BUSINESS } from "@/lib/businessSettings";
import { summarisePayments } from "@/lib/payments";
import { buildStatement, statementFilename, statementMessage } from "@/lib/statement";
import { renderStatement } from "@/lib/statementPdf";

const { company } = DEFAULT_BUSINESS;
const today = new Date("2026-12-26T00:00:00Z");
const customer = { name: "Asha Verma", phone: "9876543210", address: "House 21", sector: "Others", sectorOther: "Kakroi Road", city: "Sonipat" };
const project = { type: "Modular Kitchen", scope: "L-shaped", material: null, specs: [{ part: "Loft", option: "Other", other: "Marine ply" }, { part: "Base Box", option: "Boilo" }] };
const summary = (paid: number, amount = 390000) => summarisePayments({ amount }, [{ stage: "Booking", amount: paid }], today);

describe("payment statement", () => {
  it("carries the client, this project's own specs and the figures", () => {
    const s = buildStatement(project, customer, summary(70000), today, company);
    expect(s.date).toBe("26/12/2026");
    expect(s.client[2][1]).toBe("House 21, Kakroi Road, Sonipat");
    expect(s.specs).toEqual([["Base Box", "Boilo"], ["Loft", "Marine ply"]]);
    expect(s.totals.map((t) => t[1])).toEqual(["₹3,90,000", "₹70,000", "₹3,20,000"]);
    expect(s.stages[0]).toEqual(["Booking", "30%", "₹1,17,000", "₹70,000", "₹47,000", "Partial"]);
    expect(s.total).toEqual(["Total", "100%", "₹3,90,000", "₹70,000", "₹3,20,000", "Partially Paid"]);
    expect(s.nextDue).toBe("₹47,000 for Booking");
  });
  it("assumes nothing when no specification was chosen", () => {
    expect(buildStatement({ type: "Wardrobe" }, { name: "A", phone: "1" }, summary(0), today, company).specs).toEqual([]);
  });
  it("words an overpayment as money paid in advance", () => {
    const s = buildStatement(project, customer, summary(400000), today, company);
    expect(s.totals[2]).toEqual(["Paid in advance", "₹10,000"]);
    expect(s.nextDue).toMatch(/^Nothing due/);
    expect(statementMessage(project, customer, summary(400000), company)).toContain("Paid in advance: ₹10,000");
  });
  it("writes a short WhatsApp summary with no link in it", () => {
    const text = statementMessage(project, customer, summary(70000), company);
    expect(text).toContain("Balance: ₹3,20,000");
    expect(text).not.toMatch(/http|www/);
  });
  it("makes a file name any system accepts", () => {
    expect(statementFilename('A/B "x"\r\n', today, company)).toBe("Carol-InDecor-statement-A-B-x-2026-12-26.pdf");
    expect(statementFilename("आशा", today, company)).toBe("Carol-InDecor-statement-2026-12-26.pdf");
  });
  it("carries the logo, and is still made without one that is missing or broken", async () => {
    const data = buildStatement(project, customer, summary(70000), today, company);
    const hasImage = (pdf: Buffer) => pdf.includes("/Subtype /Image");
    expect(hasImage(await renderStatement(data))).toBe(true);
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const bad of [() => Promise.reject(new Error("ENOENT")), async () => Buffer.from("not a png"), async () => Buffer.alloc(0)]) {
      const pdf = await renderStatement(data, bad);
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
      expect(pdf.length).toBeGreaterThan(5000);
      expect(hasImage(pdf)).toBe(false);
    }
    quiet.mockRestore();
  }, 30000);
  it("renders a PDF, long names and Hindi included", async () => {
    const long = { ...customer, name: `${"Venkatanarasimharajuvaripeta ".repeat(6)}आशा वर्मा`, address: "Flat 1204, Tower B, ".repeat(25) };
    const pdf = await renderStatement(buildStatement({ ...project, scope: "X".repeat(500) }, long, summary(70000), today, company));
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(5000);
  }, 20000);
});
