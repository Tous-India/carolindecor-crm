import { config } from "dotenv";

// Honour an already-exported MONGODB_URI instead of letting .env.local win.
config({ path: ".env.local", override: false });

import path from "node:path";
import ExcelJS from "exceljs";
import { connectAndAnnounce, printErrorSafely } from "./announceDb";
import { NAME_NOT_RECORDED } from "@/lib/constants";
import { readSavedLists } from "@/lib/lists";
import { maskPhone } from "@/lib/phone";
import { planDeals, planLeads, readLeadRows, readPaymentRows, type PlannedLead } from "@/lib/trackerImport";

/**
 * DRY RUN of moving the old tracking workbook into the CRM. There is no
 * import option: it reads the workbook, compares it with the database, and
 * writes a list for a person to check. The database is opened for reading.
 *
 * The workbook and the list hold customer details, so both must be outside
 * this repository. The screen shows counts and row numbers, not customers.
 *
 *   npx tsx scripts/import-tracker.ts --file "D:/CRM-Import/<workbook>.xlsx"
 *     [--out "<folder>"]         where the list goes; default: beside the workbook
 *     [--expect-rows=N] [--expect-deals=N] [--expect-received=N]
 */
function option(name: string) {
  const i = process.argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i < 0) return undefined;
  return process.argv[i].includes("=") ? process.argv[i].slice(name.length + 3) : process.argv[i + 1];
}

function outsideRepo(target: string, what: string) {
  const full = path.resolve(target);
  const inside = path.relative(process.cwd(), full);
  if (!inside.startsWith("..") && !path.isAbsolute(inside)) {
    throw new Error(`${what} must be outside the repository, because it holds customer details.`);
  }
  return full;
}

const count = (values: string[]) => {
  const by = new Map<string, number>();
  for (const v of values) by.set(v || "(blank)", (by.get(v || "(blank)") ?? 0) + 1);
  return [...by].sort((a, b) => b[1] - a[1]);
};
const needsDetails = (p: PlannedLead) => !!p.lead && (!p.lead.source || !p.lead.phone || p.lead.name === NAME_NOT_RECORDED);
const rupees = (n: number | null) => (n === null ? "" : `Rs ${n.toLocaleString("en-IN")}`);

async function main() {
  const file = option("file");
  if (!file) throw new Error('Say which workbook to read: --file "D:/CRM-Import/<workbook>.xlsx"');
  const source = outsideRepo(file, "The workbook");
  const out = outsideRepo(option("out") ?? path.dirname(source), "The list");

  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(source);
  const leadRows = readLeadRows(book);
  const paymentRows = readPaymentRows(book);

  const { conn, mongoose } = await connectAndAnnounce("tracking sheet import (DRY RUN, reads only)", { access: "read" });
  const people = { projection: { phoneNormalized: 1, sheetKey: 1, phone: 1 } };
  const [leads, customers, users, settings] = await Promise.all([
    conn.collection("leads").find({}, people).toArray(),
    conn.collection("customers").find({}, people).toArray(),
    conn.collection("users").find({ status: { $ne: "deactivated" } }, { projection: { name: 1 } }).toArray(),
    conn.collection<{ key: string; value?: unknown }>("settings").find({}).toArray(),
  ]);
  await mongoose.disconnect();
  const lists = readSavedLists(settings);

  const plan = planLeads(
    leadRows,
    [
      ...leads.map((r) => ({ ...r, kind: "lead" as const })),
      ...customers.map((r) => ({ ...r, kind: "customer" as const })),
    ],
    users.map((u) => ({ id: String(u._id), name: String(u.name ?? "") })),
    lists
  );
  const { deals, notShown, dealTotal, receivedTotal } = planDeals(leadRows, paymentRows, lists);
  for (const d of deals) if (!d.wonOn) plan.find((p) => p.row === d.leadRow && p.outcome === "held")?.waitingFor.push("Won date");

  // Totals
  const summary: [string, string | number][] = [
    ["Compared with database", conn.name],
    ["Lead rows found", plan.length],
    ["Ready to create", plan.filter((p) => p.outcome === "create").length],
    ["   of which need details", plan.filter(needsDetails).length],
    ["Held", plan.filter((p) => p.outcome === "held").length],
    ["Need your decision", plan.filter((p) => p.outcome === "decide").length],
    ["Already imported", plan.filter((p) => p.outcome === "already imported").length],
    ["Won deals total", rupees(dealTotal)],
    ["Received total", rupees(receivedTotal)],
  ];
  for (const [label, name, actual] of [
    ["Lead rows", "expect-rows", plan.length],
    ["Won deals total", "expect-deals", dealTotal],
    ["Received total", "expect-received", receivedTotal],
  ] as const) {
    const expected = option(name);
    if (expected === undefined) continue;
    const ok = Number(expected) === actual;
    summary.push([`${label} as expected (${expected})?`, ok ? "YES" : `NO, found ${actual}`]);
    if (!ok) process.exitCode = 1;
  }
  for (const [label, value] of summary) console.log(`${label.padEnd(46)} ${value}`);

  const groups = [
    ["Status", count(plan.map((p) => p.stage))],
    ["Source", count(plan.map((p) => p.source))],
    ["Salesperson", count(plan.map((p) => p.salesperson))],
    ["Waiting for", count(plan.flatMap((p) => p.waitingFor))],
    ["Problem", count(plan.flatMap((p) => p.problems))],
    ["Remark", count(plan.flatMap((p) => p.remarks))],
  ] as const;
  for (const [title, rows] of groups) {
    console.log(`\n${title}`);
    // Salespeople are staff names; they go in the list, not on the screen.
    if (title === "Salesperson") console.log(`  ${rows.length} different values, in the list`);
    else if (title === "Remark") console.log(`  ${rows.reduce((n, [, c]) => n + c, 0)} remarks, in the list`);
    else for (const [value, n] of rows) console.log(`  ${String(n).padStart(4)}  ${value}`);
  }
  console.log("\nRows held back");
  for (const p of plan) if (p.outcome === "held") console.log(`  row ${p.row}  ${maskPhone(p.phone)}  ${p.waitingFor.join("; ")}`);
  console.log("\nRows ready, with details missing");
  for (const p of plan) {
    if (p.lead && needsDetails(p)) {
      console.log(`  row ${p.row}  ${maskPhone(p.phone)}  stage ${p.lead.stage}, source ${p.lead.source ?? "empty"}${p.lead.name === NAME_NOT_RECORDED ? `, "${NAME_NOT_RECORDED}"` : ""}`);
    }
  }
  console.log("\nRows that need a decision");
  for (const p of plan) if (p.outcome === "decide") console.log(`  row ${p.row}  ${maskPhone(p.phone)}  ${p.problems.join("; ")}`);
  console.log("\nWon deals (client names are in the list)");
  for (const d of deals) {
    console.log(`  payments row ${d.row} → leads row ${d.leadRow ?? "?"}  ${maskPhone(d.mobile)}  deal ${rupees(d.dealValue)}  received ${rupees(d.received)}`);
    for (const w of d.warnings) console.log(`      ! ${w}`);
  }
  for (const row of notShown) console.log(`  leads row ${row} is Won but has no line on the payments tab`);

  // The list
  const list = new ExcelJS.Workbook();
  const tab = (name: string, headers: string[], rows: (string | number | null | undefined)[][], widths: number[]) => {
    const sheet = list.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    sheet.addRow(headers).font = { bold: true };
    for (const r of rows) sheet.addRow(r);
    widths.forEach((w, i) => (sheet.getColumn(i + 1).width = w));
    sheet.eachRow((r) => (r.alignment = { wrapText: true, vertical: "top" }));
  };
  tab("Summary", ["What", "Result"], [
    ...summary,
    ...groups.slice(0, 3).flatMap(([title, rows]) => rows.map(([v, n]): [string, number] => [`${title}: ${v}`, n])),
  ], [48, 30]);
  tab(
    "Payments to confirm",
    ["Client (as the sheet shows now)", "Mobile", "Deal value", "Stage", "Amount", "Date received", "Mode", "Leads tab: advance received", "Leads tab: payment mode", "Won date", "Check", "Right client? (yes / no)"],
    deals.flatMap((d) =>
      (d.payments.length ? d.payments : [null]).map((x) => [
        d.client, d.mobile, d.dealValue, x?.stage ?? "No payment", x?.amount, x?.date, x?.mode,
        d.advance || "(blank)", d.advanceMode || "(blank)", d.wonOn ?? "Please give the date", d.warnings.join("\n"), "",
      ])
    ),
    [30, 14, 14, 18, 12, 14, 18, 16, 18, 18, 50, 16]
  );
  const columns = ["Sheet row", "S.No", "Client", "Mobile", "Status", "Source", "Salesperson in sheet"];
  const start = (p: (typeof plan)[number]) => [p.row, p.serial, p.name, p.phone, p.stage, p.source, p.salesperson];
  const widths = [10, 8, 28, 14, 16, 20, 20];
  tab("Need a decision", [...columns, "Problem", "Remarks", "Your decision"],
    plan.filter((p) => p.outcome === "decide").map((p) => [...start(p), p.problems.join("\n"), p.remarks.join("\n"), ""]),
    [...widths, 44, 44, 24]);
  tab("Held", [...columns, "Waiting for", "Remarks", "Your answer"],
    plan.filter((p) => p.outcome === "held").map((p) => [...start(p), p.waitingFor.join("\n"), p.remarks.join("\n"), ""]),
    [...widths, 30, 44, 24]);
  tab("Ready", [...columns, "Stage in CRM", "Source in CRM", "Enquiry date", "Last contacted", "Next follow-up", "Sector", "City", "Address", "Architect", "Referred by", "Interested in", "Quotation", "Deal value", "Lost reason", "Notes", "Remarks"],
    plan.filter((p) => p.lead).map((p) => {
      const l = p.lead!;
      return [...start(p), l.stage, l.source ?? "(empty)", l.enquiryDate, l.lastContactedAt, l.nextFollowUpDate, l.sector, l.city, l.address, l.architect, l.referredBy, l.interestedIn.join("; "), l.quotationValue, l.finalDealValue, l.lostReason, l.notes.join("\n"), p.remarks.join("\n")];
    }),
    [...widths, 16, 20, 14, 14, 14, 20, 12, 28, 18, 18, 28, 12, 12, 18, 44, 44]);

  const target = path.join(out, `import-check-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "")}.xlsx`);
  await list.xlsx.writeFile(target);
  console.log(`\nFull list: ${target}\nNothing was imported.`);
}

main().catch((err) => {
  printErrorSafely(err);
  process.exit(1);
});
