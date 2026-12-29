import { api, check, makeUser, mobile, readXlsx, RUN, runChecks, signIn } from "./verifyHarness";

/**
 * Part A end to end, against a RUNNING local server on carolcrm_dev: the new
 * lead and customer fields, the Won/Lost rules on every path, WhatsApp
 * logging, filters, export and import.
 *
 *   npx tsx scripts/verify-phase2-leads.ts
 *
 * A successful conversion is not exercised here: it notifies every admin,
 * including any copied real account. tests/convertRoute.test.ts covers it.
 */
void runChecks("verify phase 2, leads (writes ZZ TEST data, cleans up by id)", async (created) => {
  const { Lead } = await import("@/models/Lead");
  const { Customer } = await import("@/models/Customer");
  const { User } = await import("@/models/User");
  created.leads = [];
  created.customers = [];

  const [exec, other, viewer] = await Promise.all([
    makeUser(created, "exec", "sales_executive", ["leads.create", "customers.create"]),
    makeUser(created, "other", "sales_executive", ["leads.create", "customers.create"]),
    makeUser(created, "viewer", "manager", ["leads.view_all", "customers.view_all"]),
  ]);
  const [sExec, sOther, sViewer] = await Promise.all([exec, other, viewer].map((u) => signIn(u.email)));

  const site = {
    address: "House 21, near the park", sector: "Others", sectorOther: "Kakroi Road", city: "Other", cityOther: "Jind",
    architect: "Asha", referredBy: "Ravi", quotationValue: "4,00,000", enquiryDate: "2026-11-05",
  };
  const base = () => ({ name: `ZZ TEST lead ${RUN}`, phone: mobile(), source: "BNI", ...site });
  const make = async () => {
    const r = await api(sExec, "POST", "/api/leads", base());
    if (r.body.lead) created.leads.push(r.body.lead._id);
    return r;
  };

  console.log("1. New fields");
  const a = await make();
  const id = a.body.lead?._id as string;
  check("a lead is created with every new field", a.status === 201 && a.body.lead.quotationValue === 400000 && a.body.lead.cityOther === "Jind" && a.body.lead.enquiryDate?.startsWith("2026-11-05"), a.body);
  for (const [bad, why] of [[{ city: "Atlantis" }, "unknown city"], [{ quotationValue: "-1" }, "negative amount"], [{ enquiryDate: "2099-01-01" }, "future enquiry date"]] as const) {
    const r = await api(sExec, "POST", "/api/leads", { ...base(), ...bad });
    if (r.body.lead) created.leads.push(r.body.lead._id);
    check(`refused with a reason: ${why}`, r.status === 400 && typeof r.body.error === "string", r);
  }
  const patch = (body: object, s = sExec, lead = id) => api(s, "PATCH", `/api/leads/${lead}`, body);
  const p1 = await patch({ city: "Delhi", quotationValue: 450000 });
  check("changing city clears the typed name; amount changes are logged", p1.body.lead?.cityOther === undefined && p1.body.lead?.activityLog.some((x: { text: string }) => x.text === "Quotation value changed from ₹4,00,000 to ₹4,50,000"), p1.body.lead?.activityLog);
  check("…and nothing else moved", p1.body.lead?.sectorOther === "Kakroi Road" && p1.body.lead?.address === site.address);

  console.log("2. Won and Lost rules");
  for (const stage of ["In Designing", "Negotiation", "On Hold"]) check(`stage ${stage} can be set`, (await patch({ stage })).status === 200);
  check("Lost without a reason refused", (await patch({ stage: "Lost" })).status === 400);
  check("Lost + Other without a note refused", (await patch({ stage: "Lost", lostReason: "Other" })).status === 400);
  check("Won without a deal value refused", (await patch({ stage: "Won" })).status === 400);
  const still = await Lead.findById(id, "stage").lean();
  check("…and the stage did not move", still?.stage === "On Hold", still);
  const lost = await patch({ stage: "Lost", lostReason: "Other", lostNote: "Moved abroad" });
  check("Lost with a reason and note", lost.status === 200 && lost.body.lead.lostReason === "Other" && lost.body.lead.lostAt, lost.body);
  check("a reason can't be blanked while Lost", (await patch({ lostReason: "" })).status === 400);
  await patch({ stage: "Negotiation" });
  check("losing it again needs a fresh reason", (await patch({ stage: "Lost" })).status === 400);
  check("convert without a deal value refused", (await api(sExec, "POST", `/api/leads/${id}/convert`)).status === 400);
  check("…leaving no customer behind", (await Customer.countDocuments({ convertedFromLead: id })) === 0);

  console.log("3. Old records with none of the new fields");
  const old = async (stage: string) => {
    const now = new Date();
    const { insertedId } = await Lead.collection.insertOne({ name: `ZZ TEST old ${stage} ${RUN}`, phone: mobile(), source: "Website", stage, owner: exec._id, createdBy: exec._id, activityLog: [], createdAt: now, updatedAt: now } as never);
    created.leads.push(String(insertedId));
    return String(insertedId);
  };
  const [oldLost, oldWon] = [await old("Lost"), await old("Won")];
  check("an old Lost lead still accepts an edit", (await patch({ email: "zz@example.test", stage: "Lost", lostReason: "", lostNote: "" }, sExec, oldLost)).status === 200);
  check("an old Won lead still accepts an edit", (await patch({ email: "zz@example.test", stage: "Won", finalDealValue: "" }, sExec, oldWon)).status === 200);
  const rawOld = await Lead.collection.findOne({ _id: (await Lead.findById(oldLost))!._id });
  check("…and no enquiry date is invented for it", !rawOld?.enquiryDate, rawOld?.enquiryDate);

  console.log("4. Bulk");
  const b = await make();
  const bid = b.body.lead._id as string;
  const bulk = (operation: object, s = sExec, ids = [id, bid]) => api(s, "POST", "/api/leads/bulk-update", { ids, operation });
  check("bulk Lost without a reason refused", (await bulk({ type: "stage", stage: "Lost" })).status === 400);
  await patch({ finalDealValue: 300000 });
  const bw = await bulk({ type: "stage", stage: "Won" });
  check("bulk Won moves only leads that have a value", bw.body.changed === 1 && bw.body.needsValue === 1, bw.body);
  const bl = await bulk({ type: "stage", stage: "Lost", lostReason: "Competitor" }, sExec, [bid]);
  check("bulk Lost saves the reason", bl.body.changed === 1 && (await Lead.findById(bid, "lostReason").lean())?.lostReason === "Competitor", bl.body);

  console.log("5. Calls and WhatsApp");
  await api(sExec, "POST", `/api/leads/${id}/calls`, { outcome: "No answer" });
  check("an unanswered call is not contact", !(await Lead.findById(id, "lastContactedAt").lean())?.lastContactedAt);
  await api(sExec, "POST", `/api/leads/${id}/calls`, { outcome: "Connected" });
  const contacted = await Lead.findById(id, "lastContactedAt updatedAt").lean();
  check("a Connected call sets last contacted", contacted?.lastContactedAt);
  const w = await api(sExec, "POST", `/api/leads/${id}/whatsapp`);
  const afterW = await Lead.findById(id).lean();
  check("opening WhatsApp is recorded as opened, not sent", w.status === 200 && afterW?.activityLog.at(-1)?.text === "WhatsApp chat opened", afterW?.activityLog.at(-1));
  check("…without counting as contact or as an update", String(afterW?.updatedAt) === String(contacted?.updatedAt) && String(afterW?.lastContactedAt) === String(contacted?.lastContactedAt));
  const cust = await api(sExec, "POST", "/api/customers", { name: `ZZ TEST customer ${RUN}`, phone: mobile(), ...site, finalDealValue: 390000 });
  if (cust.body.customer) created.customers.push(cust.body.customer._id);
  const cid = cust.body.customer?._id;
  check("a customer takes the same fields", cust.status === 201 && cust.body.customer.finalDealValue === 390000 && cust.body.customer.sectorOther === "Kakroi Road", cust.body);
  check("…and WhatsApp is recorded there too", (await api(sExec, "POST", `/api/customers/${cid}/whatsapp`)).status === 200);
  const got = await api(sExec, "GET", `/api/customers/${cid}`);
  check("a deal value creates no project and no project value", got.body.customer?.totalProjectValue === 0, got.body);

  console.log("6. Permissions and own-records limits");
  check("signed out: refused", [401, 307].includes((await api(null, "POST", `/api/leads/${id}/whatsapp`)).status) && [401, 307].includes((await api(null, "PATCH", `/api/leads/${id}`, {})).status));
  check("another executive can't see, edit, log or convert it", (await Promise.all([api(sOther, "GET", `/api/leads/${id}`), patch({ city: "Delhi" }, sOther), api(sOther, "POST", `/api/leads/${id}/whatsapp`), api(sOther, "POST", `/api/leads/${id}/convert`, { finalDealValue: 5 }), api(sOther, "POST", `/api/customers/${cid}/whatsapp`)])).every((r) => r.status === 404));
  check("view_all without edit_any: can read, can't edit or log", (await api(sViewer, "GET", `/api/leads/${id}`)).status === 200 && (await patch({ stage: "Lost", lostReason: "Competitor" }, sViewer)).status === 403 && (await api(sViewer, "POST", `/api/leads/${id}/whatsapp`)).status === 403 && (await api(sViewer, "POST", `/api/customers/${cid}/whatsapp`)).status === 403);
  const bv = await bulk({ type: "stage", stage: "Lost", lostReason: "Competitor" }, sOther);
  check("bulk on someone else's leads changes nothing", bv.body.changed === 0 && bv.body.skipped === 2, bv.body);

  console.log("7. Filters");
  const list = async (query: string, s = sExec) => ((await api(s, "GET", `/api/leads?${query}`)).body.leads ?? []).map((l: { _id: string }) => l._id) as string[];
  check("by city and sector", (await list("city=Other&sector=Others")).includes(bid) && !(await list("city=Panipat")).length);
  check("by lost reason", JSON.stringify(await list("lostReason=Competitor")) === JSON.stringify([bid]));
  check("filters never widen scope", !(await list("lostReason=Competitor", sOther)).length);

  const patched = async (body: object, lead: string) => (await patch(body, sExec, lead)).status;
  const bare = await Lead.collection.insertOne({ name: "Name not recorded", phone: mobile(), stage: "Won", owner: exec._id, createdBy: exec._id, activityLog: [], interestedIn: [], tags: [], createdAt: new Date(), updatedAt: new Date() } as never);
  const bareId = String(bare.insertedId);
  created.leads.push(bareId);
  check("needs details: finds it even when Won, and only it", JSON.stringify(await list("needsDetails=1")) === JSON.stringify([bareId]));
  check("…never someone else's", !(await list("needsDetails=1", sOther)).includes(bareId));
  check("a lead without a source can still be edited", (await patched({ source: "", city: "Delhi" }, bareId)) === 200);
  check("completing it takes it off the list", (await patched({ source: "BNI", name: `ZZ TEST found ${RUN}` }, bareId)) === 200 && !(await list("needsDetails=1")).length);
  check("a source can't be removed again", (await patched({ source: "" }, bareId)) === 400);
  const noSource = await api(sExec, "POST", "/api/leads", { ...base(), source: "" });
  if (noSource.body.lead) created.leads.push(noSource.body.lead._id);
  check("a new lead still needs a source", noSource.status === 400 && noSource.body.error === "Choose a source.", noSource);

  console.log("8. Export, then import the same file");
  const file = await api(sExec, "GET", "/api/leads/export?format=xlsx&scope=all");
  const rows = await readXlsx(file.body);
  const mine = rows.find((r) => r["Lost Reason"] === "Competitor");
  check("export has the new columns", mine?.["City (Other)"] === "Jind" && mine?.["Quotation Value"] === 400000, mine);
  check("export covers own records only", rows.length === created.leads.length && !((await readXlsx((await api(sOther, "GET", "/api/leads/export?format=xlsx&scope=all")).body)).length), rows.length);
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(file.body as Buffer)]), "zz.xlsx");
  const preview = await api(sExec, "POST", "/api/leads/import/preview", form);
  const row = preview.body.rows?.find((r: { lostReason?: string }) => r.lostReason === "Competitor");
  check("the exported row reads back unchanged", row?.cityOther === "Jind" && row?.sectorOther === "Kakroi Road" && row?.quotationValue === 400000 && row?.enquiryDate === "2026-11-05", preview.body.errors);
  const rowsIn = [
    { ...row, name: `ZZ TEST import ${RUN}`, phone: mobile() },
    { row: 3, name: `ZZ TEST bad ${RUN}`, phone: mobile(), source: "Website", stage: "Won", interestedIn: [], isHot: false },
    { row: 4, name: `ZZ TEST bad ${RUN}`, phone: mobile(), source: "Website", stage: "Lost", interestedIn: [], isHot: false },
  ];
  const imp = await api(sExec, "POST", "/api/leads/import", { rows: rowsIn });
  const imported = await Lead.find({ createdBy: exec._id, _id: { $nin: created.leads } }).lean();
  created.leads.push(...imported.map((l) => String(l._id)));
  check("import keeps the rules when the preview is bypassed", imp.body.imported === 1 && imp.body.failures?.length === 2, imp.body);
  check("…and saves the new fields", imported[0]?.lostReason === "Competitor" && imported[0]?.cityOther === "Jind", imported[0]);
  check("no test user left out of the cleanup list", (await User.countDocuments({ name: new RegExp(`${RUN}$`) })) === created.users.length);
});
