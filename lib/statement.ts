import type { PaymentSummary } from "@/lib/payments";
import type { Company } from "@/lib/businessSettings";
import { formatCurrency } from "@/lib/format";
import { formatDateUTC } from "@/lib/formatDate";
import { cityLabel, sectorLabel } from "@/lib/recordFields";
import { specLabel } from "@/lib/projectFields";
import { SPEC_PARTS } from "@/lib/constants";

/**
 * What a client's payment statement says, as plain text ready to lay out.
 * Kept apart from the PDF so the wording and figures can be tested.
 */
export type StatementCustomer = {
  name: string;
  phone: string;
  address?: string | null;
  sector?: string | null;
  sectorOther?: string | null;
  city?: string | null;
  cityOther?: string | null;
};

type StatementProject = {
  type: string;
  scope?: string | null;
  material?: string | null;
  specs?: readonly { part: string; option: string; other?: string | null }[] | null;
};

const owed = (balance: number) =>
  balance < 0 ? `${formatCurrency(-balance)} extra` : formatCurrency(balance);

export function buildStatement(
  project: StatementProject,
  customer: StatementCustomer,
  summary: PaymentSummary,
  date: Date,
  company: Company
) {
  const next = summary.nextDue;
  return {
    company,
    date: formatDateUTC(date),
    client: [
      ["Client name", customer.name],
      ["Mobile", customer.phone],
      ["Address", [customer.address, sectorLabel(customer), cityLabel(customer)].filter(Boolean).join(", ") || "-"],
      ["Product / scope", project.scope ? `${project.type}: ${project.scope}` : project.type],
    ] as [string, string][],
    // Only what was chosen for this project. Nothing is filled in.
    specs: [
      ...(project.material ? [["Steel grade", project.material] as [string, string]] : []),
      ...SPEC_PARTS.flatMap((part): [string, string][] => {
        const row = project.specs?.find((s) => s.part === part);
        return row ? [[part, specLabel(row)]] : [];
      }),
    ],
    totals: [
      ["Total contract value", formatCurrency(summary.contractValue)],
      ["Total received", formatCurrency(summary.received)],
      summary.balance < 0
        ? ["Paid in advance", formatCurrency(-summary.balance)]
        : ["Balance due", formatCurrency(summary.balance)],
    ] as [string, string][],
    stages: summary.stages.map((s) => [
      s.stage,
      `${s.percent}%`,
      formatCurrency(s.expected),
      formatCurrency(s.received),
      owed(s.balance),
      s.status,
    ]),
    total: [
      "Total",
      "100%",
      formatCurrency(summary.contractValue),
      formatCurrency(summary.received),
      owed(summary.balance),
      summary.status,
    ],
    nextDue: next
      ? `${formatCurrency(next.amount)} for ${next.stage}${next.dueDate ? `, due ${formatDateUTC(next.dueDate)}` : ""}`
      : "Nothing due. Your payments are complete.",
  };
}
export type Statement = ReturnType<typeof buildStatement>;

/** The message typed into the chat. The PDF is attached by hand: there is no link to it. */
export function statementMessage(
  project: { type: string },
  customer: { name: string },
  summary: PaymentSummary,
  company: Company
) {
  const next = summary.nextDue;
  return [
    `Hello ${customer.name}, here is your ${company.name} payment summary for your ${project.type}.`,
    `Contract value: ${formatCurrency(summary.contractValue)}`,
    `Received: ${formatCurrency(summary.received)}`,
    summary.balance < 0
      ? `Paid in advance: ${formatCurrency(-summary.balance)}`
      : `Balance: ${formatCurrency(summary.balance)}`,
    ...(next
      ? [
          `Next payment: ${formatCurrency(next.amount)} for ${next.stage}${next.dueDate ? `, due ${formatDateUTC(next.dueDate)}` : ""}`,
        ]
      : []),
    ...(company.thanks ? [company.thanks] : []),
  ].join("\n");
}

/** "Carol-InDecor-statement-Asha-Verma-2026-12-26.pdf": letters every system accepts. */
export function statementFilename(name: string, date: Date, company: Company) {
  const safe = (text: string) =>
    text
      .normalize("NFKD")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/, "");
  return `${[safe(company.name), "statement", safe(name)].filter(Boolean).join("-")}-${date.toISOString().slice(0, 10)}.pdf`;
}
