"use client";

import { useEffect, useState } from "react";
import { Download, Plus, Printer } from "lucide-react";
import { WhatsAppButton } from "@/components/WhatsAppButton";
import { statementMessage } from "@/lib/statement";
import { LoadError } from "@/components/LoadError";
import { Skeleton } from "@/components/Skeleton";
import { useSettings } from "@/components/providers/SettingsProvider";
import { CancelPaymentDialog, EditPaymentDialog, RecordPaymentDialog } from "@/components/projects/PaymentDialogs";
import { useCachedResource } from "@/lib/useCachedResource";
import { fetchJson } from "@/lib/fetchJson";
import { formatCurrency } from "@/lib/format";
import { formatDate, formatDateTime } from "@/lib/formatDate";
import { emitProjectChanged, onProjectChanged } from "@/lib/projectEvents";
import type { OverallStatus, PaymentSummary, StageStatus } from "@/lib/payments";
import type { CustomerClient, PaymentClient } from "@/lib/types";

const STATUS_STYLES: Record<StageStatus | OverallStatus, string> = {
  Pending: "bg-neutral-pastel text-ink-secondary",
  "Not Started": "bg-neutral-pastel text-ink-secondary",
  Partial: "bg-butter text-ink",
  "Partially Paid": "bg-butter text-ink",
  Paid: "bg-success/20 text-success",
  "Fully Paid": "bg-success/20 text-success",
  Overdue: "bg-danger/10 text-danger",
};

export function PaymentStatusPill({ status }: { status: StageStatus | OverallStatus }) {
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-brand px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}

/** A balance, or what was paid beyond it. */
export const balanceText = (balance: number) =>
  balance < 0 ? `${formatCurrency(-balance)} extra` : formatCurrency(balance);

type PaymentsData = {
  summary: PaymentSummary;
  payments: PaymentClient[];
  history: { _id: string; detail: string; by: string; at: string }[];
} | null;

export function PaymentsSection({
  projectId,
  projectType,
  customer,
  canRecord,
  onNotice,
}: {
  projectId: string;
  projectType: string;
  customer: CustomerClient;
  canRecord: boolean;
  onNotice: (message: string) => void;
}) {
  const { data, loadFailed, refresh } = useCachedResource<PaymentsData>(
    `project:${projectId}:payments`,
    (signal) => fetchJson(`/api/projects/${projectId}/payments`, signal),
    null
  );
  // A payment here, or an edit to the contract value above.
  useEffect(() => onProjectChanged(refresh), [refresh]);
  const [recording, setRecording] = useState(false);
  const [editing, setEditing] = useState<PaymentClient | null>(null);
  const { company } = useSettings();
  const [cancelling, setCancelling] = useState<PaymentClient | null>(null);

  if (loadFailed) return <LoadError what="payments" onRetry={refresh} />;
  if (!data) {
    return (
      <div role="status" aria-label="Loading payments" className="space-y-3">
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  const { summary, payments, history } = data;
  const saved = (message: string) => {
    onNotice(message);
    emitProjectChanged();
  };
  const th = "px-3 py-2 font-medium text-ink-secondary";
  const card = "rounded-brand border border-ink/5 bg-white shadow-sm";
  const linkButton =
    "inline-flex h-8 items-center gap-1.5 rounded-brand border border-ink/10 bg-white px-2.5 text-xs font-medium text-ink shadow-sm hover:bg-sidebar";

  return (
    <section aria-label="Payments" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-heading text-base font-semibold text-ink">
          Payments <PaymentStatusPill status={summary.status} />
        </h2>
        {canRecord && (
          <button
            type="button"
            onClick={() => setRecording(true)}
            className="gradient-primary inline-flex items-center gap-1.5 rounded-brand px-3 py-2 text-sm font-medium shadow-sm"
          >
            <Plus size={16} />
            Record payment
          </button>
        )}
      </div>

      <dl className={`grid grid-cols-1 gap-4 p-4 sm:grid-cols-4 ${card}`}>
        {[
          ["Contract value", formatCurrency(summary.contractValue)],
          ["Total received", formatCurrency(summary.received)],
          ["Balance", balanceText(summary.balance)],
          [
            "Next payment due",
            summary.nextDue
              ? `${formatCurrency(summary.nextDue.amount)} · ${summary.nextDue.stage}${summary.nextDue.dueDate ? ` · ${formatDate(summary.nextDue.dueDate)}` : ""}`
              : "Nothing due",
          ],
        ].map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">{label}</dt>
            <dd className="mt-1 font-mono text-sm font-semibold text-ink">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm font-medium text-ink">Client statement</span>
        <a
          href={`/api/projects/${projectId}/statement`}
          target="_blank"
          rel="noreferrer"
          className={linkButton}
        >
          <Printer size={14} />
          View / print
        </a>
        <a href={`/api/projects/${projectId}/statement?download=1`} className={linkButton}>
          <Download size={14} />
          Download PDF
        </a>
        <WhatsAppButton
          kind="customers"
          record={customer}
          label="WhatsApp summary"
          text={statementMessage({ type: projectType }, customer, summary, company)}
        />
        <p className="w-full text-xs text-ink-secondary">
          WhatsApp opens with the summary typed in. Attach the downloaded PDF there yourself.
        </p>
      </div>

      <div className={`overflow-x-auto ${card}`}>
        <table className="min-w-full divide-y divide-ink/5 whitespace-nowrap text-sm">
          <thead className="bg-sidebar/50">
            <tr>
              <th className={`${th} text-left`}>Stage</th>
              <th className={`${th} text-right`}>%</th>
              <th className={`${th} text-right`}>Expected</th>
              <th className={`${th} text-right`}>Received</th>
              <th className={`${th} text-right`}>Balance</th>
              <th className={`${th} text-left`}>Due</th>
              <th className={`${th} text-left`}>Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/5">
            {summary.stages.map((s) => (
              <tr key={s.stage}>
                <td className="px-3 py-2 text-ink">{s.stage}</td>
                <td className="px-3 py-2 text-right font-mono">{s.percent}</td>
                <td className="px-3 py-2 text-right font-mono">{formatCurrency(s.expected)}</td>
                <td className="px-3 py-2 text-right font-mono">{formatCurrency(s.received)}</td>
                <td className="px-3 py-2 text-right font-mono">{balanceText(s.balance)}</td>
                <td className="px-3 py-2 font-mono text-ink-secondary">{formatDate(s.dueDate)}</td>
                <td className="px-3 py-2">
                  <PaymentStatusPill status={s.status} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-ink/10 font-semibold text-ink">
              <td className="px-3 py-2">Total</td>
              <td className="px-3 py-2 text-right font-mono">100</td>
              <td className="px-3 py-2 text-right font-mono">{formatCurrency(summary.contractValue)}</td>
              <td className="px-3 py-2 text-right font-mono">{formatCurrency(summary.received)}</td>
              <td className="px-3 py-2 text-right font-mono">{balanceText(summary.balance)}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>

      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">Payments received</h3>
        {payments.length === 0 ? (
          <p className="mt-2 text-sm text-ink-secondary">No payments recorded yet.</p>
        ) : (
          <ul className={`mt-2 divide-y divide-ink/5 ${card}`}>
            {payments.map((p) => (
              <li key={p._id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                <div className="min-w-0 text-sm">
                  <p className={p.cancelledAt ? "text-ink-secondary line-through" : "text-ink"}>
                    <span className="font-mono font-semibold">{formatCurrency(p.amount)}</span> · {p.stage} ·{" "}
                    {p.mode}
                  </p>
                  <p className="break-words text-xs text-ink-secondary">
                    Received {formatDate(p.receivedOn)}
                    {p.reference && ` · Ref ${p.reference}`}
                    {p.note && ` · ${p.note}`} · Entered by {p.enteredByName}
                  </p>
                  {p.editedAt && (
                    <p className="break-words text-xs text-ink-secondary">
                      Edited by {p.editedByName}, {formatDateTime(p.editedAt)}
                    </p>
                  )}
                  {p.cancelledAt && (
                    <p className="break-words text-xs text-danger">
                      Cancelled {formatDate(p.cancelledAt)} by {p.cancelledByName}: {p.cancelReason}
                    </p>
                  )}
                </div>
                {canRecord && !p.cancelledAt && (
                  <div className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      onClick={() => setEditing(p)}
                      className="rounded-brand px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setCancelling(p)}
                      className="rounded-brand px-2 py-1 text-xs font-medium text-danger hover:bg-danger/10"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {history.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-ink-secondary">
            History ({history.length})
          </summary>
          <ul className="mt-2 space-y-2 text-sm">
            {history.map((h) => (
              <li key={h._id}>
                <p className="break-words text-ink">{h.detail}</p>
                <p className="text-xs text-ink-secondary">
                  {h.by} · {formatDateTime(h.at)}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}

      <RecordPaymentDialog
        open={recording}
        projectId={projectId}
        summary={summary}
        onClose={() => setRecording(false)}
        onSaved={saved}
      />
      <EditPaymentDialog
        payment={editing}
        projectId={projectId}
        onClose={() => setEditing(null)}
        onSaved={saved}
      />
      <CancelPaymentDialog
        payment={cancelling}
        projectId={projectId}
        onClose={() => setCancelling(null)}
        onSaved={saved}
      />
    </section>
  );
}
