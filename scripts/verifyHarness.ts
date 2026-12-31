/**
 * What the Phase 2 end-to-end checks share: signing in through the real
 * NextAuth flow, calling the real routes, and remembering every record made
 * so it can be deleted by its exact id.
 */
import { config } from "dotenv";

// Honour an already-exported MONGODB_URI instead of letting .env.local win.
config({ path: ".env.local", override: false });

import { connectAndAnnounce, deleteByIds, redactSecrets } from "./announceDb";

export const BASE = process.env.BASE_URL ?? "http://localhost:3000";
export const RUN = Date.now().toString(36);
export const PASSWORD = `Verify-${RUN}-pw!`;

export function requireLocalServer() {
  if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) {
    console.error(`Refusing: BASE_URL must be a local server (http://localhost:<port>), got ${BASE}.`);
    process.exit(2);
  }
}

export const tally = { passes: 0, failures: 0 };
export function check(label: string, ok: unknown, detail?: unknown) {
  if (ok) tally.passes += 1;
  else tally.failures += 1;
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${!ok && detail !== undefined ? `  →  ${JSON.stringify(detail)}` : ""}`);
}

export function mobile() {
  return `9${Math.floor(100000000 + Math.random() * 899999999)}`;
}

export type Session = { cookie: string };

export async function signIn(email: string): Promise<Session> {
  const jar = new Map<string, string>();
  const keep = (res: Response) => {
    for (const c of res.headers.getSetCookie()) {
      const [k, ...v] = c.split(";")[0].split("=");
      jar.set(k, v.join("="));
    }
  };
  const cookies = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const csrf = await fetch(`${BASE}/api/auth/csrf`);
  keep(csrf);
  const { csrfToken } = await csrf.json();
  const res = await fetch(`${BASE}/api/auth/callback/credentials`, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/x-www-form-urlencoded", cookie: cookies() },
    body: new URLSearchParams({ csrfToken, email, password: PASSWORD, json: "true" }),
  });
  keep(res);
  if (![...jar.keys()].some((k) => k.includes("session-token"))) {
    throw new Error(`sign-in failed (status ${res.status})`);
  }
  return { cookie: cookies() };
}

export type ApiResult = {
  status: number;
  // The checks reach into many response shapes; a wrong guess fails the check.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  body: any;
  headers: Headers;
};

export async function api(
  s: Session | null,
  method: "GET" | "POST" | "PATCH" | "DELETE" | "PUT",
  path: string,
  body?: unknown
): Promise<ApiResult> {
  const form = body instanceof FormData;
  const res = await fetch(`${BASE}${path}`, {
    method,
    redirect: "manual",
    headers: {
      ...(body !== undefined && !form ? { "Content-Type": "application/json" } : {}),
      ...(s ? { cookie: s.cookie } : {}),
    },
    body: body === undefined ? undefined : form ? (body as FormData) : JSON.stringify(body),
  });
  const buffer = Buffer.from(await res.arrayBuffer());
  let parsed: unknown = buffer;
  try {
    parsed = JSON.parse(buffer.toString("utf8"));
  } catch {}
  return { status: res.status, body: parsed, headers: res.headers };
}

export async function makeUser(
  created: Record<string, string[]>,
  tag: string,
  role: "admin" | "manager" | "sales_executive",
  permissions: readonly string[]
) {
  const bcrypt = (await import("bcryptjs")).default;
  const { User } = await import("@/models/User");
  const user = await User.create({
    name: `ZZ TEST ${tag} ${RUN}`,
    email: `verify-${tag}-${RUN}@example.test`,
    passwordHash: await bcrypt.hash(PASSWORD, 10),
    role,
    permissions: [...permissions] as never,
    mustChangePassword: false,
    status: "active",
  });
  (created.users ??= []).push(String(user._id));
  return user;
}

type Connection = Parameters<typeof deleteByIds>[0];

/** Live document counts, to show a run left the database as it found it. */
export async function countAll(conn: { db?: unknown }) {
  const db = conn.db as {
    listCollections: () => { toArray: () => Promise<{ name: string }[]> };
    collection: (n: string) => { countDocuments: () => Promise<number> };
  };
  const names = (await db.listCollections().toArray()).map((c) => c.name).sort();
  const counts = await Promise.all(names.map((n) => db.collection(n).countDocuments()));
  // An empty collection is one Mongoose has just made room for, not data.
  return Object.fromEntries(names.map((n, i) => [n, counts[i]] as const).filter(([, c]) => c > 0));
}

/** Deletes every remembered record by id, and fails the run if a count is off. */
export async function cleanUp(conn: Connection, created: Record<string, string[]>) {
  console.log("\n--- cleanup (by id) ---");
  const { Notification } = await import("@/models/Notification");
  const { AuditLog } = await import("@/models/AuditLog");
  const users = created.users ?? [];
  // Side records the routes wrote for this run: ids first, then deleted by id.
  const notes = await Notification.find(
    { $or: [{ recipient: { $in: users } }, { createdBy: { $in: users } }] },
    "_id recipient"
  ).lean();
  check(
    "no notification reached anyone outside this run",
    notes.every((n) => users.includes(String(n.recipient)))
  );
  for (const key of Object.keys(created)) created[key] = [...new Set(created[key])];
  const records = Object.values(created).flat();
  const audits = await AuditLog.find({ recordId: { $in: records } }, "_id").lean();
  const report = await deleteByIds(conn, {
    ...created,
    notifications: notes.map((n) => String(n._id)),
    auditlogs: [...new Set([...(created.auditlogs ?? []), ...audits.map((a) => String(a._id))])],
  });
  for (const [name, r] of Object.entries(report)) {
    if (r.expected) check(`${name}: deleted ${r.deleted} of ${r.expected}`, r.deleted === r.expected);
  }
}

/** Runs one set of checks with throwaway records and always cleans up. */
export async function runChecks(
  label: string,
  body: (created: Record<string, string[]>) => Promise<void>
) {
  requireLocalServer();
  const { mongoose, isProduction, conn } = await connectAndAnnounce(label);
  if (isProduction) {
    await mongoose.disconnect();
    throw new Error("Refusing to run: the target is not marked development.");
  }
  const ping = await fetch(`${BASE}/api/auth/csrf`).catch(() => null);
  if (!ping?.ok) throw new Error(`No server answering at ${BASE}`);
  const before = await countAll(conn);
  const created: Record<string, string[]> = {};
  try {
    await body(created);
  } catch (err) {
    check("the run finished", false, redactSecrets(err instanceof Error ? (err.stack ?? err.message) : String(err)));
  } finally {
    await cleanUp(conn as never, created);
    const after = await countAll(conn);
    check("every collection has the count it started with", JSON.stringify(before) === JSON.stringify(after), { before, after });
    await mongoose.disconnect();
  }
  console.log(`\npassed: ${tally.passes}   failed: ${tally.failures}`);
  process.exit(tally.failures ? 1 : 0);
}

/** First sheet as objects keyed by header. Independent of the app's own reader. */
export async function readXlsx(file: unknown, sheet = 0): Promise<Record<string, unknown>[]> {
  const ExcelJS = (await import("exceljs")).default;
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(new Uint8Array(file as Buffer).buffer as ArrayBuffer);
  const rows: unknown[][] = [];
  book.worksheets[sheet].eachRow((r) => void rows.push((r.values as unknown[]).slice(1)));
  const [headers = [], ...body] = rows;
  return body.map((r) => Object.fromEntries(headers.map((h, i) => [String(h), r[i] ?? ""])));
}
