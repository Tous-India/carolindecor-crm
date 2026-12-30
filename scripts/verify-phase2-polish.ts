import { api, check, makeUser, mobile, readXlsx, RUN, runChecks, signIn } from "./verifyHarness";

/**
 * Message sent, shared mobiles, the enquiry date filter, Export selected and
 * the new bulk actions, end to end against a RUNNING local server on
 * carolcrm_dev.
 *
 *   npx tsx scripts/verify-phase2-polish.ts
 *
 * Restoring an unowned website enquiry from spam notifies every admin,
 * including any copied real account, so it is never done here:
 * tests/polish.test.ts covers it.
 */
void runChecks("verify phase 2, polish (writes ZZ TEST data, cleans up by id)", async (created) => {
  const { Lead } = await import("@/models/Lead");
  const { Customer } = await import("@/models/Customer");
  created.leads = [];
  created.customers = [];

  const [exec, other, viewer] = await Promise.all([
    makeUser(created, "exec", "sales_executive", ["leads.create", "customers.create"]),
    makeUser(created, "other", "sales_executive", ["leads.create", "customers.create"]),
    makeUser(created, "viewer", "manager", ["leads.view_all", "customers.view_all"]),
  ]);
  const [sExec, sOther, sViewer] = await Promise.all([exec, other, viewer].map((u) => signIn(u.email)));

  const now = new Date();
  const raw = async (tag: string, x: object = {}) => {
    const { insertedId } = await Lead.collection.insertOne({
      name: `ZZ TEST ${tag} ${RUN}`, source: "BNI", stage: "New", owner: exec._id, createdBy: exec._id,
      activityLog: [], interestedIn: [], tags: [], createdAt: now, updatedAt: now, ...x,
    } as never);
    created.leads.push(String(insertedId));
    return String(insertedId);
  };
  const number = mobile();
  const day = (d: string) => new Date(`${d}T00:00:00Z`);
  // Two of mine share a mobile, one of them Won; a third share belongs to someone else.
  const one = await raw("one", { phone: number, phoneNormalized: number, enquiryDate: day("2026-03-10"), city: "Delhi" });
  const two = await raw("two", { phone: `+91 ${number}`, stage: "Won", enquiryDate: day("2026-03-11") });
  const theirs = await raw("theirs", { phone: number, phoneNormalized: number, owner: other._id });
  const blankA = await raw("blankA", { sheetKey: `zz-a-${RUN}`, enquiryDate: day("2026-03-12") });
  const blankB = await raw("blankB", { sheetKey: `zz-b-${RUN}`, createdAt: new Date("2026-03-09T18:30:00Z") }); // 10 March in India
  const cu = await Customer.create({ name: `ZZ TEST cust ${RUN}`, phone: mobile(), owner: exec._id, createdBy: exec._id });
  const cuTheirs = await Customer.create({ name: `ZZ TEST cust theirs ${RUN}`, phone: mobile(), owner: other._id, createdBy: other._id });
  created.customers.push(String(cu._id), String(cuTheirs._id));
  const [cid, cidTheirs] = created.customers;

  const list = async (query: string, s = sExec, kind = "leads") =>
    ((await api(s, "GET", `/api/${kind}?${query}`)).body[kind] ?? []).map((l: { _id: string }) => l._id).sort() as string[];
  const same = (a: string[], ...b: string[]) => JSON.stringify(a) === JSON.stringify([...b].sort());

  console.log("1. Message sent, one record");
  const mark = (kind: string, id: string, sent: unknown, s = sExec) => api(s, "POST", `/api/${kind}/${id}/message-sent`, { sent });
  await api(sExec, "POST", `/api/leads/${one}/whatsapp`);
  check("opening WhatsApp never sets the mark", !(await Lead.findById(one).lean())?.messageSentAt);
  const m = await mark("leads", one, true);
  const saved = await Lead.findById(one).lean();
  check("marked, with who and when", m.status === 200 && m.body.mark.messageSentByName === exec.name && String(saved?.messageSentBy) === String(exec._id) && !!saved?.messageSentAt, m.body);
  check("…and on the timeline", saved?.activityLog.at(-1)?.text === "Marked WhatsApp message as sent");
  await mark("leads", one, true);
  const again = await Lead.findById(one).lean();
  check("marking twice keeps the first date and adds nothing", String(again?.messageSentAt) === String(saved?.messageSentAt) && again?.activityLog.length === saved?.activityLog.length);
  check("filter: sent", same(await list("messageSent=yes"), one));
  check("filter: not sent includes old records", (await list("messageSent=no")).includes(blankA) && !(await list("messageSent=no")).includes(one));
  await mark("leads", one, false);
  const undone = await Lead.findById(one).lean();
  check("undone, and the timeline says so", !undone?.messageSentAt && !undone?.messageSentByName && /^Removed/.test(undone?.activityLog.at(-1)?.text ?? ""));
  check("customers work the same", (await mark("customers", cid, true)).status === 200 && same(await list("messageSent=yes", sExec, "customers"), cid));
  check("an edit can't set it", (await api(sExec, "PATCH", `/api/leads/${blankA}`, { messageSentAt: now, messageSentByName: "x" })).status === 200 && !(await Lead.findById(blankA).lean())?.messageSentAt);
  check("a bad value is refused", (await mark("leads", one, "yes")).status === 400);
  check("someone else's: not found", (await mark("leads", theirs, true)).status === 404 && (await mark("customers", cidTheirs, true)).status === 404);
  check("can see but not edit: refused", (await mark("leads", one, true, sViewer)).status === 403 && (await mark("customers", cid, false, sViewer)).status === 403);
  check("signed out: refused", [401, 307].includes((await api(null, "POST", `/api/leads/${one}/message-sent`, { sent: true })).status));

  console.log("2. Leads sharing a mobile");
  const box = async (s = sExec) => (await api(s, "GET", "/api/dashboard")).body.attention?.leadsSharingMobile;
  check("counts my pair, Won included, blanks and other people's leads not", (await box()) === 2, await box());
  check("the list holds exactly those", same(await list("sharedMobile=1"), one, two));
  check("someone with half a pair sees nothing", (await box(sOther)) === 0 && !(await list("sharedMobile=1", sOther)).length);
  const [n, all] = [await box(sViewer), await list("sharedMobile=1", sViewer)];
  check("seeing everything counts all three, and the box matches the list", n === all.length && [one, two, theirs].every((i) => all.includes(i)), { n, list: all.length });
  check("works with other filters", same(await list("sharedMobile=1&city=Delhi"), one));
  await Lead.collection.updateOne({ name: `ZZ TEST two ${RUN}` }, { $set: { isSpam: true } });
  check("spam doesn't count", (await box()) === 0);
  await Lead.collection.updateOne({ name: `ZZ TEST two ${RUN}` }, { $set: { isSpam: false } });

  console.log("3. Enquiry date");
  check("one Indian day, by enquiry date or else by when it was added", same(await list("from=2026-03-10&to=2026-03-10"), one, blankB));
  check("a period, both ends included (Won stays hidden as usual)", same(await list("from=2026-03-10&to=2026-03-12"), one, blankA, blankB));
  check("open-ended", same(await list("to=2026-03-10"), one, blankB) && same(await list("from=2026-03-12&to=2026-12-01"), blankA));
  check("with other filters", same(await list("from=2026-03-10&to=2026-03-12&city=Delhi&messageSent=no"), one));
  check("never widens what I can see", !(await list("from=2026-03-10&to=2026-03-12", sOther)).length);
  const view = await readXlsx((await api(sExec, "GET", "/api/leads/export?format=xlsx&scope=view&from=2026-03-10&to=2026-03-10")).body);
  check("Current view exports the same rows", view.length === 2, view.length);

  console.log("4. Export selected");
  const pickRows = async (s: typeof sExec, ids: string[], kind = "leads") => {
    const r = await api(s, "POST", `/api/${kind}/export`, { ids, format: "xlsx" });
    return { status: r.status, names: r.status === 200 ? (await readXlsx(r.body)).map((x) => String(x.Name)).sort() : [], body: r.body };
  };
  const mine = await pickRows(sExec, [one, two, theirs, "junk"]);
  check("only the ticked rows, never someone else's", mine.names.length === 2 && !mine.names.some((x) => x.includes("theirs")), mine.names);
  check("nothing of mine: refused", (await pickRows(sExec, [theirs])).status === 404 && (await pickRows(sExec, [])).status === 400);
  check("customers too", (await pickRows(sExec, [cid, cidTheirs], "customers")).names.length === 1);
  check("seeing everything can export any", (await pickRows(sViewer, [one, theirs])).names.length === 2);
  check("signed out: refused", [401, 307].includes((await api(null, "POST", "/api/leads/export", { ids: [one] })).status));
  const csv = await api(sExec, "POST", "/api/customers/export", { ids: [cid], format: "csv" });
  check("CSV, with the message mark", csv.status === 200 && String(csv.body).includes("Message Sent") && String(csv.body).includes(exec.name), String(csv.body).slice(0, 300));

  console.log("5. Bulk spam and message sent");
  const bulk = async (operation: object, ids: string[], s = sExec, kind = "leads") => (await api(s, "POST", `/api/${kind}/bulk-update`, { ids, operation })).body;
  await Customer.collection.updateOne({ _id: cu._id }, { $set: { convertedFromLead: (await Lead.findById(two))!._id } });
  // Select all with a filter on sends exactly the rows on screen.
  const shown = await list("from=2026-03-10&to=2026-03-12");
  const spammed = await bulk({ type: "spam", spam: true }, [...shown, two, theirs]);
  check("spam: marks the filtered rows, skips a customer's lead and someone else's", spammed.changed === 3 && spammed.converted === 1 && spammed.skipped === 1, spammed);
  check("…they leave the list for the Spam view", !(await list("from=2026-03-10&to=2026-03-12")).length && same(await list("view=spam"), ...shown));
  check("…with a reason and a timeline entry", await Lead.findById(blankA).lean().then((l) => l?.spamReasons.includes("manual" as never) && l.activityLog.at(-1)?.text === "Marked as spam"));
  const back = await bulk({ type: "spam", spam: false }, shown);
  check("not spam: back, reasons cleared", back.changed === 3 && (await list("view=spam")).length === 0 && !(await Lead.findById(blankA).lean())?.spamReasons.length, back);
  check("can see but not edit: nothing changes", (await bulk({ type: "spam", spam: true }, shown, sViewer)).changed === 0 && (await bulk({ type: "messageSent", sent: true }, shown, sViewer)).changed === 0);

  await mark("leads", one, true);
  const sentAll = await bulk({ type: "messageSent", sent: true }, [...shown, theirs]);
  check("message sent: marks the rest, says one already was and one isn't mine", sentAll.changed === 2 && sentAll.unchanged === 1 && sentAll.skipped === 1, sentAll);
  check("…each with who, when and a timeline entry", await Lead.findById(blankB).lean().then((l) => l?.messageSentByName === exec.name && l.activityLog.at(-1)?.text === "Marked WhatsApp message as sent"));
  check("someone else's stayed unmarked", !(await Lead.findById(theirs).lean())?.messageSentAt && !(await Lead.findById(theirs).lean())?.isSpam);
  check("undo in bulk", (await bulk({ type: "messageSent", sent: false }, shown)).changed === 3 && !(await list("messageSent=yes")).length);
  const cb = await bulk({ type: "messageSent", sent: false }, [cid, cidTheirs], sExec, "customers");
  check("customers in bulk", cb.changed === 1 && cb.skipped === 1 && (await bulk({ type: "messageSent", sent: true }, [cid], sExec, "customers")).changed === 1, cb);
});
