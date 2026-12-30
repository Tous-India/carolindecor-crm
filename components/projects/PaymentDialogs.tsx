"use client";

import { useState } from "react";
import { SelectField, toOptions } from "@/components/SelectField";
import { RequiredMark } from "@/components/RequiredMark";
import { MODAL_INPUT, MODAL_LABEL, ModalFooter, ModalForm, ModalShell } from "@/components/ModalShell";
import { todayLocal } from "@/components/customers/AddProjectModal";
import { useLists } from "@/components/providers/SettingsProvider";
import { formValues } from "@/lib/lists";
import { PAYMENT_STAGES } from "@/lib/constants";
import { formatCurrency } from "@/lib/format";
import { formatDate } from "@/lib/formatDate";
import type { PaymentSummary } from "@/lib/payments";
import type { PaymentClient } from "@/lib/types";

type DialogProps = {
  projectId: string;
  onClose: () => void;
  onSaved: (message: string) => void;
};

export function RecordPaymentDialog({
  open,
  summary,
  ...props
}: DialogProps & { open: boolean; summary: PaymentSummary }) {
  return (
    <ModalShell
      open={open}
      onOpenChange={(next) => !next && props.onClose()}
      title="Record payment"
      description={`Balance ${formatCurrency(summary.balance)} of ${formatCurrency(summary.contractValue)}.`}
    >
      <RecordForm summary={summary} {...props} />
    </ModalShell>
  );
}

function RecordForm({ projectId, summary, onClose, onSaved }: DialogProps & { summary: PaymentSummary }) {
  const [form, setForm] = useState({
    stage: (summary.nextDue?.stage ?? PAYMENT_STAGES[PAYMENT_STAGES.length - 1]) as string,
    amount: "",
    receivedOn: todayLocal(),
    mode: "",
    reference: "",
    note: "",
  });
  // One key for as long as this form is open. Every retry carries it, so a
  // payment that did save is recognised instead of being entered twice.
  const [idempotencyKey] = useState(() =>
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("")
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overpayment, setOverpayment] = useState<string | null>(null);

  const set = (patch: Partial<typeof form>) => {
    setForm((f) => ({ ...f, ...patch }));
    // The warning was about the old figures.
    setOverpayment(null);
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!form.mode) return setError("Choose how it was paid.");
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, idempotencyKey, confirmOverpayment: overpayment !== null }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.code === "OVERPAYMENT") return setOverpayment(data.error);
      if (!res.ok) return setError(data.error ?? "Could not save this payment.");
      onSaved(`Payment of ${formatCurrency(data.payment.amount)} recorded.`);
      onClose();
    } catch {
      setError("Could not reach the server. Press Save again: it won't be entered twice.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalForm
      onSubmit={submit}
      error={
        error ??
        (overpayment && `${overpayment} Check the amount, or press the button again to record it anyway.`)
      }
      footer={
        <ModalFooter saving={saving} label={overpayment ? "Record anyway" : "Save payment"} danger={!!overpayment} />
      }
    >
      <PaymentFields form={form} onChange={set} />
    </ModalForm>
  );
}

type PaymentForm = {
  stage: string;
  amount: string;
  receivedOn: string;
  mode: string;
  reference: string;
  note: string;
};

/** The same fields for a new payment and for correcting one. */
function PaymentFields({ form, onChange }: { form: PaymentForm; onChange: (patch: Partial<PaymentForm>) => void }) {
  const lists = useLists();
  return (
    <>
      <div className="grid grid-cols-2 gap-3 [&>div]:min-w-0">
        <div>
          <label className={MODAL_LABEL}>
            Stage
            <RequiredMark />
          </label>
          <div className="mt-1">
            <SelectField
              ariaLabel="Stage"
              value={form.stage}
              onValueChange={(v) => onChange({ stage: v })}
              options={toOptions(PAYMENT_STAGES)}
              triggerClassName="h-10"
            />
          </div>
        </div>
        <div>
          <label htmlFor="payment-amount" className={MODAL_LABEL}>
            Amount (₹)
            <RequiredMark />
          </label>
          <input
            id="payment-amount"
            required
            inputMode="decimal"
            value={form.amount}
            onChange={(e) => onChange({ amount: e.target.value })}
            className={`${MODAL_INPUT} font-mono`}
          />
        </div>
        <div>
          <label htmlFor="payment-date" className={MODAL_LABEL}>
            Date received
            <RequiredMark />
          </label>
          <input
            id="payment-date"
            required
            type="date"
            max={todayLocal()}
            value={form.receivedOn}
            onChange={(e) => onChange({ receivedOn: e.target.value })}
            className={`${MODAL_INPUT} font-mono`}
          />
        </div>
        <div>
          <label className={MODAL_LABEL}>
            Mode
            <RequiredMark />
          </label>
          <div className="mt-1">
            <SelectField
              ariaLabel="Mode"
              value={form.mode}
              onValueChange={(v) => onChange({ mode: v })}
              placeholder="Choose"
              options={toOptions(formValues(lists, "paymentMode", form.mode))}
              triggerClassName="h-10"
            />
          </div>
        </div>
      </div>
      <div>
        <label htmlFor="payment-reference" className={MODAL_LABEL}>
          Reference
        </label>
        <input
          id="payment-reference"
          maxLength={120}
          placeholder="UTR, cheque number…"
          value={form.reference}
          onChange={(e) => onChange({ reference: e.target.value })}
          className={MODAL_INPUT}
        />
      </div>
      <div>
        <label htmlFor="payment-note" className={MODAL_LABEL}>
          Note
        </label>
        <input
          id="payment-note"
          maxLength={500}
          value={form.note}
          onChange={(e) => onChange({ note: e.target.value })}
          className={MODAL_INPUT}
        />
      </div>
    </>
  );
}

export function EditPaymentDialog({ payment, ...props }: DialogProps & { payment: PaymentClient | null }) {
  return (
    <ModalShell
      open={!!payment}
      onOpenChange={(next) => !next && props.onClose()}
      title="Edit payment"
      description={payment ? `Entered by ${payment.enteredByName}. The old values stay in the history.` : ""}
    >
      {payment && <EditForm payment={payment} {...props} />}
    </ModalShell>
  );
}

function EditForm({ projectId, payment, onClose, onSaved }: DialogProps & { payment: PaymentClient }) {
  const [form, setForm] = useState<PaymentForm>({
    stage: payment.stage,
    amount: String(payment.amount),
    receivedOn: payment.receivedOn.slice(0, 10),
    mode: payment.mode,
    reference: payment.reference ?? "",
    note: payment.note ?? "",
  });
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overpayment, setOverpayment] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!reason.trim()) return setError("Give a reason for changing this payment.");
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/payments/${payment._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          reason,
          // What this form was opened on: the server refuses it if the
          // payment has been changed since.
          revision: payment.revision ?? 0,
          confirmOverpayment: overpayment !== null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.code === "OVERPAYMENT") return setOverpayment(data.error);
      if (!res.ok) return setError(data.error ?? "Could not save this payment.");
      onSaved("Payment updated.");
      onClose();
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalForm
      onSubmit={submit}
      error={
        error ??
        (overpayment && `${overpayment} Check the amount, or press the button again to save it anyway.`)
      }
      footer={
        <ModalFooter saving={saving} label={overpayment ? "Save anyway" : "Save changes"} danger={!!overpayment} />
      }
    >
      <PaymentFields
        form={form}
        onChange={(patch) => {
          setForm((f) => ({ ...f, ...patch }));
          // The warning was about the old figures.
          setOverpayment(null);
        }}
      />
      <div>
        <label htmlFor="edit-reason" className={MODAL_LABEL}>
          Reason for the change
          <RequiredMark />
        </label>
        <input
          id="edit-reason"
          maxLength={500}
          placeholder="Wrong amount typed, entered under the wrong stage…"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className={MODAL_INPUT}
        />
      </div>
    </ModalForm>
  );
}

export function CancelPaymentDialog({ payment, ...props }: DialogProps & { payment: PaymentClient | null }) {
  return (
    <ModalShell
      open={!!payment}
      onOpenChange={(next) => !next && props.onClose()}
      title="Cancel this payment?"
      description={
        payment
          ? `${formatCurrency(payment.amount)} for ${payment.stage}, received ${formatDate(payment.receivedOn)}. It stays in the history and stops counting.`
          : ""
      }
    >
      {payment && <CancelForm payment={payment} {...props} />}
    </ModalShell>
  );
}

function CancelForm({ projectId, payment, onClose, onSaved }: DialogProps & { payment: PaymentClient }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!reason.trim()) return setError("Give a reason.");
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/payments/${payment._id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "Could not cancel this payment.");
      onSaved("Payment cancelled.");
      onClose();
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalForm
      onSubmit={submit}
      error={error}
      footer={
        <ModalFooter saving={saving} label="Cancel payment" savingLabel="Cancelling…" cancelLabel="Keep it" danger />
      }
    >
      <div>
        <label htmlFor="cancel-reason" className={MODAL_LABEL}>
          Reason
          <RequiredMark />
        </label>
        <input
          id="cancel-reason"
          autoFocus
          maxLength={500}
          placeholder="Entered twice, cheque bounced…"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className={MODAL_INPUT}
        />
      </div>
    </ModalForm>
  );
}
