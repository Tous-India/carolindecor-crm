import { readLeadRows, planLeads, type ExistingRecord } from "@/lib/trackerImport";
import { trackerWorkbook, utc, type FakeLead } from "../tests/trackerWorkbook";
import { check, mobile, RUN, runChecks } from "./verifyHarness";

/**
 * The tracking sheet plan against the real schema on carolcrm_dev, using an
 * invented workbook: planned leads save as planned, and planning the same
 * workbook again creates nothing.
 *
 *   npx tsx scripts/verify-phase2-import.ts
 */
void runChecks("verify phase 2, tracking sheet (writes ZZ TEST data, cleans up by id)", async (created) => {
  const { Lead } = await import("@/models/Lead");
  const { Types } = await import("mongoose");
  created.leads = [];

  const row = (n: number, over: FakeLead = {}): FakeLead => ({
    Date: utc(`2026-09-0${n}`), Client: `ZZ TEST sheet ${n} ${RUN}`, Mobile: Number(mobile()),
    "Enquiry Source": "BNI", "Lead User": "ZZ TEST nobody", "Lead Status": "New", ...over,
  });
  const sheet = [
    row(1, { City: "Sonipat", Notes: "Call back" }),
    row(2, { "Lead Status": "Lost", "Lost Reason": "Carpenter" }),
    row(3, { "Lead Status": "" }),
    row(4, { Client: "", "Lead Status": "", "Enquiry Source": "" }),
  ];
  const rows = readLeadRows(trackerWorkbook(sheet));
  // Only this run's numbers: what else is in the database can't matter.
  const phones = sheet.map((r) => String(r.Mobile));
  const existing = async (): Promise<ExistingRecord[]> =>
    (await Lead.find({ phoneNormalized: { $in: phones } }, "phoneNormalized sheetKey").lean()).map((l) => ({ kind: "lead", ...l }));

  const first = planLeads(rows, await existing(), []);
  check("first run: three to create, one to decide", first.map((p) => p.outcome).join() === "create,create,decide,create", first);

  const by = new Types.ObjectId();
  const save = async (lead: NonNullable<(typeof first)[number]["lead"]>) => {
    const { notes, ...fields } = lead;
    const doc = new Lead({
      ...fields,
      createdBy: by,
      activityLog: notes.map((text) => ({ type: "note", text, date: new Date(), by })),
    } as never);
    await doc.save();
    created.leads.push(String(doc._id));
    return doc;
  };
  for (const p of first) if (p.lead) await save(p.lead);

  const saved = await Lead.findById(created.leads[0]).lean();
  check(
    "date, S.No, salesperson and unassigned owner are kept",
    saved?.enquiryDate?.toISOString() === "2026-09-01T00:00:00.000Z" && saved.sheetSerial === 1 &&
      saved.sheetSalesperson === "ZZ TEST nobody" && saved.owner === null && saved.activityLog[0]?.text === "Call back",
    saved
  );

  const blank = await Lead.findById(created.leads[2]).lean();
  check("no name and no source saves as ruled", blank?.name === "Name not recorded" && blank.source === undefined && blank.stage === "New", blank);

  const again = planLeads(rows, await existing(), []);
  check("second run creates nothing", again.map((p) => p.outcome).join() === "already imported,already imported,decide,already imported", again);

  await Lead.init();
  const refused = await save(first[0].lead!).then(() => null, (e: { code?: number }) => e.code);
  check("the database itself refuses the same row twice", refused === 11000, refused);

  // Every ordinary lead has no key, and must not collide on that.
  for (const n of [1, 2]) {
    const plain = await Lead.create({ name: `ZZ TEST plain ${n} ${RUN}`, phone: mobile(), source: "BNI", createdBy: by });
    created.leads.push(String(plain._id));
  }
  check("leads without a key still save side by side", created.leads.length === 5);
});
