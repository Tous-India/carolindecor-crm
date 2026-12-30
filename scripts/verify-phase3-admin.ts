import { api, check, makeUser, mobile, readXlsx, RUN, runChecks, signIn, type Session } from "./verifyHarness";

/**
 * Everything Admin can edit, end to end against a RUNNING local server on
 * carolcrm_dev: payments, notes and calls, lists, business settings and
 * sign-in emails.
 *
 *   npx tsx scripts/verify-phase3-admin.ts
 *
 * Only options this run adds are renamed or hidden, never a real one. The
 * settings documents are put back exactly as they were found.
 *
 * Refusing to remove the last Admin is never tried here, because the shared
 * database has a real one: tests/teamRoute.test.ts covers it.
 */
void runChecks("verify phase 3, admin (writes ZZ TEST data, cleans up by id)", async (created) => {
  const { Customer } = await import("@/models/Customer");
  const { Lead } = await import("@/models/Lead");
  const { Payment } = await import("@/models/Payment");
  const { Project } = await import("@/models/Project");
  const { Setting } = await import("@/models/Setting");
  const { AuditLog } = await import("@/models/AuditLog");
  const { User } = await import("@/models/User");
  created.payments = [];
  created.projects = [];
  created.customers = [];
  created.leads = [];
  created.auditlogs = [];
  const settingsBefore = await Setting.collection.find({}).toArray();

  try {
    const [admin, exec, other, payer] = await Promise.all([
      makeUser(created, "p3admin", "manager", ["permissions.manage", "team.edit_role", "leads.view_all", "leads.edit_any", "leads.create", "customers.view_all", "customers.edit_any", "projects.manage", "payments.view", "payments.manage", "reports.view"]),
      makeUser(created, "p3exec", "sales_executive", ["leads.create", "customers.create", "projects.manage"]),
      // Sees and may edit every lead, but isn't Admin.
      makeUser(created, "p3other", "manager", ["leads.view_all", "leads.edit_any", "customers.view_all", "customers.edit_any", "team.edit_role"]),
      makeUser(created, "p3payer", "manager", ["customers.view_all", "payments.view", "payments.manage"]),
    ]);
    const [sAdmin, sExec, sOther, sPayer] = await Promise.all([admin, exec, other, payer].map((u) => signIn(u.email)));
    const refused = (r: { status: number }) => r.status === 401 || r.status === 307;

    const now = new Date();
    const rawLead = async (tag: string, x: object = {}) => {
      const { insertedId } = await Lead.collection.insertOne({
        name: `ZZ TEST ${tag} ${RUN}`, phone: mobile(), source: "BNI", stage: "New", owner: exec._id, createdBy: exec._id,
        activityLog: [], interestedIn: [], tags: [], createdAt: now, updatedAt: now, ...x,
      } as never);
      created.leads.push(String(insertedId));
      return String(insertedId);
    };
    const customer = await Customer.create({ name: `ZZ TEST cust ${RUN}`, phone: mobile(), owner: exec._id, createdBy: exec._id });
    created.customers.push(String(customer._id));
    const addProject = async (extra: object = {}) => {
      const r = await api(sAdmin, "POST", "/api/projects", { customer: customer._id, type: "Modular Kitchen", amount: 100000, projectDate: "2026-12-01", ...extra });
      if (r.body.project) created.projects.push(r.body.project._id);
      return r;
    };

    console.log("1. Editing a payment");
    const project = (await addProject()).body.project._id as string;
    const form = { stage: "Booking", amount: 30000, receivedOn: "2026-12-02", mode: "UPI", reference: "R1", note: "" };
    let n = 0;
    const record = async (extra: object = {}) => {
      const r = await api(sAdmin, "POST", `/api/projects/${project}/payments`, { ...form, idempotencyKey: `verify3-${RUN}-key-${String(++n).padStart(6, "0")}`, ...extra });
      created.payments.push(r.body.payment._id);
      return r.body.payment._id as string;
    };
    const money = async () => (await api(sAdmin, "GET", `/api/projects/${project}/payments`)).body;
    const pay = await record();
    const second = await record({ stage: "Production", amount: 20000 });
    const edit = (body: object, s: Session | null = sAdmin, id = pay) => api(s, "PATCH", `/api/projects/${project}/payments/${id}`, { ...form, revision: 0, reason: "Typed wrongly", ...body });
    check("refused: signed out, no permission, someone else's customer", refused(await edit({ amount: 1 }, null)) && (await edit({ amount: 1 }, sExec)).status === 403 && (await edit({ amount: 1 }, sPayer)).status === 403);
    check("a reason is required", (await edit({ amount: 1, reason: " " })).status === 400);
    check("no change, bad amount, future date and unknown mode are refused", (await Promise.all([edit({}), edit({ amount: 0 }), edit({ receivedOn: "2099-01-01" }), edit({ mode: "Barter" })])).every((r) => r.status === 400));
    const over = await edit({ amount: 90000 });
    check("above the balance: warned with the balance without this payment", over.status === 409 && over.body.code === "OVERPAYMENT" && over.body.balance === 80000, over.body);
    check("nothing was saved by any of those", (await Payment.findById(pay).lean())?.amount === 30000);
    const change = { amount: 35000, stage: "Production", mode: "Cash", receivedOn: "2026-12-03", reference: "R2", note: "Corrected" };
    const twice = await Promise.all([edit(change), edit({ ...change, amount: 36000 })]);
    check("two people at once: one is saved, the other is told", twice.map((r) => r.status).sort().join() === "200,409" && twice.some((r) => r.body.code === "STALE"), twice.map((r) => [r.status, r.body]));
    const m = await money();
    const edited = m.payments.find((x: { _id: string }) => x._id === pay);
    const amount = edited.amount as number;
    check("saved with who and when", edited.revision === 1 && edited.editedByName === admin.name && !!edited.editedAt && edited.mode === "Cash" && edited.note === "Corrected", edited);
    check("the totals are worked out again", m.summary.received === amount + 20000 && m.summary.balance === 80000 - amount, m.summary);
    const line = m.history.find((h: { detail: string }) => h.detail.includes("edited"));
    check("history has old and new values, the reason and who", line?.by === admin.name && ["₹30,000", "Booking", "Production", "UPI", "Cash", "R1", "R2", "Corrected", "Typed wrongly"].every((x) => line.detail.includes(x)), line);
    check("accepted above the balance when confirmed", (await edit({ ...change, amount: 90000, revision: 1, confirmOverpayment: true })).status === 200 && (await money()).summary.balance === -10000);
    await api(sAdmin, "POST", `/api/projects/${project}/payments/${second}/cancel`, { reason: "Test" });
    const dead = await edit({ amount: 5 }, sAdmin, second);
    check("a cancelled payment can't be edited", dead.status === 409 && /cancelled/.test(dead.body.error), dead.body);

    console.log("2. Notes and calls");
    const lead = await rawLead("notes", { activityLog: [{ _id: new (await import("mongoose")).Types.ObjectId(), type: "stage_change", text: "Stage changed from New to Contacted", date: now, by: exec._id }] });
    const log = async () => (await Lead.findById(lead).lean())!.activityLog as unknown as { _id: unknown; type: string; text: string; editedByName?: string }[];
    const last = async () => (await log()).at(-1)!;
    const write = async (s: Session, text: string) => { await api(s, "POST", `/api/leads/${lead}/activity`, { type: "note", text }); return last(); };
    const touch = (s: Session | null, method: "PATCH" | "DELETE", e: { _id: unknown; text: string }, body: object = {}) =>
      api(s, method, `/api/leads/${lead}/activity/${e._id}`, { previousText: e.text, ...body });
    check("nobody can write a fake automatic entry", (await api(sExec, "POST", `/api/leads/${lead}/activity`, { type: "stage_change", text: "Stage changed from New to Won" })).status === 400);
    const mine = await write(sExec, "Wants a quote");
    check("another user is refused, even one who may edit the lead", (await touch(sOther, "PATCH", mine, { text: "x" })).status === 403 && (await touch(sOther, "DELETE", mine)).status === 403 && refused(await touch(null, "DELETE", mine)));
    const own = await touch(sExec, "PATCH", mine, { text: "Wants two quotes" });
    const after1 = await last();
    check("you can edit your own, and it says so", own.status === 200 && after1.text === "Wants two quotes" && after1.editedByName === exec.name, own.body);
    check("an old copy can't overwrite it", (await touch(sExec, "PATCH", mine, { text: "Third" })).status === 409);
    check("Admin can edit it", (await touch(sAdmin, "PATCH", after1, { text: "Wants three quotes" })).status === 200 && (await last()).editedByName === admin.name);
    const auto = (await log())[0];
    check("an automatic entry is locked, for Admin too", (await touch(sAdmin, "PATCH", auto, { text: "x" })).status === 403 && (await touch(sAdmin, "DELETE", auto)).status === 403);
    await api(sExec, "POST", `/api/leads/${lead}/message-sent`, { sent: true });
    check("…and so is message sent", (await touch(sAdmin, "DELETE", await last())).status === 403);
    await api(sExec, "POST", `/api/leads/${lead}/calls`, { outcome: "Connected", durationMinutes: 5, notes: "Said yes" });
    check("a connected call sets last contacted", !!(await Lead.findById(lead).lean())?.lastContactedAt);
    const call = await last();
    const fixed = await touch(sExec, "PATCH", call, { outcome: "No answer", durationMinutes: "", text: "Wrong button" });
    check("a call's outcome, length and notes can be corrected", fixed.status === 200 && (await last()).text === "No answer — Wrong button", fixed.body);
    check("…and last contacted follows", !(await Lead.findById(lead).lean())?.lastContactedAt);
    const gone = (await log()).find((e) => e.text === "Wants three quotes")!;
    check("Admin can delete a note", (await touch(sAdmin, "DELETE", gone)).status === 200 && !(await log()).some((e) => String(e._id) === String(gone._id)));
    const audit = await AuditLog.find({ recordId: lead }).lean();
    check("the audit log keeps what was deleted, and by whom", audit.some((a) => a.action === "activity_deleted" && a.detail?.includes("Wants three quotes") && a.actorEmail === admin.email), audit);
    await api(sExec, "POST", `/api/customers/${customer._id}/activity`, { type: "note", text: "Prefers mornings" });
    const cNote = (await Customer.findById(customer._id).lean())!.activityLog.at(-1)! as unknown as { _id: unknown; text: string };
    const cPath = `/api/customers/${customer._id}/activity/${cNote._id}`;
    check("the same rules on a customer", (await api(sOther, "DELETE", cPath, { previousText: cNote.text })).status === 403 && (await api(sAdmin, "PATCH", cPath, { previousText: cNote.text, text: "Prefers evenings" })).status === 200 && (await api(sExec, "DELETE", cPath, { previousText: "Prefers evenings" })).status === 200);

    console.log("3. Lists");
    type Option = { id: string; value: string; used: number; hidden?: boolean };
    const read = async (list: string, s: Session | null = sAdmin) => api(s, "GET", `/api/settings/lists/${list}`);
    const act = async (list: string, action: object, extra: object = {}, s: Session | null = sAdmin) =>
      api(s, "POST", `/api/settings/lists/${list}`, { version: (await read(list)).body.version, action, ...extra });
    const find = async (list: string, value: string) => ((await read(list)).body.options as Option[]).find((o) => o.value === value);
    const LISTS = ["sector", "city", "source", "lostReason", "interestedIn", "projectType", "kitchenMaterial", "steelGrade", "paymentMode"];
    check("only Admin can open or change a list", (await Promise.all(LISTS.map((l) => read(l, sOther)))).every((r) => r.status === 403) && (await act("city", { type: "add", value: "ZZ TEST x" }, {}, sOther)).status === 403 && refused(await read("city", null)));
    check("an unknown list is 404 and a bad change 400", (await read("stage")).status === 404 && (await act("city", { type: "explode" })).status === 400);
    const [cityA, cityB] = [`ZZ TEST City ${RUN}`, `ZZ TEST Town ${RUN}`];
    check("added", (await act("city", { type: "add", value: cityA })).status === 200 && !!(await find("city", cityA)));
    check("the same name again is refused, whatever its capitals", (await act("city", { type: "add", value: cityA.toUpperCase() })).status === 400);
    const stale = await api(sAdmin, "POST", "/api/settings/lists/city", { version: -1, action: { type: "add", value: "ZZ TEST late" } });
    check("someone with an old copy of the list is told", stale.status === 409 && stale.body.code === "STALE", stale.body);
    check("every signed-in user's forms get it", (await api(sExec, "GET", "/api/settings/current")).body.lists.city.some((o: Option) => o.value === cityA) && refused(await api(null, "GET", "/api/settings/current")));
    const old = new Date("2026-11-01T06:00:00Z");
    const [c1, c2] = [await rawLead("city1", { city: cityA, updatedAt: old, createdAt: old }), await rawLead("city2", { city: cityA, isSpam: true, spamReasons: ["manual"] })];
    await Customer.collection.updateOne({ _id: customer._id }, { $set: { city: cityA } });
    const saved = await api(sExec, "PATCH", `/api/leads/${lead}`, { city: cityA });
    check("a lead can be saved with it", saved.status === 200 && saved.body.lead.city === cityA, saved.body);
    const id = (await find("city", cityA))!.id;
    const ask = await act("city", { type: "rename", id, value: cityB });
    check("a rename first says how many records change", ask.status === 409 && ask.body.code === "CONFIRM_RENAME" && ask.body.count === 4 && (await find("city", cityA))?.used === 4, ask.body);
    check("…and changes nothing yet", (await Lead.countDocuments({ city: cityA })) === 3);
    const renamed = await act("city", { type: "rename", id, value: cityB }, { confirmed: true });
    check("then every record is updated, spam included", renamed.status === 200 && (await Lead.countDocuments({ city: cityB })) === 3 && (await Customer.countDocuments({ city: cityB })) === 1 && !(await Lead.exists({ city: cityA })), renamed.body);
    check("…without making an old lead look recent", (await Lead.findById(c1).lean())?.updatedAt?.getTime() === old.getTime());
    const names = async (q: string) => ((await api(sAdmin, "GET", `/api/leads?${q}`)).body.leads ?? []).map((l: { _id: string }) => l._id);
    check("the filter works with the new name and an old bookmark", (await names(`city=${encodeURIComponent(cityB)}`)).includes(c1) && (await names(`city=${encodeURIComponent(cityA)}`)).includes(c1));
    const late = await api(sExec, "PATCH", `/api/leads/${lead}`, { city: cityA });
    check("a form opened before the rename saves the new name", late.status === 200 && late.body.lead.city === cityB, late.body);
    const del = await act("city", { type: "delete", id });
    check("in use: can't be deleted", del.status === 409 && /Hide it instead/.test(del.body.error), del.body);
    check("…but can be hidden", (await act("city", { type: "hide", id, hidden: true })).status === 200);
    check("a hidden option is refused for a new choice", (await api(sAdmin, "PATCH", `/api/leads/${await rawLead("city3")}`, { city: cityB })).status === 400);
    check("a record that has it still saves and shows it", (await api(sExec, "PATCH", `/api/leads/${c1}`, { city: cityB, name: `ZZ TEST city1b ${RUN}` })).body.lead?.city === cityB && (await names(`city=${encodeURIComponent(cityB)}`)).includes(c2) === false && (await names(`city=${encodeURIComponent(cityB)}`)).includes(c1));
    check("shown again", (await act("city", { type: "hide", id, hidden: false })).status === 200 && !(await find("city", cityB))?.hidden);
    const locked = await find("source", "Website");
    check("a protected value can't be renamed, hidden or deleted", (await Promise.all([{ type: "rename", id: locked!.id, value: "Web" }, { type: "hide", id: locked!.id, hidden: true }, { type: "delete", id: locked!.id }].map((a) => act("source", a)))).every((r) => r.status === 400 && /only be moved/.test(r.body.error)));
    const order = ((await read("city")).body.options as Option[]).map((o) => o.id);
    const moved = [order.at(-1)!, ...order.slice(0, -1)];
    check("reordered, and the forms follow", (await act("city", { type: "reorder", ids: moved })).status === 200 && (await api(sExec, "GET", "/api/settings/current")).body.lists.city[0].value === cityB);

    // One option on each of the others, used in a record, renamed, checked and deleted.
    const spec = (v: string) => ({ specs: [{ part: "Loft", option: v }] });
    const use: Record<string, { set: (v: string) => Promise<{ status: number; body: unknown }>; get: () => Promise<unknown> }> = {
      sector: { set: (v) => api(sExec, "PATCH", `/api/leads/${lead}`, { sector: v }), get: async () => (await Lead.findById(lead).lean())?.sector },
      source: { set: (v) => api(sExec, "PATCH", `/api/leads/${lead}`, { source: v }), get: async () => (await Lead.findById(lead).lean())?.source },
      lostReason: { set: (v) => api(sExec, "PATCH", `/api/leads/${c1}`, { stage: "Lost", lostReason: v }), get: async () => (await Lead.findById(c1).lean())?.lostReason },
      interestedIn: { set: (v) => api(sExec, "PATCH", `/api/leads/${lead}`, { interestedIn: ["TV Unit", v] }), get: async () => (await Lead.findById(lead).lean())?.interestedIn?.[1] },
      projectType: { set: (v) => api(sAdmin, "PATCH", `/api/projects/${project}`, { type: v }), get: async () => (await Project.findById(project).lean())?.type },
      kitchenMaterial: { set: (v) => api(sAdmin, "PATCH", `/api/projects/${project}`, spec(v)), get: async () => (await Project.findById(project).lean())?.specs?.[0]?.option },
      steelGrade: { set: (v) => api(sAdmin, "PATCH", `/api/projects/${project}`, { material: v }), get: async () => (await Project.findById(project).lean())?.material },
      paymentMode: { set: (v) => edit({ ...change, amount: 90000, mode: v, revision: 2, confirmOverpayment: true }), get: async () => (await Payment.findById(pay).lean())?.mode },
    };
    for (const [list, u] of Object.entries(use)) {
      const [a, b] = [`ZZ TEST ${list} ${RUN}`, `ZZ TEST ${list} new ${RUN}`];
      const early = await u.set(a);
      const added = await act(list, { type: "add", value: a, group: "Interiors" });
      const used = await u.set(a);
      const o = await find(list, a);
      const first = await act(list, { type: "rename", id: o?.id, value: b });
      const done = await act(list, { type: "rename", id: o?.id, value: b }, { confirmed: true });
      check(`${list}: unknown refused, added, used, renamed with a count, records follow`, early.status === 400 && added.status === 200 && used.status === 200 && o?.used === 1 && first.body.code === "CONFIRM_RENAME" && first.body.count === 1 && done.status === 200 && (await u.get()) === b, [early.status, added.body, used.status, used.status === 200 ? 0 : used.body, o, first.body, done.body, await u.get()]);
    }
    const unusedName = `ZZ TEST unused ${RUN}`;
    await act("sector", { type: "add", value: unusedName });
    check("an unused option can be deleted", (await act("sector", { type: "delete", id: (await find("sector", unusedName))!.id })).status === 200 && !(await find("sector", unusedName)));
    const book = await api(sExec, "GET", `/api/leads/export?format=xlsx&source=${encodeURIComponent(`ZZ TEST source new ${RUN}`)}`);
    check("the export has the new names", JSON.stringify(await readXlsx(book.body)).includes(`ZZ TEST sector new ${RUN}`));

    console.log("4. Business settings");
    const biz = async (s: Session | null = sAdmin) => api(s, "GET", "/api/settings/business");
    check("only Admin can open or change them", (await biz(sOther)).status === 403 && (await api(sOther, "PUT", "/api/settings/business", {})).status === 403 && refused(await biz(null)));
    const start = (await biz()).body;
    const put = async (settings: object, version?: number) => api(sAdmin, "PUT", "/api/settings/business", { version: version ?? (await biz()).body.version, settings });
    const s0 = start.settings;
    const next = { ...s0, stagePercents: { Booking: 50, Production: 30, "Before Installation": 15, Handover: 5 }, stuckDays: 40, forecastPercents: { ...s0.forecastPercents, Negotiation: 33 }, company: { name: "ZZ TEST Company", phone: "00000 00000", address: "ZZ Road", thanks: "ZZ thanks" } };
    const wrong = await put({ ...next, stagePercents: { ...next.stagePercents, Handover: 6 } });
    check("payment percentages must total 100", wrong.status === 400 && /add up to 100/.test(wrong.body.error), wrong.body);
    check("0 days and no company name are refused", (await put({ ...next, stuckDays: 0 })).status === 400 && (await put({ ...next, company: { ...next.company, name: " " } })).status === 400);
    const oldPlan = JSON.stringify((await money()).summary.stages.map((x: { expected: number }) => x.expected));
    const stuckLead = await rawLead("stuck", { createdAt: new Date(now.getTime() - 20 * 86_400_000), updatedAt: new Date(now.getTime() - 20 * 86_400_000) });
    const isStuck = async () => JSON.stringify((await api(sExec, "GET", "/api/leads/followups?window=stuck")).body.leads).includes(stuckLead);
    const stuckAtStart = await isStuck();
    const ok = await put(next);
    check("saved", ok.status === 200, ok.body);
    check("saving over someone else's change is refused", (await put({ ...next, stuckDays: 9 }, start.version)).body.code === "STALE");
    const fresh = await addProject();
    check("a new project starts with the new percentages", fresh.body.project.stagePlan.map((x: { percent: number }) => x.percent).join() === "50,30,15,5", fresh.body.project);
    check("an existing project keeps its own", JSON.stringify((await money()).summary.stages.map((x: { expected: number }) => x.expected)) === oldPlan);
    check("Stuck uses the new number of days", s0.stuckDays >= 20 || (stuckAtStart && !(await isStuck())), { stuckAtStart });
    const report = JSON.stringify((await api(sAdmin, "GET", "/api/reports/leads")).body.forecast);
    check("Reports uses the new forecast percentage", report.includes('"stage":"Negotiation"') && /"percent":33\b/.test(report), report);
    const pdf = await api(sAdmin, "GET", `/api/projects/${project}/statement?download=1`);
    check("the statement carries the new company name", pdf.status === 200 && String(pdf.headers.get("content-disposition")).includes("ZZ-TEST-Company"), pdf.headers.get("content-disposition"));
    check("other users don't receive the forecast percentages", !("forecastPercents" in (await api(sExec, "GET", "/api/settings/current")).body));
    const changes = (await biz()).body.changes;
    check("every change is logged with old and new", changes[0]?.by === admin.email && ["Payment default for Booking", "Forecast for Negotiation", "Days for Stuck", "ZZ TEST Company"].every((x) => changes[0].detail.includes(x)), changes[0]);

    console.log("Taking access from each other at the same moment");
    // Both are throwaway managers; the real Admin is another holder, so both are allowed. What is
    // checked is that the lock makes them queue instead of failing.
    const [m1, m2] = await Promise.all([makeUser(created, "p3m1", "manager", ["permissions.manage"]), makeUser(created, "p3m2", "manager", ["permissions.manage"])]);
    const [s1, s2] = await Promise.all([signIn(m1.email), signIn(m2.email)]);
    const both = await Promise.all([api(s1, "PUT", `/api/team/${m2._id}/permissions`, { permissions: [] }), api(s2, "PUT", `/api/team/${m1._id}/permissions`, { permissions: [] })]);
    check("no error from the lock", both.every((r) => [200, 403].includes(r.status)), both.map((r) => [r.status, r.body]));
    const accessRows = await AuditLog.find({ target: { $in: [m1._id, m2._id] } }, "_id").lean();
    created.auditlogs.push(...accessRows.map((r) => String(r._id)));

    console.log("5. A member's sign-in email");
    const setEmail = (email: string, s: Session = sAdmin, id = String(exec._id), extra: object = {}) => api(s, "PATCH", `/api/team/${id}`, { email, ...extra });
    const fresh2 = `verify-new-${RUN}@example.test`;
    check("refused without permissions.manage", (await setEmail(fresh2, sOther)).status === 403);
    check("refused when another member has it, or it isn't an email", (await setEmail(other.email.toUpperCase())).status === 409 && (await setEmail("nonsense")).status === 400);
    check("their session still works", (await api(sExec, "GET", "/api/settings/current")).status === 200);
    check("your own needs your password", (await setEmail(`verify-own-${RUN}@example.test`, sAdmin, String(admin._id))).status === 400);
    const oldEmail = exec.email;
    check("changed", (await setEmail(fresh2)).status === 200 && (await User.findById(exec._id).lean())?.email === fresh2);
    check("they are signed out everywhere", refused(await api(sExec, "GET", "/api/settings/current")));
    check("the old email no longer signs in, the new one does", await signIn(oldEmail).then(() => false, () => true) && (await api(await signIn(fresh2), "GET", "/api/settings/current")).status === 200);
    const mailRows = await AuditLog.find({ action: "member_email_changed", target: exec._id }).lean();
    created.auditlogs.push(...mailRows.map((a) => String(a._id)));
    check("in the audit log, once, with both addresses", mailRows.length === 1 && [oldEmail, fresh2].every((e) => mailRows[0].detail?.includes(e)), mailRows);
    check("nobody else was signed out", (await api(sOther, "GET", "/api/settings/current")).status === 200);
  } finally {
    // The settings exactly as found: this run's documents go, others get their old content back.
    const known = new Set(settingsBefore.map((d) => String(d._id)));
    const mineNow = (await Setting.collection.find({}).toArray()).filter((d) => !known.has(String(d._id)));
    created.settings = mineNow.map((d) => String(d._id));
    for (const doc of settingsBefore) await Setting.collection.replaceOne({ _id: doc._id }, doc);
    // Rows about settings that were already there are not found by the ids of this run's own records.
    const rows = await AuditLog.find({ recordKind: "setting", actor: { $in: created.users ?? [] } }, "_id").lean();
    created.auditlogs.push(...rows.map((r) => String(r._id)));
    check("the settings are as they were found", JSON.stringify(await Setting.collection.find({ _id: { $in: settingsBefore.map((d) => d._id) } }).toArray()) === JSON.stringify(settingsBefore));
  }
});
