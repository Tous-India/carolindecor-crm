import { config } from "dotenv";

// Honour an already-exported MONGODB_URI instead of letting .env.local win.
config({ path: ".env.local", override: false });

import { connectAndAnnounce, deleteByIds } from "./announceDb";

/**
 * End-to-end check of Phase 1 against a RUNNING dev server.
 *
 * Signs in as throwaway users through the real NextAuth flow and calls the
 * real routes, so permissions, scope and the shared counting are exercised
 * exactly as the browser would. Refuses to run against anything that looks
 * like production. Every record it creates is collected by _id and deleted
 * by _id at the end; the deleted/expected counts are printed.
 *
 *   npm run dev            (in another terminal; check which DB it announces)
 *   npx tsx scripts/verify-phase1.ts
 *   BASE_URL=http://localhost:3001 npx tsx scripts/verify-phase1.ts
 */

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
// Test data is created through this server's API, so it must be a local dev
// server — whose own database check (lib/db) only allows a database marked
// development. A deployed URL could be writing anywhere.
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) {
  console.error(`Refusing: BASE_URL must be a local server (http://localhost:<port>), got ${BASE}.`);
  process.exit(2);
}
// Clean website enquiries notify every admin, including any copied real
// account in the database. Those checks are skipped unless this flag says a
// person approved in-app notifications for this run (they are deleted by id).
const ALLOW_ADMIN_NOTIFICATIONS = process.argv.includes("--allow-admin-notifications");
const RUN = Date.now().toString(36);
const PASSWORD = `Verify-${RUN}-pw!`;

let failures = 0;
let passes = 0;
const skipped: string[] = [];
function check(label: string, ok: boolean, detail?: unknown) {
  if (ok) passes += 1;
  else failures += 1;
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${!ok && detail !== undefined ? `  →  ${JSON.stringify(detail)}` : ""}`);
}
function skip(label: string, why: string) {
  skipped.push(label);
  console.log(`  SKIP  ${label}  (${why})`);
}

/** A random valid Indian mobile, unique enough per run. */
function mobile() {
  return `9${Math.floor(100000000 + Math.random() * 899999999)}`;
}

type Session = { cookie: string; label: string };

async function signIn(email: string, label: string): Promise<Session> {
  const csrfRes = await fetch(`${BASE}/api/auth/csrf`);
  const jar = new Map<string, string>();
  const keep = (res: Response) => {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const [k, ...v] = pair.split("=");
      jar.set(k, v.join("="));
    }
  };
  keep(csrfRes);
  const { csrfToken } = await csrfRes.json();
  const res = await fetch(`${BASE}/api/auth/callback/credentials`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "),
    },
    body: new URLSearchParams({ csrfToken, email, password: PASSWORD, json: "true" }),
  });
  keep(res);
  const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  if (![...jar.keys()].some((k) => k.includes("session-token"))) {
    throw new Error(`sign-in failed for ${label} (status ${res.status})`);
  }
  return { cookie, label };
}

async function api(s: Session | null, path: string, init: RequestInit = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    redirect: "manual",
    headers: {
      ...(init.body && typeof init.body === "string" ? { "Content-Type": "application/json" } : {}),
      ...(s ? { cookie: s.cookie } : {}),
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {}
  return { status: res.status, body: body as Record<string, unknown> & Record<string, never> };
}

async function main() {
  const { mongoose, isProduction, conn } = await connectAndAnnounce("verify phase 1 (writes test data, cleans up by id)");
  if (isProduction) {
    console.error("Refusing to run: the target looks like production.");
    await mongoose.disconnect();
    process.exit(2);
  }

  // Confirm what is answering on the port before trusting a run.
  const ping = await fetch(`${BASE}/api/auth/csrf`).catch(() => null);
  if (!ping?.ok) throw new Error(`No server answering at ${BASE}`);
  console.log(`server    : ${BASE} (answering)\n`);

  const bcrypt = (await import("bcryptjs")).default;
  const { User } = await import("@/models/User");
  const { Lead } = await import("@/models/Lead");
  const { Customer } = await import("@/models/Customer");
  const { PERMISSION_KEYS } = await import("@/lib/permissions");

  const runStart = new Date();
  const created: Record<string, string[]> = {
    users: [],
    leads: [],
    customers: [],
    notifications: [],
    auditlogs: [],
    projects: [],
  };

  try {
    // --- users -------------------------------------------------------------
    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const mkUser = async (tag: string, role: "admin" | "manager" | "sales_executive", permissions: string[]) => {
      const u = await User.create({
        name: `ZZ TEST Verify ${tag} ${RUN}`,
        email: `verify-${tag}-${RUN}@example.test`,
        passwordHash,
        role,
        permissions,
        mustChangePassword: false,
        status: "active",
      });
      created.users.push(String(u._id));
      return u;
    };
    const admin = await mkUser("admin", "admin", [...PERMISSION_KEYS]);
    // A sales executive who may open Reports but sees only their own leads.
    const exec = await mkUser("exec", "sales_executive", [
      "leads.create",
      "customers.create",
      "projects.manage",
      "service_requests.manage",
      "reports.view",
    ]);
    // Another sales executive, without Reports.
    const other = await mkUser("other", "sales_executive", ["leads.create", "customers.create"]);
    // Sees everything, may delete and manage projects, but has NO edit_any:
    // read breadth must not turn into write breadth in bulk actions.
    const viewer = await mkUser("viewer", "manager", [
      "leads.view_all",
      "leads.delete",
      "customers.view_all",
      "customers.delete",
      "projects.manage",
    ]);

    // --- leads owned by `exec` --------------------------------------------
    const phones = {
      newLead: mobile(),
      wonUnconverted: mobile(),
      convertedEdited: mobile(),
      lost: mobile(),
      oldDoc: mobile(),
      spamOwned: mobile(),
      otherLead: mobile(),
      customerOnly: mobile(),
    };
    const mkLead = async (fields: Record<string, unknown>) => {
      const l = await Lead.create({ source: "Referral", createdBy: admin._id, ...fields });
      created.leads.push(String(l._id));
      return l;
    };
    const newLead = await mkLead({ name: `ZZ TEST New ${RUN}`, phone: phones.newLead, owner: exec._id, stage: "New" });
    await mkLead({ name: `ZZ TEST Won ${RUN}`, phone: phones.wonUnconverted, owner: exec._id, stage: "Won" });
    const convertedLead = await mkLead({ name: `ZZ TEST Conv ${RUN}`, phone: phones.convertedEdited, owner: exec._id, stage: "Contacted" });
    await mkLead({ name: `ZZ TEST Lost ${RUN}`, phone: phones.lost, owner: exec._id, stage: "Lost" });
    // A lead with today's follow-up that is spam: must not appear anywhere.
    await mkLead({
      name: `ZZ TEST Spam ${RUN}`,
      phone: phones.spamOwned,
      owner: exec._id,
      isSpam: true,
      spamReasons: ["manual"],
      nextFollowUpDate: new Date(),
    });
    // A pre-Phase-1 document: no phoneNormalized, no isSpam, formatted phone.
    const oldFormatted = `+91 ${phones.oldDoc.slice(0, 5)} ${phones.oldDoc.slice(5)}`;
    const raw = await Lead.collection.insertOne({
      name: `ZZ TEST Old ${RUN}`,
      phone: oldFormatted,
      source: "Walk-in",
      stage: "New",
      owner: exec._id,
      interestedIn: [],
      tags: [],
      activityLog: [],
      createdBy: admin._id,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    created.leads.push(String(raw.insertedId));
    // Someone else's lead.
    const otherLead = await mkLead({ name: `ZZ TEST Other ${RUN}`, phone: phones.otherLead, owner: other._id, stage: "New" });

    // Converted lead → customer, stage later edited away from Won.
    const convCustomer = await Customer.create({
      name: convertedLead.name,
      phone: phones.convertedEdited,
      convertedFromLead: convertedLead._id,
      owner: exec._id,
      createdBy: admin._id,
    });
    created.customers.push(String(convCustomer._id));
    const soloCustomer = await Customer.create({
      name: `ZZ TEST Customer ${RUN}`,
      phone: phones.customerOnly,
      owner: other._id,
      createdBy: admin._id,
    });
    created.customers.push(String(soloCustomer._id));

    const sAdmin = await signIn(String(admin.email), "admin");
    const sExec = await signIn(String(exec.email), "exec");
    const sOther = await signIn(String(other.email), "other");
    const sViewer = await signIn(String(viewer.email), "viewer");

    // --- 1. Dashboard and Reports agree -------------------------------------
    console.log("1. Counting (Dashboard = Reports, converted counted once, spam excluded)");
    const dashExec = await api(sExec, "/api/dashboard");
    const repExec = await api(sExec, "/api/reports/leads");
    const dm = dashExec.body.metrics as Record<string, number>;
    const rt = repExec.body.totals as Record<string, number>;
    check("exec: reports allowed (reports.view)", repExec.status === 200, repExec.status);
    // exec owns: New, Won, Converted(Contacted), Lost, Old = 5 (spam excluded)
    check("exec: all leads = 5", rt?.all === 5, rt);
    check("exec: won = 2 (stage Won + converted)", rt?.won === 2, rt);
    check("exec: lost = 1, open = 2", rt?.lost === 1 && rt?.open === 2, rt);
    check("exec: conversion = 40%", rt?.conversionRate === 40, rt);
    check("exec: dashboard all/open/won match reports", dm?.allLeads === rt?.all && dm?.openLeads === rt?.open && dm?.wonLeads === rt?.won, { dm, rt });
    const stageWon = (repExec.body.byStage as { stage: string; count: number }[]).find((s) => s.stage === "Won");
    check("exec: converted lead charted under Won", stageWon?.count === 2, stageWon);

    const dashAdmin = await api(sAdmin, "/api/dashboard");
    const repAdmin = await api(sAdmin, "/api/reports/leads");
    const am = dashAdmin.body.metrics as Record<string, number>;
    const ar = repAdmin.body.totals as Record<string, number>;
    check("admin: dashboard and reports agree on all/open/won/conversion",
      am?.allLeads === ar?.all && am?.openLeads === ar?.open && am?.wonLeads === ar?.won && am?.conversionRate === ar?.conversionRate,
      { am, ar });
    const stageSum = (dashAdmin.body.leadsByStage as { count: number }[]).reduce((a, s) => a + s.count, 0);
    check("admin: stage bars sum to All Leads", stageSum === am?.allLeads, { stageSum, all: am?.allLeads });

    const repOther = await api(sOther, "/api/reports/leads");
    check("other (no reports.view): reports API refuses", repOther.status === 403, repOther.status);

    // --- 2. Search ----------------------------------------------------------
    console.log("2. Search (server-side, scoped, finds Won)");
    const s1 = await api(sExec, `/api/leads?q=${phones.wonUnconverted.slice(-6)}`);
    check("finds a Won lead by part of its mobile", (s1.body.leads as { phone: string }[])?.some((l) => l.phone === phones.wonUnconverted), s1.body);
    const s2 = await api(sExec, `/api/leads?q=${encodeURIComponent("+91 " + phones.oldDoc.slice(0, 5))}`);
    check("finds an un-backfilled record by a +91 partial", (s2.body.leads as { name: string }[])?.some((l) => l.name === `ZZ TEST Old ${RUN}`), s2.body);
    const s3 = await api(sExec, `/api/leads?q=${phones.otherLead}`);
    check("does NOT find someone else's lead without view_all", (s3.body.leads as unknown[])?.length === 0, s3.body);
    const s4 = await api(sAdmin, `/api/leads?q=${phones.otherLead}`);
    check("admin (view_all) does find it", (s4.body.leads as unknown[])?.length === 1, s4.body);
    const s5 = await api(sExec, `/api/leads?q=ZZ%20TEST%20Conv%20${RUN}`);
    check("finds a converted lead by name", (s5.body.leads as unknown[])?.length === 1, s5.body);
    const s6 = await api(sExec, `/api/leads?q=ZZ%20TEST%20Spam%20${RUN}`);
    check("search on the working list leaves spam out", (s6.body.leads as unknown[])?.length === 0, s6.body);
    const s7 = await api(sExec, `/api/leads?q=ZZ%20TEST%20&source=Walk-in`);
    check("search combines with filters", (s7.body.leads as { name: string }[])?.every((l) => l.name.startsWith("ZZ TEST Old")) && (s7.body.leads as unknown[]).length === 1, s7.body);
    const c1 = await api(sAdmin, `/api/customers?q=${phones.customerOnly.slice(-5)}`);
    check("customer search by mobile", (c1.body.customers as unknown[])?.length === 1, c1.body);
    const c2 = await api(sExec, `/api/customers?q=ZZ%20TEST%20Customer%20${RUN}`);
    check("customer search respects scope", (c2.body.customers as unknown[])?.length === 0, c2.body);
    const list = await api(sExec, "/api/leads");
    const names = (list.body.leads as { name: string }[]).map((l) => l.name);
    check("working list (no search) still hides Won and converted", !names.includes(`ZZ TEST Won ${RUN}`) && !names.includes(`ZZ TEST Conv ${RUN}`), names);

    // --- 3. Duplicates ------------------------------------------------------
    console.log("3. Duplicate mobile check");
    const dupBody = { name: `ZZ TEST Dup ${RUN}`, phone: `0${phones.otherLead.slice(0, 5)}-${phones.otherLead.slice(5)}`, source: "Referral" };
    const d1 = await api(sExec, "/api/leads", { method: "POST", body: JSON.stringify(dupBody) });
    check("409 on a known number in another format", d1.status === 409, d1.status);
    const d1m = d1.body.duplicates as Record<string, unknown>[];
    check("exec sees only that it exists — no name, no id", d1m?.length === 1 && d1m[0].visible === false && !JSON.stringify(d1m).includes("Other"), d1m);
    const d2 = await api(sAdmin, "/api/leads", { method: "POST", body: JSON.stringify(dupBody) });
    const d2m = d2.body.duplicates as Record<string, unknown>[];
    check("admin sees the match with name and link", d2.status === 409 && d2m?.[0]?.visible === true && d2m?.[0]?.name === `ZZ TEST Other ${RUN}`, d2.body);
    const d3 = await api(sExec, "/api/leads", { method: "POST", body: JSON.stringify({ ...dupBody, allowDuplicate: true }) });
    check("Save anyway creates it", d3.status === 201, d3.status);
    const dupLeadId = String((d3.body.lead as { _id: string })?._id);
    if (d3.status === 201) created.leads.push(dupLeadId);
    const d4 = await api(sExec, `/api/leads/${newLead._id}`, { method: "PATCH", body: JSON.stringify({ name: "ZZ TEST New renamed " + RUN, phone: phones.newLead }) });
    check("editing without changing the number doesn't warn", d4.status === 200, d4.status);
    const d5 = await api(sExec, `/api/leads/${convertedLead._id}`, { method: "PATCH", body: JSON.stringify({ phone: `+91${phones.convertedEdited}` }) });
    check("a lead isn't a duplicate of its own customer", d5.status === 200, d5.body);
    const d6 = await api(sAdmin, "/api/customers", { method: "POST", body: JSON.stringify({ name: "ZZ TEST C dup", phone: phones.customerOnly }) });
    check("customer add warns too", d6.status === 409, d6.status);

    // Import preview: an existing number, and a repeat inside the file.
    const csv = `Name,Phone,Source\nRow A,${phones.otherLead},Referral\nRow B,9${RUN.length}11122233,Referral\nRow C,+91 9${RUN.length}11122233,Referral\n`;
    const form = new FormData();
    form.append("file", new Blob([csv], { type: "text/csv" }), "verify.csv");
    const ip = await fetch(`${BASE}/api/leads/import/preview`, { method: "POST", body: form, headers: { cookie: sExec.cookie } });
    const ipb = await ip.json();
    check("import preview flags the existing number and the in-file repeat", JSON.stringify(ipb.duplicateRows) === "[2,4]", ipb.duplicateRows);
    check("import preview hides the other owner's record", ipb.duplicateDetails?.["2"]?.matches?.[0]?.visible === false && ipb.duplicateDetails?.["4"]?.inFile === true, ipb.duplicateDetails);

    // --- 4. Website intake --------------------------------------------------
    console.log("4. Website intake (spam kept, clean-only merge, duplicate flag)");
    const key = process.env.LEAD_INTAKE_API_KEY;
    if (!key) throw new Error("LEAD_INTAKE_API_KEY is not set in .env.local");
    const intake = (body: Record<string, unknown>) =>
      api(null, "/api/public/leads", {
        method: "POST",
        body: JSON.stringify(body),
        headers: { "x-api-key": key, "x-forwarded-for": `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` },
      });
    const intakePhones = { honey: mobile(), link: mobile(), clean: mobile() };
    const trackByPhone = async (p: string) => {
      const found = await Lead.find({ phoneNormalized: p }, "_id").lean();
      for (const f of found) if (!created.leads.includes(String(f._id))) created.leads.push(String(f._id));
      return found;
    };

    const i1 = await intake({ name: "ZZ TEST Honey", phone: intakePhones.honey, website: "autofilled" });
    const honey = await Lead.findOne({ phoneNormalized: intakePhones.honey }).lean();
    await trackByPhone(intakePhones.honey);
    check("honeypot hit is saved as spam, not dropped", i1.status === 201 && honey?.isSpam === true && honey?.spamReasons?.includes("honeypot"), { status: i1.status, honey: honey?.spamReasons });
    check("…and the response looks like any other", i1.body.ok === true && !("spam" in i1.body), i1.body);

    await intake({ name: "ZZ TEST Link", phone: `+91 ${intakePhones.link}`, message: "cheap SEO at www.rank.example.xyz" });
    const linky = await Lead.findOne({ phoneNormalized: intakePhones.link }).lean();
    await trackByPhone(intakePhones.link);
    check("link in message → spam with reason", linky?.isSpam === true && linky?.spamReasons?.includes("link_in_message"), linky?.spamReasons);

    const i3 = await intake({ name: "ZZ TEST Bad", phone: "12345", message: `bad ${RUN}` });
    const bad = await Lead.findOne({ name: "ZZ TEST Bad", phone: "12345", createdAt: { $gte: new Date(Date.now() - 60_000) } }).lean();
    if (bad) created.leads.push(String(bad._id));
    check("invalid mobile is saved (not rejected) and flagged", i3.status === 201 && bad?.isSpam === true && bad?.spamReasons?.includes("invalid_mobile"), { status: i3.status, bad: bad?.spamReasons });

    // A CLEAN website enquiry notifies every admin. If this database holds an
    // admin who isn't one of this run's throwaway users (a copy of a real
    // account), those checks are skipped: no notification may reach a real
    // person, even in a development database.
    const { Notification } = await import("@/models/Notification");
    const realAdmins = await User.countDocuments({ role: "admin", _id: { $nin: created.users } });
    const honeyAll = await trackByPhone(intakePhones.honey);
    if (realAdmins > 0 && !ALLOW_ADMIN_NOTIFICATIONS) {
      for (const label of [
        "clean enquiry is never merged into a spam lead",
        "a repeat clean enquiry within 24h merges",
        "a number already on a customer is flagged as a duplicate",
        "…and the timeline note doesn't name the customer",
        "clean website leads do notify",
        "admin opening it sees which customer",
      ]) skip(label, `${realAdmins} non-test admin(s) in this database would be notified`);
      const notes = await Notification.find({ link: { $in: [honey?._id, linky?._id, bad?._id].filter(Boolean).map((id) => `/leads?lead=${id}`) } }, "_id").lean();
      for (const n of notes) created.notifications.push(String(n._id));
      check("no notification for spam leads", notes.length === 0, notes);
    } else {
      // A clean enquiry using the honeypot lead's number must NOT merge into it.
      const i4 = await intake({ name: "ZZ TEST Real", phone: intakePhones.honey });
      const honeyBoth = await trackByPhone(intakePhones.honey);
      check("clean enquiry is never merged into a spam lead", i4.status === 201 && honeyBoth.length === 2, { status: i4.status, count: honeyBoth.length });

      const i5 = await intake({ name: "ZZ TEST Clean", phone: intakePhones.clean });
      const i6 = await intake({ name: "ZZ TEST Clean again", phone: `0${intakePhones.clean}` });
      const cleanAll = await trackByPhone(intakePhones.clean);
      check("a repeat clean enquiry within 24h merges", i5.status === 201 && i6.body.deduplicated === true && cleanAll.length === 1, { i5: i5.status, i6: i6.body, n: cleanAll.length });

      await intake({ name: "ZZ TEST Existing customer", phone: phones.customerOnly });
      const dupIntake = await Lead.findOne({ name: "ZZ TEST Existing customer", phoneNormalized: phones.customerOnly }).lean();
      if (dupIntake) created.leads.push(String(dupIntake._id));
      check("a number already on a customer is flagged as a duplicate", dupIntake?.duplicateOf?.kind === "customer" && String(dupIntake?.duplicateOf?.id) === String(soloCustomer._id), dupIntake?.duplicateOf);
      check("…and the timeline note doesn't name the customer", !JSON.stringify(dupIntake?.activityLog ?? []).includes("ZZ TEST Customer"), dupIntake?.activityLog);

      // Notifications: spam must not notify; clean ones do. Collect for cleanup.
      const intakeIds = [honey?._id, linky?._id, bad?._id, ...honeyBoth.map((h) => h._id), ...cleanAll.map((c) => c._id), dupIntake?._id].filter(Boolean);
      const notes = await Notification.find({ link: { $in: intakeIds.map((id) => `/leads?lead=${id}`) } }, "_id link").lean();
      for (const n of notes) created.notifications.push(String(n._id));
      const notified = new Set(notes.map((n) => n.link));
      check("no notification for spam leads", ![honey?._id, linky?._id, bad?._id].some((id) => notified.has(`/leads?lead=${id}`)), [...notified]);
      check("clean website leads do notify", cleanAll.every((c) => notified.has(`/leads?lead=${c._id}`)), [...notified]);

      // Resolution on read, per viewer.
      const asAdmin = await api(sAdmin, `/api/leads/${dupIntake?._id}`);
      const dupInfo = (asAdmin.body.lead as { duplicate?: Record<string, unknown> })?.duplicate;
      check("admin opening it sees which customer", dupInfo?.visible === true && dupInfo?.name === `ZZ TEST Customer ${RUN}`, dupInfo);
    }
    void honeyAll;

    // --- 5. Spam view and actions ------------------------------------------
    console.log("5. Spam view, count and actions");
    const sc = await api(sAdmin, "/api/leads/spam-count");
    check("spam count includes the new spam (admin)", (sc.body.count as number) >= 4, sc.body);
    const sv = await api(sAdmin, `/api/leads?view=spam&q=${intakePhones.link}`);
    check("Spam view lists spam", (sv.body.leads as unknown[])?.length === 1, sv.body);
    const wl = await api(sAdmin, `/api/leads?q=${intakePhones.link}`);
    check("working list excludes it", (wl.body.leads as unknown[])?.length === 0, wl.body);
    const fu = await api(sExec, "/api/leads/followups?window=today");
    check("spam with today's follow-up is not in Follow-ups", !(fu.body.leads as { name: string }[])?.some((l) => l.name === `ZZ TEST Spam ${RUN}`), fu.body.counts);

    const before1 = await api(sExec, "/api/reports/leads");
    const m1 = await api(sExec, `/api/leads/${newLead._id}/spam`, { method: "POST", body: JSON.stringify({ spam: true }) });
    check("owner can mark own lead as spam", m1.status === 200 && (m1.body.lead as { isSpam: boolean })?.isSpam === true, m1.status);
    const after1 = await api(sExec, "/api/reports/leads");
    const allBefore = (before1.body.totals as { all: number })?.all;
    const allAfter = (after1.body.totals as { all: number })?.all;
    check("…and it leaves the counts (one fewer)", allAfter === allBefore - 1, { allBefore, allAfter });
    const m2 = await api(sExec, `/api/leads/${newLead._id}/spam`, { method: "POST", body: JSON.stringify({ spam: false }) });
    check("Not spam puts it back", m2.status === 200 && (m2.body.lead as { isSpam: boolean })?.isSpam === false, m2.status);
    const m3 = await api(sExec, `/api/leads/${convertedLead._id}/spam`, { method: "POST", body: JSON.stringify({ spam: true }) });
    check("a converted lead can't be marked spam", m3.status === 409, m3.status);
    const m4 = await api(sOther, `/api/leads/${newLead._id}/spam`, { method: "POST", body: JSON.stringify({ spam: true }) });
    check("someone else can't touch the lead (out of scope)", m4.status === 404, m4.status);
    const logged = await Lead.findById(newLead._id, "activityLog").lean();
    check("both spam actions are on the timeline", (logged?.activityLog ?? []).filter((a) => /spam/i.test(a.text)).length === 2, logged?.activityLog?.map((a) => a.text));
    const cv = await api(sAdmin, `/api/leads/${linky?._id}/convert`, { method: "POST" });
    check("converting a spam lead is refused", cv.status === 409, cv.status);

    // --- 6. Logging ----------------------------------------------------------
    console.log("6. Stage and deletion logging");
    const bu = await api(sExec, "/api/leads/bulk-update", { method: "POST", body: JSON.stringify({ ids: [String(newLead._id)], operation: { type: "stage", stage: "Lost", lostReason: "Competitor" } }) });
    const afterBulk = await Lead.findById(newLead._id, "stage lostAt activityLog").lean();
    check("bulk stage change applies", bu.status === 200 && afterBulk?.stage === "Lost" && !!afterBulk?.lostAt, { status: bu.status, stage: afterBulk?.stage });
    check("bulk stage change is logged per lead", (afterBulk?.activityLog ?? []).some((a) => a.text === "Stage changed from New to Lost (bulk update) — Competitor"), afterBulk?.activityLog?.map((a) => a.text));
    const toWon = await api(sExec, `/api/leads/${newLead._id}`, { method: "PATCH", body: JSON.stringify({ stage: "Won", finalDealValue: 100000 }) });
    const won = await Lead.findById(newLead._id, "wonAt lostAt").lean();
    check("moving to Won sets wonAt and clears lostAt", toWon.status === 200 && !!won?.wonAt && won?.lostAt === null, won);

    const { AuditLog } = await import("@/models/AuditLog");
    const del = await api(sAdmin, `/api/leads/${dupLeadId}`, { method: "DELETE" });
    const audit = await AuditLog.findOne({ recordId: dupLeadId, action: "lead_deleted" }).lean();
    if (audit) created.auditlogs.push(String(audit._id));
    check("deleting a lead writes an audit row", del.status === 200 && audit?.recordLabel === `ZZ TEST Dup ${RUN}`, audit);
    if (del.status === 200) created.leads = created.leads.filter((id) => id !== dupLeadId);

    // Old document still renders and counts.
    const oldOne = await api(sExec, `/api/leads/${raw.insertedId}`);
    check("a pre-Phase-1 document opens fine", oldOne.status === 200, oldOne.status);

    // --- 7. Bulk actions and exports respect ownership -----------------------
    console.log("7. Bulk actions and exports never reach someone else's records");
    const { Project } = await import("@/models/Project");
    const mkProject = async (customer: InstanceType<typeof Customer>["_id"]) => {
      const p = await Project.create({ customer, type: "Modular Kitchen", amount: 100000, projectDate: new Date(), createdBy: admin._id });
      created.projects.push(String(p._id));
      return p;
    };
    const projOther = await mkProject(soloCustomer._id); // other's customer
    const projOwn = await mkProject(convCustomer._id); // exec's customer
    const otherId = String(otherLead._id);
    const bulkLead = (s: Session, operation: object, ids = [otherId]) =>
      api(s, "/api/leads/bulk-update", { method: "POST", body: JSON.stringify({ ids, operation }) });
    const otherUntouched = async () => {
      const l = await Lead.findById(otherLead._id, "stage isHot nextFollowUpDate owner").lean();
      return !!l && l.stage === "New" && !l.isHot && !l.nextFollowUpDate && String(l.owner) === String(other._id);
    };

    const b1 = await bulkLead(sExec, { type: "stage", stage: "Lost", lostReason: "Competitor" });
    check("exec: bulk stage on someone else's lead is skipped", b1.status === 200 && b1.body.skipped === 1 && b1.body.changed === 0, b1.body);
    const b2 = await bulkLead(sExec, { type: "hot", isHot: true });
    const b3 = await bulkLead(sExec, { type: "followUpDate", date: new Date().toISOString() });
    check("exec: bulk hot / follow-up on someone else's lead are skipped", b2.body.skipped === 1 && b3.body.skipped === 1, { b2: b2.body, b3: b3.body });
    const b4 = await bulkLead(sExec, { type: "owner", owner: String(exec._id) });
    check("exec: bulk reassign refused (no team.reassign)", b4.status === 403, b4.status);
    const b5 = await bulkLead(sExec, { type: "delete" });
    check("exec: bulk lead delete refused (no leads.delete)", b5.status === 403, b5.status);
    const b6 = await bulkLead(sViewer, { type: "stage", stage: "Lost", lostReason: "Competitor" });
    const b7 = await bulkLead(sViewer, { type: "delete" });
    check("view_all without edit_any: bulk stage and delete on others' leads skipped", b6.body.skipped === 1 && b7.body.skipped === 1 && b7.body.changed === 0, { b6: b6.body, b7: b7.body });
    check("…and the lead is exactly as it was", await otherUntouched());

    const bulkCustomer = (s: Session, operation: object) =>
      api(s, "/api/customers/bulk-update", { method: "POST", body: JSON.stringify({ ids: [String(soloCustomer._id)], operation }) });
    const c1b = await bulkCustomer(sExec, { type: "delete" });
    const c2b = await bulkCustomer(sExec, { type: "owner", owner: String(exec._id) });
    check("exec: bulk customer delete / reassign refused", c1b.status === 403 && c2b.status === 403, [c1b.status, c2b.status]);
    const c3b = await bulkCustomer(sViewer, { type: "delete" });
    check("view_all without edit_any: bulk customer delete skipped", c3b.status === 200 && c3b.body.skipped === 1 && c3b.body.changed === 0, c3b.body);
    const soloStill = await Customer.findById(soloCustomer._id, "owner").lean();
    check("…and the customer is untouched", String(soloStill?.owner) === String(other._id), soloStill);

    const pb1 = await api(sViewer, "/api/projects/bulk-delete", { method: "POST", body: JSON.stringify({ ids: [String(projOther._id)] }) });
    check("view_all without edit_any: bulk project delete skipped (was the bug)", pb1.status === 200 && pb1.body.deleted === 0 && pb1.body.skipped === 1, pb1.body);
    const pb2 = await api(sExec, "/api/projects/bulk-delete", { method: "POST", body: JSON.stringify({ ids: [String(projOther._id), String(projOwn._id)] }) });
    const ownGone = !(await Project.exists({ _id: projOwn._id }));
    const otherKept = !!(await Project.exists({ _id: projOther._id }));
    check("exec: mixed project selection deletes own, skips other's", pb2.status === 200 && pb2.body.deleted === 1 && pb2.body.skipped === 1 && ownGone && otherKept, pb2.body);
    if (ownGone) created.projects = created.projects.filter((id) => id !== String(projOwn._id));
    const projAudits = await AuditLog.find({ recordId: { $in: [projOwn._id, projOther._id] } }, "_id recordId").lean();
    created.auditlogs.push(...projAudits.map((a) => String(a._id)));
    check("only the deleted project is in the audit log", projAudits.length === 1 && String(projAudits[0].recordId) === String(projOwn._id), projAudits);

    const exAll = await api(sExec, "/api/leads/export?scope=all&format=csv");
    const exAllText = String(exAll.body);
    check("exec: \"All\" leads export has own leads only", exAll.status === 200 && exAllText.includes(`ZZ TEST Lost ${RUN}`) && !exAllText.includes(`ZZ TEST Other ${RUN}`), exAll.status);
    const exView = String((await api(sExec, `/api/leads/export?scope=view&format=csv&owner=${other._id}&q=${encodeURIComponent(`ZZ TEST Other ${RUN}`)}`)).body);
    check("exec: view export can't be pointed at another owner", !exView.includes(`ZZ TEST Other ${RUN}`));
    const exCust = String((await api(sExec, "/api/customers/export?scope=all&format=csv")).body);
    check("exec: \"All\" customers export has own customers only", exCust.includes(`ZZ TEST Conv ${RUN}`) && !exCust.includes(`ZZ TEST Customer ${RUN}`));
    const exOther = String((await api(sOther, "/api/leads/export?scope=all&format=csv")).body);
    check("other: \"All\" leads export doesn't contain exec's leads", exOther.includes(`ZZ TEST Other ${RUN}`) && !exOther.includes(`ZZ TEST Lost ${RUN}`));
    void otherLead;

    // --- 8. Client Type left on "Select" ------------------------------------
    console.log("8. Client Type (blank is fine, a wrong value is a 400, never a 500)");
    const newLeadBody = (clientType: unknown, tag: string) =>
      JSON.stringify({ name: `ZZ TEST CT ${tag} ${RUN}`, phone: mobile(), source: "Referral", clientType });
    const ct1 = await api(sExec, "/api/leads", { method: "POST", body: newLeadBody("", "blank") });
    const ct1Id = (ct1.body.lead as { _id?: string })?._id;
    if (ct1Id) created.leads.push(String(ct1Id));
    const ct1Doc = ct1Id ? await Lead.findById(ct1Id, "clientType").lean() : null;
    check("add lead with Client Type left blank → 201, saved without one", ct1.status === 201 && !!ct1Doc && !ct1Doc.clientType, { status: ct1.status, body: ct1.body });
    const ct2 = await api(sExec, "/api/leads", { method: "POST", body: newLeadBody("Homeowner", "home") });
    const ct2Id = (ct2.body.lead as { _id?: string })?._id;
    if (ct2Id) created.leads.push(String(ct2Id));
    const ct2Doc = ct2Id ? await Lead.findById(ct2Id, "clientType").lean() : null;
    check("add lead with Client Type Homeowner → saved as Homeowner", ct2.status === 201 && ct2Doc?.clientType === "Homeowner", { status: ct2.status });
    const ct3 = await api(sExec, "/api/leads", { method: "POST", body: newLeadBody("Spaceship", "bad") });
    const ct3Id = (ct3.body.lead as { _id?: string })?._id;
    if (ct3Id) created.leads.push(String(ct3Id));
    check("add lead with an unknown Client Type → 400 with a readable message", ct3.status === 400 && /not valid/.test(String(ct3.body.error)), ct3.body);
    if (ct2Id) {
      const ct4 = await api(sExec, `/api/leads/${ct2Id}`, { method: "PATCH", body: JSON.stringify({ clientType: "" }) });
      const ct4Doc = await Lead.findById(ct2Id, "clientType").lean();
      check("editing a lead back to Select clears it → 200", ct4.status === 200 && !ct4Doc?.clientType, { status: ct4.status, body: ct4.body });
      const ct5 = await api(sExec, `/api/leads/${ct2Id}`, { method: "PATCH", body: JSON.stringify({ clientType: "Spaceship" }) });
      check("editing a lead to an unknown Client Type → 400", ct5.status === 400, ct5.status);
    }
    const ct6 = await api(sExec, "/api/customers", { method: "POST", body: JSON.stringify({ name: `ZZ TEST CT customer ${RUN}`, phone: mobile(), clientType: "" }) });
    const ct6Id = (ct6.body.customer as { _id?: string })?._id;
    if (ct6Id) created.customers.push(String(ct6Id));
    check("add customer with Client Type left blank → 201", ct6.status === 201, { status: ct6.status, body: ct6.body });
    const ct7 = await api(sAdmin, `/api/customers/${soloCustomer._id}`, { method: "PATCH", body: JSON.stringify({ clientType: "" }) });
    check("editing a customer with Client Type blank → 200", ct7.status === 200, { status: ct7.status, body: ct7.body });
    const ct8 = await api(sAdmin, `/api/customers/${soloCustomer._id}`, { method: "PATCH", body: JSON.stringify({ clientType: "Spaceship" }) });
    check("editing a customer to an unknown Client Type → 400", ct8.status === 400, ct8.status);

    // --- 9. Nobody outside this run was notified ----------------------------
    const strayNotes = await Notification.find({ createdAt: { $gte: runStart }, recipient: { $nin: created.users } }, "_id link").lean();
    if (ALLOW_ADMIN_NOTIFICATIONS) {
      console.log("9. Notifications outside this run's users are only about this run's leads");
      const ours = new Set(created.leads.map((id) => `/leads?lead=${id}`));
      for (const n of strayNotes) if (!created.notifications.includes(String(n._id))) created.notifications.push(String(n._id));
      check("every notification to a non-test user is about a lead this run created (and is deleted below)", strayNotes.every((n) => ours.has(String(n.link))), strayNotes.map((n) => n.link));
      console.log(`  notifications written to non-test users: ${strayNotes.length}`);
    } else {
      console.log("9. Notifications reached only this run's throwaway users");
      check("no notification went to a user outside this run", strayNotes.length === 0, strayNotes.length);
    }
  } finally {
    console.log("\n--- cleanup (by id) ---");
    // Side records the routes wrote about this run's records (notifications
    // to its users or about its leads, audit rows about its records): their
    // ids are collected here and deleted by id like everything else.
    try {
      const { Notification } = await import("@/models/Notification");
      const { AuditLog } = await import("@/models/AuditLog");
      const add = (key: string, ids: string[]) => {
        for (const id of ids) if (!created[key].includes(id)) created[key].push(id);
      };
      const notes = await Notification.find(
        { $or: [{ link: { $in: created.leads.map((id) => `/leads?lead=${id}`) } }, { recipient: { $in: created.users } }] },
        "_id"
      ).lean();
      add("notifications", notes.map((n) => String(n._id)));
      const audits = await AuditLog.find({ recordId: { $in: [...created.leads, ...created.customers, ...created.projects] } }, "_id").lean();
      add("auditlogs", audits.map((a) => String(a._id)));
    } catch (err) {
      console.error("  could not collect side records:", err instanceof Error ? err.message : err);
      failures += 1;
    }
    const report = await deleteByIds(conn as never, created);
    const short = Object.values(report).some((r) => r.deleted !== r.expected);
    if (short) failures += 1;
    await mongoose.disconnect();
  }

  console.log(`\npassed: ${passes}   failed: ${failures}   skipped: ${skipped.length}`);
  console.log(failures === 0 ? "ALL CHECKS PASSED" : `${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack : err);
  process.exit(1);
});
