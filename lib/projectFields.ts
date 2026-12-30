import {
  PROJECT_STATUSES,
  SPEC_OTHER,
  SPEC_PARTS,
  type ProjectStatus,
  type SpecPart,
} from "@/lib/constants";
import { parseListChoice, type Lists } from "@/lib/lists";
import { parseStagePlan, type StagePlanRow } from "@/lib/payments";
import { parseChoice, parseDay, parseMoney, parsePastDay, type FieldResult } from "@/lib/recordFields";

export type SpecRow = { part: SpecPart; option: string; other?: string };

export type ProjectFieldValues = Partial<{
  type: string;
  material: string | null;
  amount: number;
  status: ProjectStatus;
  projectDate: Date;
  completedDate: Date;
  scope: string;
  notes: string;
  specs: SpecRow[];
  stagePlan: StagePlanRow[];
}>;

/** What each part is made of. Parts left blank are simply absent: nothing is ever assumed. */
export function parseSpecs(
  raw: unknown,
  lists: Lists,
  stored: readonly { part?: string | null; option?: string | null }[] = []
): FieldResult<SpecRow[]> {
  if (!Array.isArray(raw)) return { ok: false, error: "Specifications are not valid." };
  const out: SpecRow[] = [];
  for (const row of raw as Record<string, unknown>[]) {
    const part = parseChoice(row?.part, SPEC_PARTS, "Part");
    if (!part.ok) return part;
    const option = parseListChoice(row?.option, lists, "kitchenMaterial", part.value ?? "Specification", {
      stored: stored.find((s) => s.part === part.value)?.option,
    });
    if (!option.ok) return option;
    if (!part.value || !option.value) continue;
    if (out.some((r) => r.part === part.value)) {
      return { ok: false, error: `${part.value} is listed twice.` };
    }
    const other = typeof row.other === "string" ? row.other.trim() : "";
    if (option.value === SPEC_OTHER && !other) {
      return { ok: false, error: `${part.value}: say which material "Other" is.` };
    }
    if (other.length > 120) return { ok: false, error: `${part.value} is too long (120 characters at most).` };
    out.push({ part: part.value, option: option.value, ...(option.value === SPEC_OTHER ? { other } : {}) });
  }
  return { ok: true, value: SPEC_PARTS.flatMap((p) => out.filter((r) => r.part === p)) };
}

export const specLabel = (row: { option?: string | null; other?: string | null }) =>
  (row.option === SPEC_OTHER && row.other) || row.option || "";

/**
 * Reads whichever project fields a request carries. Only keys the body has
 * come back, so changing a status never touches the money beside it.
 *
 * `stored` is the saved project on an edit: it may keep options since hidden.
 */
export function parseProjectFields(
  body: Record<string, unknown>,
  lists: Lists,
  stored: {
    type?: string | null;
    material?: string | null;
    specs?: readonly { part?: string | null; option?: string | null }[] | null;
  } = {}
): FieldResult<ProjectFieldValues> {
  const out: ProjectFieldValues = {};
  const required = (label: string) => ({ ok: false as const, error: `${label} is required.` });

  if ("type" in body) {
    const r = parseListChoice(body.type, lists, "projectType", "Type", { stored: stored.type });
    if (!r.ok) return r;
    if (!r.value) return required("Type");
    out.type = r.value;
  }
  if ("material" in body) {
    const r = parseListChoice(body.material, lists, "steelGrade", "Steel grade", { stored: stored.material });
    if (!r.ok) return r;
    out.material = r.value ?? null;
  }
  if ("status" in body && body.status !== undefined) {
    const r = parseChoice(body.status, PROJECT_STATUSES, "Status");
    if (!r.ok) return r;
    if (!r.value) return required("Status");
    out.status = r.value;
  }
  if ("amount" in body) {
    const r = parseMoney(body.amount, "Contract value");
    if (!r.ok) return r;
    if (r.value === null) return required("Contract value");
    out.amount = r.value;
  }
  if ("projectDate" in body) {
    const r = parseDay(body.projectDate, "Order date");
    if (!r.ok) return r;
    if (!r.value) return required("Order date");
    out.projectDate = r.value;
  }
  // Blank means "not given": the server stamps today when a project is
  // completed without one.
  if (body.completedDate) {
    const r = parsePastDay(body.completedDate, "Handover date");
    if (!r.ok) return r;
    if (r.value) out.completedDate = r.value;
  }
  for (const [key, label, max] of [["scope", "Product / scope", 500], ["notes", "Notes", 2000]] as const) {
    if (!(key in body)) continue;
    const text = body[key] == null ? "" : body[key];
    if (typeof text !== "string") return { ok: false, error: `${label} must be text.` };
    if (text.trim().length > max) return { ok: false, error: `${label} is too long (${max} characters at most).` };
    out[key] = text.trim();
  }
  if ("specs" in body) {
    const r = parseSpecs(body.specs, lists, stored.specs ?? []);
    if (!r.ok) return r;
    out.specs = r.value;
  }
  if ("stagePlan" in body) {
    const r = parseStagePlan(body.stagePlan);
    if (!r.ok) return r;
    out.stagePlan = r.value;
  }
  return { ok: true, value: out };
}
