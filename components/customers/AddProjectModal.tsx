"use client";

import { useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { SelectField, toOptions } from "@/components/SelectField";
import { RequiredMark } from "@/components/RequiredMark";
import { MODAL_PANEL } from "@/lib/modalCard";
import { emitProjectChanged } from "@/lib/projectEvents";
import { PROJECT_TYPES, PROJECT_MATERIALS, PROJECT_STATUSES } from "@/lib/constants";
import type { CustomerClient } from "@/lib/types";

/** Today as yyyy-mm-dd in LOCAL time — toISOString() would shift the date. */
function todayLocal() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60_000).toISOString().slice(0, 10);
}

const EMPTY = {
  customer: "",
  type: PROJECT_TYPES[0] as string,
  material: "",
  // "Design" — a project is recorded when the order lands, which is the start
  // of the work rather than the end.
  status: PROJECT_STATUSES[0] as string,
  amount: "",
  projectDate: "",
  notes: "",
};

/**
 * Adds a project from the Projects page.
 *
 * The same record could already be created from a customer's detail view, and
 * that path stays — but it is the wrong one when the project is what you came
 * to record. It requires knowing which customer to open before you can start,
 * which is backwards: you are entering an order, and the customer is one of
 * its fields.
 *
 * So the customer is a picker here rather than context. Everything else
 * mirrors the inline form in CustomerDetailModal, and both POST to the same
 * endpoint — the server owns the validation either way.
 */
export function AddProjectModal({
  open,
  onOpenChange,
  onCreated,
  /** Preselects the picker when opened from a customer's row. */
  defaultCustomerId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (message: string) => void;
  defaultCustomerId?: string | null;
}) {
  const [form, setForm] = useState(EMPTY);
  const [customers, setCustomers] = useState<CustomerClient[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset on open rather than on close, so the fields don't visibly blank out
  // during the exit animation.
  useEffect(() => {
    if (!open) return;
    queueMicrotask(() => {
      setForm({
        ...EMPTY,
        customer: defaultCustomerId ?? "",
        projectDate: todayLocal(),
      });
      setError(null);
    });
  }, [open, defaultCustomerId]);

  // Fetched per open: a customer added in another tab should be pickable
  // without a reload, and the list is small enough that caching it would buy
  // nothing but staleness.
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    // Deferred out of the effect body for the same reason the reset above is:
    // a synchronous setState here cascades an extra render on every open.
    queueMicrotask(() => setLoadingCustomers(true));
    fetch("/api/customers", { signal: controller.signal })
      .then((res) => res.json())
      .then((data) => setCustomers(data.customers ?? []))
      .catch((err) => {
        if (err.name !== "AbortError") setError("Could not load customers.");
      })
      .finally(() => setLoadingCustomers(false));
    return () => controller.abort();
  }, [open]);

  const customerOptions = useMemo(
    () => customers.map((c) => ({ value: c._id, label: c.name })),
    [customers]
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;

    if (!form.customer) {
      setError("Choose a customer.");
      return;
    }
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          customer: form.customer,
          type: form.type,
          material: form.material || null,
          status: form.status,
          amount,
          projectDate: form.projectDate,
          notes: form.notes || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not save this project.");
        return;
      }
      const name = customers.find((c) => c._id === form.customer)?.name ?? "customer";
      emitProjectChanged();
      onCreated(`Project added for ${name}.`);
      onOpenChange(false);
    } catch {
      setError("Could not save this project.");
    } finally {
      setSaving(false);
    }
  }

  const inputClass =
    "mt-1 block w-full rounded-brand border border-ink/10 bg-white px-3 py-2 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";
  const labelClass = "block text-sm font-medium text-ink";

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-[var(--z-modal-backdrop)] bg-ink/30 backdrop-blur-sm"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
              />
            </Dialog.Overlay>
            <Dialog.Content asChild forceMount>
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.15 }}
                className={`${MODAL_PANEL} md:w-[92vw] md:max-w-[480px] md:max-h-[85vh]`}
              >
                <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-5">
                  <div className="min-w-0">
                    <Dialog.Title className="font-heading text-base font-semibold text-ink">
                      Add project
                    </Dialog.Title>
                    <p className="text-sm text-ink-secondary">
                      A unit sold to an existing customer.
                    </p>
                  </div>
                  <Dialog.Close asChild>
                    <button
                      aria-label="Close"
                      className="rounded-brand p-1.5 text-ink-secondary hover:bg-sidebar"
                    >
                      <X size={18} />
                    </button>
                  </Dialog.Close>
                </div>

                <form
                  onSubmit={handleSubmit}
                  className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-5 pt-4"
                >
                  <div>
                    <label className={labelClass}>
                      Customer
                      <RequiredMark />
                    </label>
                    <div className="mt-1">
                      <SelectField
                        ariaLabel="Customer"
                        value={form.customer}
                        onValueChange={(v) => setForm((f) => ({ ...f, customer: v }))}
                        disabled={loadingCustomers || customerOptions.length === 0}
                        placeholder={
                          loadingCustomers
                            ? "Loading customers…"
                            : customerOptions.length === 0
                              ? "No customers yet"
                              : "Choose a customer"
                        }
                        options={customerOptions}
                        triggerClassName="h-10"
                      />
                    </div>
                    {!loadingCustomers && customerOptions.length === 0 && (
                      <p className="mt-1 text-xs text-ink-secondary">
                        A project belongs to a customer — convert a lead or add a customer first.
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3 [&>div]:min-w-0">
                    <div>
                      <label className={labelClass}>
                        Type
                        <RequiredMark />
                      </label>
                      <div className="mt-1">
                        <SelectField
                          ariaLabel="Project type"
                          value={form.type}
                          onValueChange={(v) => setForm((f) => ({ ...f, type: v }))}
                          options={toOptions(PROJECT_TYPES)}
                          triggerClassName="h-10"
                        />
                      </div>
                    </div>
                    <div>
                      <label className={labelClass}>Material</label>
                      <div className="mt-1">
                        <SelectField
                          ariaLabel="Material"
                          value={form.material}
                          onValueChange={(v) => setForm((f) => ({ ...f, material: v }))}
                          options={[
                            { value: "", label: "Not decided yet" },
                            ...PROJECT_MATERIALS.map((m) => ({ value: m, label: m })),
                          ]}
                          triggerClassName="h-10"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className={labelClass}>Status</label>
                    <div className="mt-1">
                      <SelectField
                        ariaLabel="Project status"
                        value={form.status}
                        onValueChange={(v) => setForm((f) => ({ ...f, status: v }))}
                        options={toOptions(PROJECT_STATUSES)}
                        triggerClassName="h-10"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 [&>div]:min-w-0">
                    <div>
                      <label htmlFor="project-amount" className={labelClass}>
                        Amount (₹)
                        <RequiredMark />
                      </label>
                      <input
                        id="project-amount"
                        required
                        type="number"
                        min="1"
                        inputMode="numeric"
                        placeholder="385000"
                        value={form.amount}
                        onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label htmlFor="project-date" className={labelClass}>
                        Date
                        <RequiredMark />
                      </label>
                      <input
                        id="project-date"
                        required
                        type="date"
                        value={form.projectDate}
                        onChange={(e) => setForm((f) => ({ ...f, projectDate: e.target.value }))}
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="project-notes" className={labelClass}>
                      Notes
                    </label>
                    <input
                      id="project-notes"
                      placeholder="Layout, finish, or anything worth recording"
                      value={form.notes}
                      onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                      className={inputClass}
                    />
                  </div>

                  {error && (
                    <p
                      role="alert"
                      className="rounded-brand bg-danger/10 px-3 py-2 text-sm text-danger"
                    >
                      {error}
                    </p>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <Dialog.Close asChild>
                      <button
                        type="button"
                        className="rounded-brand px-3 py-2 text-sm font-medium text-ink-secondary hover:bg-sidebar"
                      >
                        Cancel
                      </button>
                    </Dialog.Close>
                    <button
                      type="submit"
                      disabled={saving}
                      className="gradient-primary rounded-brand px-4 py-2 text-sm font-medium shadow-sm"
                    >
                      {saving ? "Saving…" : "Add project"}
                    </button>
                  </div>
                </form>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
