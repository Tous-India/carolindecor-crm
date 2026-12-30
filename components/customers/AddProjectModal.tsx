"use client";

import { useEffect, useMemo, useState } from "react";
import { SelectField, toOptions } from "@/components/SelectField";
import { RequiredMark } from "@/components/RequiredMark";
import {
  MODAL_INPUT,
  MODAL_LABEL,
  ModalFooter,
  ModalForm,
  ModalShell,
} from "@/components/ModalShell";
import { useSettings } from "@/components/providers/SettingsProvider";
import type { ClientSettings } from "@/lib/clientSettings";
import { formValues, visibleValues } from "@/lib/lists";
import { emitProjectChanged } from "@/lib/projectEvents";
import { fetchJson } from "@/lib/fetchJson";
import { stageAmounts, stagePlanOf } from "@/lib/payments";
import { parseMoney } from "@/lib/recordFields";
import { formatCurrency } from "@/lib/format";
import {
  PROJECT_STATUSES,
  SPEC_OTHER,
  SPEC_PARTS,
} from "@/lib/constants";
import type { CustomerClient, ProjectClient } from "@/lib/types";

/** Today as yyyy-mm-dd in LOCAL time — toISOString() would shift the date. */
export function todayLocal() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60_000).toISOString().slice(0, 10);
}

const day = (value?: string | Date | null) => (value ? new Date(value).toISOString().slice(0, 10) : "");

function formFrom(
  settings: ClientSettings,
  project?: ProjectClient | null,
  customerId?: string | null,
  amount?: number | null
) {
  return {
    customer: customerId ?? "",
    type: (project?.type ?? visibleValues(settings.lists, "projectType")[0]) as string,
    material: (project?.material ?? "") as string,
    // "Design" — a project is recorded when the order lands, which is the
    // start of the work rather than the end.
    status: (project?.status ?? PROJECT_STATUSES[0]) as string,
    amount: project ? String(project.amount) : amount ? String(amount) : "",
    projectDate: project ? day(project.projectDate) : todayLocal(),
    completedDate: day(project?.completedDate),
    scope: project?.scope ?? "",
    notes: project?.notes ?? "",
    // Blank unless someone chose it: the parts are never filled in for them.
    specs: SPEC_PARTS.map((part) => {
      const row = project?.specs?.find((s) => s.part === part);
      return { part, option: (row?.option ?? "") as string, other: row?.other ?? "" };
    }),
    stagePlan: stagePlanOf(project?.stagePlan).map((r) => ({
      stage: r.stage,
      // A new project starts from Settings → Business.
      percent: String(project ? r.percent : settings.stagePercents[r.stage]),
      dueDate: day(r.dueDate),
    })),
  };
}

/**
 * Adds or edits a project. The one form for both, opened from the Projects
 * page, a customer's details and the project's own page.
 *
 * On a new project the customer is a picker unless the caller already knows
 * it. On an edit the customer is fixed: moving an order to someone else
 * would carry its payments along.
 */
export function AddProjectModal(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (message: string) => void;
  /** Fixes the customer when opened from their details. */
  customer?: { _id: string; name: string; finalDealValue?: number | null } | null;
  /** Edits this project instead of adding one. */
  project?: ProjectClient | null;
}) {
  return (
    <ModalShell
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={props.project ? "Edit project" : "Add project"}
      description={props.customer ? `For ${props.customer.name}.` : "A unit sold to an existing customer."}
      width="md:max-w-[560px]"
    >
      <ProjectForm {...props} />
    </ModalShell>
  );
}

function ProjectForm({
  onOpenChange,
  onCreated,
  customer,
  project,
}: Parameters<typeof AddProjectModal>[0]) {
  const settings = useSettings();
  const { lists } = settings;
  const [form, setForm] = useState(() => formFrom(settings, project, customer?._id, customer?.finalDealValue));
  const [customers, setCustomers] = useState<CustomerClient[] | null>(null);
  const [customersFailed, setCustomersFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The server asks for a reason once money has been received; it is the one
  // that knows, so the field appears when it says so.
  const [needsReason, setNeedsReason] = useState(false);
  const [reason, setReason] = useState("");
  const needsCustomers = !customer;

  // Fetched per open: a customer added in another tab should be pickable
  // without a reload.
  useEffect(() => {
    if (!needsCustomers) return;
    const controller = new AbortController();
    fetchJson("/api/customers", controller.signal)
      .then((data) => setCustomers(data.customers ?? []))
      .catch(() => {
        if (!controller.signal.aborted) setCustomersFailed(true);
      });
    return () => controller.abort();
  }, [needsCustomers, attempt]);

  const customerOptions = useMemo(
    () => (customers ?? []).map((c) => ({ value: c._id, label: c.name })),
    [customers]
  );

  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const setPlan = (i: number, patch: Partial<(typeof form.stagePlan)[number]>) =>
    setForm((f) => ({ ...f, stagePlan: f.stagePlan.map((r, n) => (n === i ? { ...r, ...patch } : r)) }));
  const setSpec = (i: number, patch: Partial<(typeof form.specs)[number]>) =>
    setForm((f) => ({ ...f, specs: f.specs.map((r, n) => (n === i ? { ...r, ...patch } : r)) }));

  const amount = parseMoney(form.amount, "Contract value");
  const percents = form.stagePlan.map((r) => Number(r.percent));
  const totalPercent = Math.round(percents.reduce((s, p) => s + p, 0) * 100) / 100;
  const preview =
    amount.ok && amount.value && totalPercent === 100 ? stageAmounts(amount.value, percents) : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!form.customer) return setError("Choose a customer.");
    if (!amount.ok) return setError(amount.error);
    if (!amount.value) return setError("Enter the contract value.");
    if (totalPercent !== 100) return setError(`The stage percentages must add up to 100. They add up to ${totalPercent}.`);

    setSaving(true);
    setError(null);
    try {
      const { customer: customerId, completedDate, ...rest } = form;
      const res = await fetch(project ? `/api/projects/${project._id}` : "/api/projects", {
        method: project ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...rest,
          ...(project ? {} : { customer: customerId }),
          ...(form.status === "Completed" && completedDate ? { completedDate } : {}),
          ...(reason.trim() ? { reason: reason.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === "REASON_REQUIRED") setNeedsReason(true);
        setError(data.error ?? "Could not save this project.");
        return;
      }
      const name = customer?.name ?? customers?.find((c) => c._id === customerId)?.name ?? "customer";
      emitProjectChanged();
      onCreated(project ? "Project saved." : `Project added for ${name}.`);
      onOpenChange(false);
    } catch {
      setError("Could not save this project.");
    } finally {
      setSaving(false);
    }
  }

  const heading = "text-xs font-semibold uppercase tracking-wide text-ink-secondary";
  const pair = "grid grid-cols-2 gap-3 [&>div]:min-w-0";

  return (
    <ModalForm
      onSubmit={handleSubmit}
      error={error}
      footer={<ModalFooter saving={saving} label={project ? "Save changes" : "Add project"} />}
    >
      {needsCustomers && (
        <div>
          <label className={MODAL_LABEL}>
            Customer
            <RequiredMark />
          </label>
          {customersFailed ? (
            <p role="alert" className="mt-1 text-sm text-danger">
              Could not load customers.{" "}
              <button
                type="button"
                className="font-medium underline"
                onClick={() => {
                  setCustomersFailed(false);
                  setAttempt((n) => n + 1);
                }}
              >
                Retry
              </button>
            </p>
          ) : (
            <div className="mt-1">
              <SelectField
                ariaLabel="Customer"
                value={form.customer}
                onValueChange={(v) => {
                  // The agreed price, when the lead recorded one. Never over
                  // an amount already typed.
                  const deal = customers?.find((c) => c._id === v)?.finalDealValue;
                  set({ customer: v, ...(!form.amount && deal ? { amount: String(deal) } : {}) });
                }}
                disabled={customerOptions.length === 0}
                placeholder={
                  !customers
                    ? "Loading customers…"
                    : customerOptions.length === 0
                      ? "No customers yet"
                      : "Choose a customer"
                }
                options={customerOptions}
                triggerClassName="h-10"
              />
            </div>
          )}
          {customers?.length === 0 && (
            <p className="mt-1 text-xs text-ink-secondary">
              A project belongs to a customer — convert a lead or add a customer first.
            </p>
          )}
        </div>
      )}

      <div className={pair}>
        <div>
          <label className={MODAL_LABEL}>
            Type
            <RequiredMark />
          </label>
          <div className="mt-1">
            <SelectField
              ariaLabel="Project type"
              value={form.type}
              onValueChange={(v) => set({ type: v })}
              options={toOptions(formValues(lists, "projectType", form.type))}
              triggerClassName="h-10"
            />
          </div>
        </div>
        <div>
          <label className={MODAL_LABEL}>Steel grade</label>
          <div className="mt-1">
            <SelectField
              ariaLabel="Steel grade"
              value={form.material}
              onValueChange={(v) => set({ material: v })}
              options={toOptions(formValues(lists, "steelGrade", form.material), "Not decided yet")}
              triggerClassName="h-10"
            />
          </div>
        </div>
      </div>

      <div>
        <label htmlFor="project-scope" className={MODAL_LABEL}>
          Product / scope
        </label>
        <input
          id="project-scope"
          maxLength={500}
          placeholder="L-shaped kitchen with loft"
          value={form.scope}
          onChange={(e) => set({ scope: e.target.value })}
          className={MODAL_INPUT}
        />
      </div>

      <div className={pair}>
        <div>
          <label htmlFor="project-amount" className={MODAL_LABEL}>
            Contract value (₹)
            <RequiredMark />
          </label>
          <input
            id="project-amount"
            required
            inputMode="decimal"
            placeholder="3,85,000"
            value={form.amount}
            onChange={(e) => set({ amount: e.target.value })}
            className={`${MODAL_INPUT} font-mono`}
          />
        </div>
        <div>
          <label htmlFor="project-date" className={MODAL_LABEL}>
            Order date
            <RequiredMark />
          </label>
          <input
            id="project-date"
            required
            type="date"
            value={form.projectDate}
            onChange={(e) => set({ projectDate: e.target.value })}
            className={`${MODAL_INPUT} font-mono`}
          />
        </div>
        <div>
          <label className={MODAL_LABEL}>Status</label>
          <div className="mt-1">
            <SelectField
              ariaLabel="Project status"
              value={form.status}
              onValueChange={(v) => set({ status: v })}
              options={toOptions(PROJECT_STATUSES)}
              triggerClassName="h-10"
            />
          </div>
        </div>
        {form.status === "Completed" && (
          <div>
            <label htmlFor="project-handover" className={MODAL_LABEL}>
              Handover date
            </label>
            <input
              id="project-handover"
              type="date"
              max={todayLocal()}
              value={form.completedDate}
              onChange={(e) => set({ completedDate: e.target.value })}
              className={`${MODAL_INPUT} font-mono`}
            />
            <p className="mt-1 text-xs text-ink-secondary">Blank means today.</p>
          </div>
        )}
      </div>

      <fieldset className="space-y-2 rounded-brand border border-ink/10 p-3">
        <legend className={`px-1 ${heading}`}>Specifications</legend>
        {form.specs.map((row, i) => (
          <div key={row.part} className="grid grid-cols-[7.5rem_1fr] items-center gap-2">
            <span className="text-sm text-ink">{row.part}</span>
            <SelectField
              ariaLabel={row.part}
              value={row.option}
              onValueChange={(v) => setSpec(i, { option: v })}
              options={toOptions(formValues(lists, "kitchenMaterial", row.option), "Not decided")}
              triggerClassName="h-9"
            />
            {row.option === SPEC_OTHER && (
              <input
                aria-label={`${row.part}: which material?`}
                placeholder="Which material?"
                maxLength={120}
                value={row.other}
                onChange={(e) => setSpec(i, { other: e.target.value })}
                className={`${MODAL_INPUT} col-start-2 !mt-0`}
              />
            )}
          </div>
        ))}
      </fieldset>

      <fieldset className="space-y-2 rounded-brand border border-ink/10 p-3">
        <legend className={`px-1 ${heading}`}>Payment schedule</legend>
        {form.stagePlan.map((row, i) => (
          <div key={row.stage} className="grid grid-cols-[1fr_4.5rem_9rem] items-end gap-2">
            <span className="min-w-0 pb-2 text-sm text-ink">
              {row.stage}
              {preview && (
                <span className="block font-mono text-xs text-ink-secondary">{formatCurrency(preview[i])}</span>
              )}
            </span>
            <label className="text-xs text-ink-secondary">
              %
              <input
                aria-label={`${row.stage} percent`}
                inputMode="decimal"
                value={row.percent}
                onChange={(e) => setPlan(i, { percent: e.target.value })}
                className={`${MODAL_INPUT} font-mono`}
              />
            </label>
            <label className="text-xs text-ink-secondary">
              Due (optional)
              <input
                aria-label={`${row.stage} due date`}
                type="date"
                value={row.dueDate}
                onChange={(e) => setPlan(i, { dueDate: e.target.value })}
                className={`${MODAL_INPUT} !px-2 font-mono`}
              />
            </label>
          </div>
        ))}
        {totalPercent !== 100 && (
          <p className="text-xs text-danger">
            Adds up to {Number.isFinite(totalPercent) ? `${totalPercent}%` : "an invalid number"}; it must be 100%.
          </p>
        )}
      </fieldset>

      <div>
        <label htmlFor="project-notes" className={MODAL_LABEL}>
          Notes
        </label>
        <input
          id="project-notes"
          placeholder="Finish, or anything worth recording"
          value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
          className={MODAL_INPUT}
        />
      </div>

      {needsReason && (
        <div>
          <label htmlFor="project-reason" className={MODAL_LABEL}>
            Reason for the change
            <RequiredMark />
          </label>
          <input
            id="project-reason"
            autoFocus
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={MODAL_INPUT}
          />
        </div>
      )}
    </ModalForm>
  );
}
