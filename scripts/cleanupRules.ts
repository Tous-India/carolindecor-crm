/**
 * The rules behind scripts/cleanup-sample-data.ts, kept pure so they are
 * unit-tested (tests/cleanupRules.test.ts).
 */

/** The only collections the cleanup may delete from, children first. */
export const CLEANABLE = [
  "notifications",
  "auditlogs",
  "servicerequests",
  "projects",
  "customers",
  "leads",
] as const;
export type Cleanable = (typeof CLEANABLE)[number];

/** Never deleted from, and proven unchanged at the end. */
export const PROTECTED = ["users", "rolepermissions", "_meta"] as const;

/** May grow between listing and deleting: the website and the cron add to them. */
const MAY_GROW = new Set<string>(["leads", "notifications", "auditlogs"]);

export type ListRow = { collection: Cleanable; id: string; fingerprint: string };
export type CleanupList = {
  database: string;
  listedAt: Date;
  counts: Record<string, number>;
  approved: boolean;
  rows: ListRow[];
};

const oneLine = (s: unknown) => String(s ?? "").replace(/[\s|]+/g, " ").trim().slice(0, 80);

export function formatRow(r: ListRow & { created: string; about: string }): string {
  return [r.collection, r.id, r.fingerprint, r.created, oneLine(r.about)].join(" | ");
}

export function formatList(input: {
  database: string;
  listedAt: Date;
  counts: Record<string, number>;
  rows: string[];
}): string {
  return [
    "# Cleanup list. Each line below is one record that would be DELETED.",
    "# To KEEP a record, delete its line or put # in front of it.",
    "# When you have checked every line, change NO to YES on the approved line.",
    `# database: ${input.database}`,
    `# listed-at: ${input.listedAt.toISOString()}`,
    `# counts: ${JSON.stringify(input.counts)}`,
    "# approved: NO",
    "#",
    "# collection | id | fingerprint | created | about",
    ...input.rows,
    "",
  ].join("\n");
}

/** Strict: anything it does not recognise throws, so nothing is guessed. */
export function parseList(text: string): CleanupList {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const header = (key: string) => {
    const found = lines.filter((l) => l.startsWith(`# ${key}:`));
    if (found.length !== 1) throw new Error(`the list needs exactly one "# ${key}:" line`);
    return found[0].slice(key.length + 3).trim();
  };
  const listedAt = new Date(header("listed-at"));
  if (Number.isNaN(listedAt.getTime())) throw new Error("the listed-at date is not valid");
  let counts: Record<string, number>;
  try {
    counts = JSON.parse(header("counts"));
  } catch {
    throw new Error("the counts line is not valid");
  }

  const rows: ListRow[] = [];
  const seen = new Set<string>();
  lines.forEach((line, i) => {
    if (!line.trim() || line.trimStart().startsWith("#")) return;
    const [collection, id, fingerprint] = line.split("|").map((p) => p.trim());
    if (!(CLEANABLE as readonly string[]).includes(collection)) {
      throw new Error(`line ${i + 1}: "${oneLine(collection)}" is not a collection this script may delete from`);
    }
    if (!/^[0-9a-f]{24}$/.test(id ?? "") || !/^[0-9a-f]{16}$/.test(fingerprint ?? "")) {
      throw new Error(`line ${i + 1}: needs an exact record id and its fingerprint`);
    }
    if (seen.has(`${collection}/${id}`)) throw new Error(`line ${i + 1}: ${id} is listed twice`);
    seen.add(`${collection}/${id}`);
    rows.push({ collection: collection as Cleanable, id, fingerprint });
  });

  return {
    database: header("database"),
    listedAt,
    counts,
    approved: header("approved").toUpperCase() === "YES",
    rows,
  };
}

/** The lead or customer a notification opens, or null if it names no record. */
export function linkedRecordId(link: unknown): string | null {
  const m = /^\/(?:leads|customers)(?:\/[a-z-]+)?\?(?:[^#]*&)?(?:lead|customer)=([0-9a-f]{24})(?:&|$)/.exec(String(link ?? ""));
  return m ? m[1] : null;
}

/** Everything about the counts that new website enquiries do not explain. */
export function countProblems(listed: Record<string, number>, now: Record<string, number>): string[] {
  const problems: string[] = [];
  for (const name of [...new Set([...Object.keys(listed), ...Object.keys(now)])].sort()) {
    const was = listed[name];
    const is = now[name];
    if (was === undefined || is === undefined) problems.push(`${name}: collection ${was === undefined ? "is new" : "is missing"}`);
    else if (is < was) problems.push(`${name}: was ${was}, now ${is} (records have gone)`);
    else if (is > was && !MAY_GROW.has(name)) problems.push(`${name}: was ${was}, now ${is}`);
  }
  return problems;
}

/** Records that would be left pointing at something deleted. */
export function dependencyProblems(input: {
  leads: Set<string>;
  customers: Set<string>;
  projects: Set<string>;
  servicerequests: Set<string>;
  allCustomers: { id: string; convertedFromLead: string | null }[];
  allProjects: { id: string; customer: string }[];
  allServiceRequests: { id: string; customer: string }[];
}): string[] {
  const problems: string[] = [];
  for (const p of input.allProjects) {
    if (input.customers.has(p.customer) && !input.projects.has(p.id)) problems.push(`project ${p.id} belongs to listed customer ${p.customer} but is not on the list`);
  }
  for (const s of input.allServiceRequests) {
    if (input.customers.has(s.customer) && !input.servicerequests.has(s.id)) problems.push(`service request ${s.id} belongs to listed customer ${s.customer} but is not on the list`);
  }
  for (const c of input.allCustomers) {
    if (c.convertedFromLead && input.leads.has(c.convertedFromLead) && !input.customers.has(c.id)) problems.push(`customer ${c.id} came from listed lead ${c.convertedFromLead} but is not on the list`);
  }
  return problems;
}
