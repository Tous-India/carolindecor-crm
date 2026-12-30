import { api, check, makeUser, mobile, RUN, runChecks, signIn, type Session } from "./verifyHarness";

/**
 * Part B end to end, against a RUNNING local server on carolcrm_dev: project
 * fields, payments, cancelling, contract changes, deletion and who may do what.
 *
 *   npx tsx scripts/verify-phase2-payments.ts
 */
void runChecks("verify phase 2, payments (writes ZZ TEST data, cleans up by id)", async (created) => {
  const { Customer } = await import("@/models/Customer");
  const { Project } = await import("@/models/Project");
  const { Payment } = await import("@/models/Payment");
  // Children first: payments, then projects, then customers.
  created.payments = [];
  created.projects = [];
  created.customers = [];

  const all = ["customers.view_all", "customers.edit_any", "projects.manage", "payments.view", "payments.manage"];
  const [boss, exec, viewer, reader, otherPay] = await Promise.all([
    makeUser(created, "boss", "manager", all),
    makeUser(created, "exec", "sales_executive", ["customers.create", "projects.manage"]),
    makeUser(created, "viewer", "manager", ["customers.view_all", "payments.view", "projects.manage"]),
    makeUser(created, "reader", "manager", ["customers.view_all", "payments.view", "payments.manage"]),
    makeUser(created, "otherpay", "sales_executive", ["projects.manage", "payments.view", "payments.manage"]),
  ]);
  const [sBoss, sExec, sViewer, sReader, sOther] = await Promise.all(
    [boss, exec, viewer, reader, otherPay].map((u) => signIn(u.email))
  );
  const customer = await Customer.create({ name: `ZZ TEST cust ${RUN}`, phone: mobile(), owner: exec._id, createdBy: exec._id });
  created.customers.push(String(customer._id));

  const addProject = async (extra: object = {}, s: Session = sExec) => {
    const r = await api(s, "POST", "/api/projects", {
      customer: customer._id, type: "Modular Kitchen", amount: "1,00,000", projectDate: "2026-12-01", ...extra,
    });
    if (r.body.project) created.projects.push(r.body.project._id);
    return r;
  };
  let n = 0;
  const key = () => `verify-${RUN}-key-${String(++n).padStart(6, "0")}`;
  const payment = (extra: object = {}) => ({
    stage: "Booking", amount: 30000, receivedOn: "2026-12-02", mode: "UPI", reference: "R", note: "", idempotencyKey: key(), ...extra,
  });
  const record = async (project: string, body: object, s: Session | null = sBoss) => {
    const r = await api(s, "POST", `/api/projects/${project}/payments`, body);
    if (r.body.payment?._id) created.payments.push(r.body.payment._id);
    return r;
  };
  const totals = async (project: string, s: Session = sBoss) => (await api(s, "GET", `/api/projects/${project}/payments`)).body;

  console.log("1. Project fields");
  const specs = [{ part: "Base Box", option: "Boilo" }, { part: "Loft", option: "Other", other: "Ply" }];
  const p = await addProject({ scope: "L-shaped kitchen", specs });
  const id = p.body.project?._id as string;
  check("created with scope and specs, and nothing assumed for the other parts", p.status === 201 && p.body.project.amount === 100000 && p.body.project.specs.length === 2 && p.body.project.scope === "L-shaped kitchen", p.body);
  for (const [bad, why] of [[{ amount: -5 }, "negative value"], [{ amount: "" }, "no value"], [{ specs: [{ part: "Loft", option: "Teak" }] }, "unknown material"], [{ stagePlan: [] }, "empty schedule"]] as const) {
    const r = await addProject(bad);
    check(`refused: ${why}`, r.status === 400 && typeof r.body.error === "string", r.body);
  }
  const { insertedId: oldId } = await Project.collection.insertOne({ customer: customer._id, type: "Wardrobe", material: null, amount: 101, status: "Design", completedDate: null, projectDate: new Date("2026-01-01"), createdBy: exec._id, createdAt: new Date(), updatedAt: new Date() } as never);
  created.projects.push(String(oldId));
  const old = await totals(String(oldId));
  check("an old project with none of the new fields gets the standard schedule", JSON.stringify(old.summary?.stages.map((s: { expected: number }) => s.expected)) === "[30,40,25,6]", old);
  check("…opens and edits", (await api(sExec, "GET", `/api/projects/${oldId}`)).status === 200 && (await api(sExec, "PATCH", `/api/projects/${oldId}`, { status: "Installation" })).status === 200);

  console.log("2. Handover date");
  const done = await api(sExec, "PATCH", `/api/projects/${oldId}`, { status: "Completed", completedDate: "2026-11-20" });
  check("a typed handover date is kept", done.body.project?.completedDate?.startsWith("2026-11-20"), done.body);
  const reopened = await api(sExec, "PATCH", `/api/projects/${oldId}`, { status: "Installation" });
  check("reopening clears it and records the old date", reopened.body.project?.completedDate === null && (await totals(String(oldId))).history.some((h: { detail: string }) => h.detail.includes("20/11/2026")));

  console.log("3. Who may do what");
  const list = (s: Session | null) => api(s, "GET", "/api/payments");
  // proxy.ts sends a signed-out call to /login before the route sees it.
  const refused = (r: { status: number }) => r.status === 401 || r.status === 307;
  check("signed out: refused everywhere", refused(await list(null)) && refused(await record(id, payment(), null)) && refused(await api(null, "GET", `/api/projects/${id}/payments`)) && refused(await api(null, "GET", `/api/projects/${id}`)));
  check("no payments.view: 403 to see payments", (await list(sExec)).status === 403 && (await api(sExec, "GET", `/api/projects/${id}/payments`)).status === 403);
  check("no payments.manage: 403 to record", (await record(id, payment(), sExec)).status === 403 && (await record(id, payment(), sViewer)).status === 403);
  check("view_all without edit_any can't record on someone else's customer", (await record(id, payment(), sReader)).status === 403);
  check("own-records user can't see or pay another's project", (await api(sOther, "GET", `/api/projects/${id}`)).status === 404 && (await api(sOther, "GET", `/api/projects/${id}/payments`)).status === 404 && (await record(id, payment(), sOther)).status === 404);
  check("…and it isn't in their list", !(await list(sOther)).body.rows.some((r: { _id: string }) => r._id === id));
  check("a bad id is 404, not an error", (await api(sBoss, "GET", "/api/projects/nonsense")).status === 404);
  check("nothing was saved by any of those", (await Payment.countDocuments({ project: id })) === 0);

  console.log("4. Recording");
  const first = payment();
  const [a, b] = await Promise.all([record(id, first), record(id, first)]);
  check("the same form sent twice at once saves one payment", a.body.payment?._id === b.body.payment?._id && (await Payment.countDocuments({ project: id })) === 1, [a, b]);
  check("the key isn't sent back", !("idempotencyKey" in (a.body.payment ?? {})));
  check("same key, different amount: refused", (await record(id, { ...first, amount: 5 })).status === 409);
  await record(id, payment({ stage: "Production", amount: 15000.5 }));
  const t1 = await totals(id);
  check("totals from the server", t1.summary.received === 45000.5 && t1.summary.balance === 54999.5 && t1.summary.status === "Partially Paid" && t1.summary.stages[0].status === "Paid" && t1.summary.stages[1].status === "Partial", t1.summary);
  for (const bad of [{ amount: 0 }, { stage: "X" }, { mode: "" }, { receivedOn: "2099-01-01" }, { idempotencyKey: "" }])
    check(`refused: ${JSON.stringify(bad)}`, (await record(id, payment(bad))).status === 400);

  console.log("5. Overpayment");
  const [c, d] = await Promise.all([record(id, payment({ amount: 40000 })), record(id, payment({ amount: 40000 }))]);
  check("two payments at once can't both slip under the balance", [c.status, d.status].sort().join() === "201,409", [c, d]);
  const big = payment({ stage: "Handover", amount: 20000 });
  const warned = await record(id, big);
  check("above the balance: warned, not saved", warned.status === 409 && warned.body.code === "OVERPAYMENT" && warned.body.balance === 14999.5, warned.body);
  const accepted = await record(id, { ...big, confirmOverpayment: true });
  check("…accepted when confirmed", accepted.status === 201);
  const retried = await record(id, big);
  check("…and a retry of it isn't called an overpayment", retried.status === 200 && retried.body.repeated === true, retried.body);
  check("overpaid shows as a negative balance", (await totals(id)).summary.balance === -5000.5);

  console.log("6. Cancelling");
  const pid = accepted.body.payment._id as string;
  const cancel = (s: Session | null, body: object, project = id) => api(s, "POST", `/api/projects/${project}/payments/${pid}/cancel`, body);
  check("needs permission, ownership and a reason", refused(await cancel(null, { reason: "x" })) && (await cancel(sExec, { reason: "x" })).status === 403 && (await cancel(sReader, { reason: "x" })).status === 403 && (await cancel(sOther, { reason: "x" })).status === 404 && (await cancel(sBoss, { reason: " " })).status === 400);
  check("not through another project", (await cancel(sBoss, { reason: "x" }, String(oldId))).status === 404);
  const both = await Promise.all([cancel(sBoss, { reason: "Entered twice" }), cancel(sBoss, { reason: "Again" })]);
  check("cancelled once, even when asked twice at once", both.map((r) => r.status).sort().join() === "200,409", both);
  const t2 = await totals(id);
  const kept = t2.payments.find((x: { _id: string }) => x._id === pid);
  check("it stays in the list with who and why, and stops counting", !!kept?.cancelReason && kept.cancelledByName === boss.name && t2.summary.balance === 14999.5, kept);
  check("a cancelled payment can't be edited, and no payment can be deleted", (await api(sBoss, "PATCH", `/api/projects/${id}/payments/${pid}`, { ...payment({ amount: 1 }), revision: 0, reason: "x" })).status === 409 && [404, 405].includes((await api(sBoss, "DELETE", `/api/projects/${id}/payments/${pid}`)).status));

  console.log("7. Contract changes after a payment");
  const patch = (s: Session, body: object, project = id) => api(s, "PATCH", `/api/projects/${project}`, body);
  check("status can still be changed by the owner", (await patch(sExec, { status: "In Production" })).status === 200);
  check("sending the same value back is not a change", (await patch(sExec, { amount: 100000 })).status === 200);
  check("the owner without payments.manage can't change the value", (await patch(sExec, { amount: 90000 })).status === 403);
  const plan = [["Booking", 50], ["Production", 50], ["Before Installation", 0], ["Handover", 0]].map(([stage, percent]) => ({ stage, percent }));
  check("…or the schedule", (await patch(sExec, { stagePlan: plan })).status === 403);
  const why = await patch(sBoss, { amount: 80000 });
  check("a reason is required", why.status === 400 && why.body.code === "REASON_REQUIRED", why.body);
  check("…and nothing moved", (await Project.findById(id).lean())?.amount === 100000);
  check("changed with a reason", (await patch(sBoss, { amount: 80000, stagePlan: plan, reason: "Loft removed" })).status === 200);
  const t3 = await totals(id);
  check("recalculated, below what was received", t3.summary.contractValue === 80000 && t3.summary.balance === -5000.5 && t3.summary.status === "Fully Paid" && t3.summary.stages[0].expected === 40000, t3.summary);
  check("logged with old value, new value and reason", t3.history.some((h: { detail: string }) => ["₹1,00,000", "₹80,000", "Booking 30%", "Booking 50%", "Loft removed"].every((x) => h.detail.includes(x))), t3.history);
  const timeline = JSON.stringify((await api(sExec, "GET", `/api/customers/${customer._id}`)).body) + JSON.stringify((await api(sExec, "GET", `/api/projects?customer=${customer._id}`)).body);
  check("payment amounts don't reach someone without payments.view", !/45000|15000|85000|payment of/i.test(timeline));

  console.log("8. Overdue and the list");
  const late = await addProject({ amount: 1000, stagePlan: [["Booking", 30], ["Production", 40], ["Before Installation", 25], ["Handover", 5]].map(([stage, percent], i) => ({ stage, percent, dueDate: i ? null : "2026-12-10" })) });
  const row = (await list(sBoss)).body.rows.find((r: { _id: string }) => r._id === late.body.project._id);
  check("a passed due date is overdue", row?.hasOverdue === true && row.overdueAmount === 300 && row.nextDue.overdue === true, row);

  console.log("Statement (PDF)");
  const pdf = (s: Session | null, project = id, q = "") => api(s, "GET", `/api/projects/${project}/statement${q}`);
  const [shown, saved] = await Promise.all([pdf(sBoss), pdf(sBoss, id, "?download=1")]);
  check("opens in the browser as a PDF, never cached", shown.status === 200 && shown.headers.get("content-type") === "application/pdf" && String(shown.headers.get("content-disposition")).startsWith("inline") && String(shown.headers.get("cache-control")).includes("no-store") && Buffer.from(shown.body).subarray(0, 5).toString() === "%PDF-");
  check("downloads with the client's name", /^attachment; filename="Carol-InDecor-statement-ZZ-TEST-cust-.*\.pdf"$/.test(String(saved.headers.get("content-disposition"))), saved.headers.get("content-disposition"));
  check("statement refused: signed out, no permission, someone else's client", refused(await pdf(null)) && (await pdf(sExec)).status === 403 && (await pdf(sOther)).status === 404);

  console.log("9. Deleting projects");
  check("a project with payments can't be deleted", (await api(sBoss, "DELETE", `/api/projects/${id}`)).status === 409);
  const onlyCancelled = await addProject();
  const oc = onlyCancelled.body.project._id as string;
  const op = await record(oc, payment());
  await api(sBoss, "POST", `/api/projects/${oc}/payments/${op.body.payment._id}/cancel`, { reason: "Test" });
  check("…even when its only payment is cancelled", (await api(sBoss, "DELETE", `/api/projects/${oc}`)).status === 409);
  const spare = await addProject();
  const bulk = await api(sBoss, "POST", "/api/projects/bulk-delete", { ids: [id, oc, spare.body.project._id] });
  check("bulk delete keeps them and says so", bulk.body.deleted === 1 && bulk.body.withPayments === 2, bulk.body);
  check("…and really kept them", (await Project.countDocuments({ _id: { $in: [id, oc] } })) === 2);
  const single = await addProject();
  check("a project without payments still deletes", (await api(sExec, "DELETE", `/api/projects/${single.body.project._id}`)).status === 200);
  // Gone already, so not expected in the clean-up count.
  created.projects = created.projects.filter((x) => x !== spare.body.project._id && x !== single.body.project._id);
  created.auditlogs = (await (await import("@/models/AuditLog")).AuditLog.find({ recordId: { $in: [spare.body.project._id, single.body.project._id] } }, "_id").lean()).map((x) => String(x._id));

  const indexes = await Payment.collection.indexes();
  check("the unique key index exists in the database", indexes.some((i) => i.unique && "idempotencyKey" in i.key), indexes);
});
