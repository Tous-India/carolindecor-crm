import {
  DEFAULT_STAGE_PERCENTS,
  PAYMENT_STAGES,
  type PaymentStage,
} from "@/lib/constants";
import { parseDay, parsePastDay, parseMoney, parseChoice, type FieldResult } from "@/lib/recordFields";
import { parseListChoice, type Lists } from "@/lib/lists";

/**
 * Every payment calculation in the app.
 *
 * Works in whole paise, because 0.1 + 0.2 is not 0.3 in JavaScript and a
 * statement whose rows don't add up is worse than none. Rupees go in and
 * rupees come out; paise never leave this file.
 *
 * Plain code with no database access, so the server, the statement and the
 * tests all use the same sums.
 */

export type StagePlanRow = {
  stage: PaymentStage;
  percent: number;
  dueDate?: Date | string | null;
};

export type StageStatus = "Pending" | "Partial" | "Paid" | "Overdue";
export type OverallStatus = "Not Started" | "Partially Paid" | "Fully Paid";

export type StageSummary = {
  stage: PaymentStage;
  percent: number;
  dueDate: string | null;
  expected: number;
  received: number;
  /**
   * expected − received, and negative when more came in than the stage asked
   * for. Not clamped to 0: the column has to add up to the overall balance.
   */
  balance: number;
  status: StageStatus;
};

export type PaymentSummary = {
  contractValue: number;
  received: number;
  /** Negative when the client has paid more than the contract value. */
  balance: number;
  status: OverallStatus;
  stages: StageSummary[];
  nextDue: { stage: PaymentStage; amount: number; dueDate: string | null; overdue: boolean } | null;
  hasOverdue: boolean;
  /** Overdue stages added up, never more than the overall balance. */
  overdueAmount: number;
};

const toPaise = (rupees: number) => Math.round(rupees * 100);
const toRupees = (paise: number) => paise / 100;
const toBasisPoints = (percent: number) => Math.round(percent * 100);

/** Today's date in India as UTC midnight, whatever timezone the server runs in. */
export function todayInIndia(now = new Date()): Date {
  return indiaDay(now);
}

/** The Indian calendar day an instant falls on, as UTC midnight. */
export function indiaDay(instant: Date | string): Date {
  const shifted = new Date(new Date(instant).getTime() + 330 * 60_000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
}

/**
 * A project's own plan, or the standard 30/40/25/5 for one that never set it.
 * Fixed on purpose: the default in Settings → Business is for new projects,
 * which save it, and must not move the stages of an old one.
 */
export function stagePlanOf(plan?: readonly StagePlanRow[] | null): StagePlanRow[] {
  return PAYMENT_STAGES.map((stage) => {
    const row = plan?.length ? plan.find((r) => r.stage === stage) : undefined;
    return {
      stage,
      percent: row ? row.percent : plan?.length ? 0 : DEFAULT_STAGE_PERCENTS[stage],
      dueDate: row?.dueDate ?? null,
    };
  });
}

/**
 * The amount each stage asks for. They add up to the contract value exactly.
 *
 * Every stage but the last is rounded DOWN to a whole rupee and the last
 * takes what is left. Rounding to nearest could overshoot on a small amount
 * and leave the last stage negative.
 */
export function stageAmounts(contractValue: number, percents: readonly number[]): number[] {
  const total = toPaise(contractValue);
  let left = total;
  return percents.map((percent, i) => {
    if (i === percents.length - 1) return toRupees(left);
    const paise = Math.floor((total * toBasisPoints(percent)) / 1_000_000) * 100;
    left -= paise;
    return toRupees(paise);
  });
}

type PaymentLike = { stage: string; amount: number; cancelledAt?: Date | string | null };

/** Cancelled payments stay on record and count for nothing. */
export function totalReceived(payments: readonly PaymentLike[]): number {
  return toRupees(payments.reduce((sum, p) => (p.cancelledAt ? sum : sum + toPaise(p.amount)), 0));
}

const iso = (d?: Date | string | null) => (d ? new Date(d).toISOString() : null);

export function summarisePayments(
  project: { amount: number; stagePlan?: readonly StagePlanRow[] | null },
  payments: readonly PaymentLike[],
  today = todayInIndia()
): PaymentSummary {
  const plan = stagePlanOf(project.stagePlan);
  const expected = stageAmounts(project.amount, plan.map((r) => r.percent)).map(toPaise);
  const live = payments.filter((p) => !p.cancelledAt);
  const received = toPaise(totalReceived(live));
  const contract = toPaise(project.amount);
  const balance = contract - received;
  const settled = balance <= 0;

  const stages = plan.map((row, i): StageSummary => {
    const got = live.reduce((sum, p) => (p.stage === row.stage ? sum + toPaise(p.amount) : sum), 0);
    const passed = !!row.dueDate && new Date(row.dueDate) < today;
    // Settled first: once the whole contract is paid, no stage is chased,
    // whichever stage the money was recorded against.
    const status: StageStatus =
      settled || got >= expected[i] ? "Paid" : passed ? "Overdue" : got > 0 ? "Partial" : "Pending";
    return {
      stage: row.stage,
      percent: row.percent,
      dueDate: iso(row.dueDate),
      expected: toRupees(expected[i]),
      received: toRupees(got),
      balance: toRupees(expected[i] - got),
      status,
    };
  });

  const next = stages.find((s) => s.status !== "Paid");
  const overdue = stages.filter((s) => s.status === "Overdue");
  return {
    contractValue: toRupees(contract),
    received: toRupees(received),
    balance: toRupees(balance),
    status: received <= 0 ? "Not Started" : settled ? "Fully Paid" : "Partially Paid",
    stages,
    // Capped: money recorded against another stage still counts.
    nextDue: next
      ? {
          stage: next.stage,
          amount: toRupees(Math.min(toPaise(next.balance), balance)),
          dueDate: next.dueDate,
          overdue: next.status === "Overdue",
        }
      : null,
    hasOverdue: overdue.length > 0,
    overdueAmount: toRupees(
      Math.min(overdue.reduce((sum, s) => sum + toPaise(s.balance), 0), Math.max(balance, 0))
    ),
  };
}

/** How far `amount` would take the project past its contract value. 0 when it fits. */
export function overpaymentBy(balance: number, amount: number): number {
  return toRupees(Math.max(0, toPaise(amount) - Math.max(0, toPaise(balance))));
}

/** Reads a schedule from a request: all four stages once, adding up to exactly 100%. */
export function parseStagePlan(raw: unknown): FieldResult<StagePlanRow[]> {
  const rows = Array.isArray(raw) ? (raw as Record<string, unknown>[]) : [];
  if (
    rows.length !== PAYMENT_STAGES.length ||
    PAYMENT_STAGES.some((s) => rows.filter((r) => r?.stage === s).length !== 1)
  ) {
    return { ok: false, error: `The payment schedule needs each stage once: ${PAYMENT_STAGES.join(", ")}.` };
  }
  const out: StagePlanRow[] = [];
  for (const stage of PAYMENT_STAGES) {
    const row = rows.find((r) => r.stage === stage)!;
    const text = String(row.percent ?? "").trim();
    const percent = Number(text);
    if (!/^\d+(\.\d{1,2})?$/.test(text) || percent > 100) {
      return { ok: false, error: `${stage}: enter a percentage from 0 to 100, with at most two decimals.` };
    }
    const due = parseDay(row.dueDate, `${stage} due date`);
    if (!due.ok) return due;
    out.push({ stage, percent, dueDate: due.value });
  }
  const sum = out.reduce((s, r) => s + toBasisPoints(r.percent), 0);
  if (sum !== 10_000) {
    return { ok: false, error: `The stage percentages must add up to 100. They add up to ${sum / 100}.` };
  }
  return { ok: true, value: out };
}

export const describePlan = (plan?: readonly StagePlanRow[] | null) =>
  stagePlanOf(plan)
    .map((r) => `${r.stage} ${r.percent}%`)
    .join(", ");

export type PaymentInput = {
  stage: PaymentStage;
  amount: number;
  receivedOn: Date;
  mode: string;
  reference: string;
  note: string;
};

/** `stored` is the saved payment on an edit: it may keep a mode since hidden. */
export function parsePayment(
  body: Record<string, unknown>,
  lists: Lists,
  stored: { mode?: string | null } = {}
): FieldResult<PaymentInput> {
  const stage = parseChoice(body.stage, PAYMENT_STAGES, "Stage");
  if (!stage.ok) return stage;
  if (!stage.value) return { ok: false, error: "Choose the stage this payment is for." };
  const amount = parseMoney(body.amount, "Amount");
  if (!amount.ok) return amount;
  if (amount.value === null) return { ok: false, error: "Enter the amount received." };
  const receivedOn = parsePastDay(body.receivedOn, "Date received");
  if (!receivedOn.ok) return receivedOn;
  if (!receivedOn.value) return { ok: false, error: "Enter the date received." };
  const mode = parseListChoice(body.mode, lists, "paymentMode", "Mode", { stored: stored.mode });
  if (!mode.ok) return mode;
  if (!mode.value) return { ok: false, error: "Choose how it was paid." };
  const reference = typeof body.reference === "string" ? body.reference.trim() : "";
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (reference.length > 120) return { ok: false, error: "Reference is too long (120 characters at most)." };
  if (note.length > 500) return { ok: false, error: "Note is too long (500 characters at most)." };
  return {
    ok: true,
    value: { stage: stage.value, amount: amount.value, receivedOn: receivedOn.value, mode: mode.value, reference, note },
  };
}

/** Whether a repeated request carries the same payment as the one already saved. */
export function samePayment(
  saved: { [K in keyof PaymentInput]?: PaymentInput[K] | null },
  input: PaymentInput
): boolean {
  return (
    saved.stage === input.stage &&
    saved.amount === input.amount &&
    saved.mode === input.mode &&
    (saved.reference ?? "") === input.reference &&
    (saved.note ?? "") === input.note &&
    !!saved.receivedOn &&
    new Date(saved.receivedOn).getTime() === input.receivedOn.getTime()
  );
}

/** What an edit changed on a payment, for the project's history. Empty when nothing did. */
export function paymentChanges(
  before: { [K in keyof PaymentInput]?: PaymentInput[K] | null },
  after: PaymentInput
): string[] {
  const money = (n?: number | null) => `₹${(n ?? 0).toLocaleString("en-IN")}`;
  const day = (d?: Date | null) =>
    d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "blank";
  const text = (t?: string | null) => (t ? `"${t}"` : "blank");
  const rows: [string, string, string][] = [
    ["Stage", before.stage ?? "blank", after.stage],
    ["Amount", money(before.amount), money(after.amount)],
    ["Date received", day(before.receivedOn), day(after.receivedOn)],
    ["Mode", before.mode ?? "blank", after.mode],
    ["Reference", text(before.reference), text(after.reference)],
    ["Note", text(before.note), text(after.note)],
  ];
  return rows.filter(([, a, b]) => a !== b).map(([label, a, b]) => `${label} changed from ${a} to ${b}`);
}
