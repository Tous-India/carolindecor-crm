import { normalisePhone } from "@/lib/phone";

/**
 * Duplicate-mobile matching rules, kept free of the database so they can be
 * unit-tested. The queries live in lib/duplicates.server.ts.
 *
 * A duplicate is a warning, never a refusal: two leads can genuinely share a
 * number (a repeat enquiry, a couple, an architect calling for a client). So
 * the job here is to say "this number is already known" and to link to the
 * record — but only to a record the person asking could already open.
 */

export type DuplicateKind = "lead" | "customer";

/**
 * What the person adding or editing a record is told about a match.
 *
 * A match outside their scope reveals only that one exists. Name, stage and
 * owner of someone else's lead are exactly what a salesperson without
 * view_all must not be able to fish out by typing numbers into a form.
 */
export type DuplicateMatch =
  | { kind: DuplicateKind; visible: true; id: string; name: string; stage?: string }
  | { kind: DuplicateKind; visible: false };

export type DuplicateCandidate = {
  _id: unknown;
  name?: string | null;
  owner?: unknown;
  stage?: string | null;
};

/** Same number after normalising, and an actual number on both sides. */
export function samePhone(a: unknown, b: unknown): boolean {
  const x = normalisePhone(a);
  return x !== "" && x === normalisePhone(b);
}

/**
 * Could this viewer open the record? Mirrors the scope filters in
 * lib/session: view_all sees everything, everyone else sees what they own.
 */
export function canViewRecord(owner: unknown, viewer: { id: string; viewAll: boolean }) {
  if (viewer.viewAll) return true;
  return owner != null && String(owner) === viewer.id;
}

export function shapeDuplicate(
  kind: DuplicateKind,
  record: DuplicateCandidate,
  visible: boolean
): DuplicateMatch {
  if (!visible) return { kind, visible: false };
  return {
    kind,
    visible: true,
    id: String(record._id),
    name: record.name ?? "",
    ...(kind === "lead" && record.stage ? { stage: record.stage } : {}),
  };
}

/** Where a visible match opens. */
export function duplicateHref(match: DuplicateMatch & { visible: true }) {
  return match.kind === "lead" ? `/leads?lead=${match.id}` : `/customers?customer=${match.id}`;
}

/**
 * Rows of an import that repeat a number earlier in the same file. The first
 * occurrence is not a duplicate of anything yet; every later one is.
 */
export function repeatedRowsInFile(rows: { row: number; phone: string }[]): number[] {
  const seen = new Set<string>();
  const repeated: number[] = [];
  for (const r of rows) {
    const n = normalisePhone(r.phone);
    if (!n) continue;
    if (seen.has(n)) repeated.push(r.row);
    else seen.add(n);
  }
  return repeated;
}
