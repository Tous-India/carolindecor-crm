"use client";

import { InterestedInTags } from "@/components/InterestedInPicker";
import { SelectField } from "@/components/SelectField";
import { useCallback, useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Trash2, X } from "lucide-react";
import {
  PROJECT_TYPES,
  PROJECT_MATERIALS,
  SERVICE_REQUEST_TYPES,
  SERVICE_REQUEST_STATUSES,
  type ServiceRequestStatus,
} from "@/lib/constants";
import { formatCurrency } from "@/lib/format";
import { ActivityTimeline } from "@/components/ActivityTimeline";
import { CallLogModal, type CallLogTarget } from "@/components/CallLogModal";
import { useConfirm } from "@/components/ConfirmDialog";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { RecordActionBar } from "@/components/RecordActionBar";
import { AddCustomerModal } from "@/components/customers/AddCustomerModal";
import { ProjectStatusQuickSelect } from "@/components/customers/ProjectStatusSelect";
import { emitProjectChanged, onProjectChanged } from "@/lib/projectEvents";
import { buildCustomerActions } from "@/lib/recordActions";
import type { CustomerClient, ProjectClient, OwnerRef, ServiceRequestClient } from "@/lib/types";
import { formatDate } from "@/lib/formatDate";
import { MODAL_PANEL } from "@/lib/modalCard";
import { DetailField as Field, SiteDetails } from "@/components/SiteFields";
import { WhatsAppButton } from "@/components/WhatsAppButton";
import { LoadError } from "@/components/LoadError";
import { Skeleton } from "@/components/Skeleton";
import { fetchJson } from "@/lib/fetchJson";

const SR_STATUS_STYLES: Record<ServiceRequestStatus, string> = {
  Open: "bg-sky text-ink",
  "In Progress": "bg-butter text-ink",
  Completed: "bg-mint text-ink",
  Cancelled: "bg-neutral-pastel text-ink-secondary",
};

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">{children}</p>
  );
}

const EMPTY_PROJECT = {
  type: PROJECT_TYPES[0] as string,
  material: "" as string,
  amount: "",
  projectDate: "",
  notes: "",
};

const EMPTY_SR = {
  type: SERVICE_REQUEST_TYPES[0] as string,
  notes: "",
};

export function CustomerDetailModal({
  customerId,
  onOpenChange,
  onCustomerChanged,
  onDeleted,
}: {
  customerId: string | null;
  onOpenChange: (open: boolean) => void;
  onCustomerChanged?: () => void;
  /** Deleted; the modal has already closed itself. */
  onDeleted?: (customerId: string) => void;
}) {
  const confirm = useConfirm();
  const { can } = usePermissions();
  const [customer, setCustomer] = useState<CustomerClient | null>(null);
  const [projects, setProjects] = useState<ProjectClient[]>([]);
  const [serviceRequests, setServiceRequests] = useState<ServiceRequestClient[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  // Projects and service requests load separately from the record. Until they
  // have, "none yet" would be a guess.
  const [relatedState, setRelatedState] = useState<"loading" | "loaded" | "failed">("loading");
  // Bumped by Retry to run the load again.
  const [attempt, setAttempt] = useState(0);
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  // See LeadDetailModal for why the call logger lives inside this modal.
  const [callTarget, setCallTarget] = useState<CallLogTarget | null>(null);
  const [submittingNote, setSubmittingNote] = useState(false);

  const [showInvForm, setShowInvForm] = useState(false);
  const [projForm, setProjForm] = useState(EMPTY_PROJECT);
  const [savingInv, setSavingInv] = useState(false);

  const [showSrForm, setShowSrForm] = useState(false);
  const [srForm, setSrForm] = useState(EMPTY_SR);
  const [savingSr, setSavingSr] = useState(false);

  const loadRelated = useCallback(
    (id: string, signal?: AbortSignal) =>
      Promise.all([
        fetchJson(`/api/projects?customer=${id}`, signal),
        fetchJson(`/api/service-requests?customer=${id}`, signal),
      ])
        .then(([invRes, srRes]) => {
          setProjects(invRes.projects ?? []);
          setServiceRequests(srRes.serviceRequests ?? []);
          setRelatedState("loaded");
        })
        .catch(() => {
          // A failed re-read keeps the rows already on screen.
          if (!signal?.aborted) setRelatedState((s) => (s === "loaded" ? s : "failed"));
        }),
    []
  );

  // Start clean for each customer — see LeadDetailModal.
  const [shownId, setShownId] = useState(customerId);
  if (shownId !== customerId) {
    setShownId(customerId);
    setCustomer(null);
    setProjects([]);
    setServiceRequests([]);
    setRelatedState("loading");
    setLoadFailed(false);
    setShowInvForm(false);
    setShowSrForm(false);
  }

  // A project changed from the Projects table while this modal is open —
  // possible via a deep link, and certain once two tabs are involved. Only
  // re-reads while there is a customer on screen, so a closed modal isn't
  // fetching on every edit made elsewhere in the app.
  useEffect(() => {
    if (!customerId) return;
    return onProjectChanged(() => loadRelated(customerId));
  }, [customerId, loadRelated]);

  useEffect(() => {
    if (!customerId) return;
    const abort = new AbortController();
    fetchJson(`/api/customers/${customerId}`, abort.signal)
      .then((data) => setCustomer(data.customer))
      .catch(() => {
        if (!abort.signal.aborted) setLoadFailed(true);
      });
    void loadRelated(customerId, abort.signal);
    return () => abort.abort();
  }, [customerId, loadRelated, attempt]);

  /** Re-reads the record in place, keeping what is on screen if it fails. */
  async function refreshCustomer() {
    if (!customerId) return;
    await fetchJson(`/api/customers/${customerId}`)
      .then((data) => setCustomer(data.customer))
      .catch(() => {});
  }

  function retry() {
    setLoadFailed(false);
    setRelatedState("loading");
    setAttempt((n) => n + 1);
  }

  /** The body of a section that has no rows to show yet. */
  function relatedPlaceholder(what: string) {
    if (relatedState === "failed") {
      return (
        <div className="mt-2">
          <LoadError what={what} onRetry={retry} />
        </div>
      );
    }
    if (relatedState === "loading") {
      return (
        <div role="status" aria-label={`Loading ${what}`} className="mt-2">
          <Skeleton className="h-12 w-full" />
        </div>
      );
    }
    return <p className="mt-2 text-sm text-ink-secondary">No {what} yet.</p>;
  }

  /** One list, rendered as icons below md and labelled above — see the lead
   *  modal for why the two shapes exist. */
  function actionsFor(record: CustomerClient) {
    return buildCustomerActions({
      customer: record,
      canDelete: can("customers.delete"),
      onEdit: () => setEditing(true),
      onDelete: () => void handleDelete(),
      onLogCall: () =>
        setCallTarget({
          kind: "customers",
          id: record._id,
          name: record.name,
          phone: record.phone,
        }),
    });
  }

  async function handleDelete() {
    if (!customer) return;
    const ok = await confirm({
      title: "Delete this customer?",
      message: "This can't be undone.",
      destructive: true,
    });
    if (!ok) return;

    const res = await fetch(`/api/customers/${customer._id}`, { method: "DELETE" });
    if (!res.ok) return;

    const deletedId = customer._id;
    onOpenChange(false);
    onDeleted?.(deletedId);
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!customer || !note.trim()) return;
    setSubmittingNote(true);

    const res = await fetch(`/api/customers/${customer._id}/activity`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "note", text: note.trim() }),
    });

    setSubmittingNote(false);

    if (res.ok) {
      const data = await res.json();
      setCustomer((c) => (c ? { ...c, activityLog: data.customer.activityLog } : c));
      setNote("");
    }
  }

  async function handleAddProject(e: React.FormEvent) {
    e.preventDefault();
    if (!customer) return;
    setSavingInv(true);

    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer: customer._id,
        type: projForm.type,
        material: projForm.material || null,
        amount: Number(projForm.amount),
        projectDate: projForm.projectDate,
        notes: projForm.notes || undefined,
      }),
    });

    setSavingInv(false);

    if (res.ok) {
      setProjForm(EMPTY_PROJECT);
      setShowInvForm(false);
      await loadRelated(customer._id);
      await refreshCustomer();
      onCustomerChanged?.();
      emitProjectChanged();
    }
  }

  async function handleDeleteProject(id: string) {
    if (!customer) return;
    const ok = await confirm({
      title: "Delete this project?",
      message: "This can't be undone.",
      destructive: true,
    });
    if (!ok) return;

    const res = await fetch(`/api/projects/${id}`, { method: "DELETE" });
    if (res.ok) {
      await loadRelated(customer._id);
      await refreshCustomer();
      onCustomerChanged?.();
      emitProjectChanged();
    }
  }

  async function handleAddServiceRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!customer) return;
    setSavingSr(true);

    const res = await fetch("/api/service-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer: customer._id,
        type: srForm.type,
        notes: srForm.notes || undefined,
      }),
    });

    setSavingSr(false);

    if (res.ok) {
      setSrForm(EMPTY_SR);
      setShowSrForm(false);
      await loadRelated(customer._id);
    }
  }

  async function handleSrStatusChange(id: string, status: ServiceRequestStatus) {
    if (!customer) return;
    const previous = serviceRequests;
    setServiceRequests((rs) => rs.map((r) => (r._id === id ? { ...r, status } : r)));

    const res = await fetch(`/api/service-requests/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });

    if (!res.ok) setServiceRequests(previous);
    else await loadRelated(customer._id);
  }

  async function handleDeleteServiceRequest(id: string) {
    if (!customer) return;
    const ok = await confirm({
      title: "Delete this service request?",
      message: "This can't be undone.",
      destructive: true,
    });
    if (!ok) return;

    const res = await fetch(`/api/service-requests/${id}`, { method: "DELETE" });
    if (res.ok) await loadRelated(customer._id);
  }

  const open = !!customerId;
  const inputClass =
    "block w-full rounded-brand border border-ink/10 bg-white px-3 py-2 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";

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
                className={`${MODAL_PANEL} md:w-[92vw] md:max-w-[680px] md:max-h-[85vh]`}
              >
                {!customer ? (
                  <div className="space-y-3 p-6">
                    <Dialog.Title className="sr-only">Customer details</Dialog.Title>
                    {loadFailed ? (
                      <LoadError what="this customer" onRetry={retry} />
                    ) : (
                      <div role="status" aria-label="Loading customer" className="space-y-3">
                        <Skeleton className="h-6 w-40" />
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-3/4" />
                        <Skeleton className="h-24 w-full" />
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="flex shrink-0 items-start justify-between gap-2 px-6 pt-6">
                      <div className="min-w-0">
                        {/* Truncates — see the lead modal. */}
                        <Dialog.Title className="truncate font-heading text-lg font-semibold text-ink">
                          {customer.name}
                        </Dialog.Title>
                        <p className="mt-1 font-mono text-sm text-ink">
                          {formatCurrency(customer.totalProjectValue ?? 0)}{" "}
                          <span className="font-sans text-xs text-ink-secondary">
                            total project value
                          </span>
                        </p>
                      </div>
                      {/* Actions share the name's row — see the lead modal.
                          Three fit here, so all three keep their labels. */}
                      <div className="flex shrink-0 items-center gap-1">
                        <div className="md:hidden">
                          <RecordActionBar
                            variant="icons"
                            label={customer.name}
                            actions={actionsFor(customer)}
                          />
                        </div>
                        <div className="hidden md:block">
                          <RecordActionBar
                            variant="labels"
                            label={customer.name}
                            actions={actionsFor(customer)}
                          />
                        </div>
                        <span aria-hidden className="mx-0.5 h-5 w-px bg-ink/10" />
                        <Dialog.Close asChild>
                          <button
                            aria-label="Close"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-brand text-ink-secondary hover:bg-sidebar hover:text-ink"
                          >
                            <X size={18} />
                          </button>
                        </Dialog.Close>
                      </div>
                    </div>

                    <div className="mt-4 min-h-0 flex-1 space-y-5 overflow-y-auto px-6 pb-6">
                      <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                        <Field
                          label="Phone"
                          mono
                          value={
                            <span className="flex flex-wrap items-center gap-2">
                              {customer.phone}
                              <WhatsAppButton
                                kind="customers"
                                record={customer}
                                onLogged={() => void refreshCustomer()}
                              />
                            </span>
                          }
                        />
                        <Field label="Email" value={customer.email || "-"} />
                        <Field label="Client Type" value={customer.clientType ?? "-"} />
                        <Field label="Owner" value={(customer.owner as OwnerRef)?.name ?? "-"} />
                        <Field
                          label="Created"
                          value={formatDate(customer.createdAt)}
                          mono
                        />
                        <Field
                          label="Source"
                          value={customer.convertedFromLead ? "Converted from lead" : "Direct"}
                        />
                        <SiteDetails record={customer} />
                      </div>

                      {/* Same slot as the Lead detail modal: after the field
                          grid, before the document checklist. */}
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                          Interested In
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <InterestedInTags values={customer.interestedIn ?? []} />
                        </div>
                      </div>


                      {/* Projects */}
                      <div>
                        <div className="flex items-center justify-between">
                          <SectionLabel>Projects</SectionLabel>
                          <button
                            type="button"
                            onClick={() => setShowInvForm((v) => !v)}
                            className="inline-flex items-center gap-1 rounded-brand px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
                          >
                            <Plus size={14} />
                            Add
                          </button>
                        </div>

                        {showInvForm && (
                          <form
                            onSubmit={handleAddProject}
                            className="mt-2 space-y-2 rounded-brand border border-ink/10 bg-sidebar/30 p-3"
                          >
                            <div className="grid grid-cols-2 gap-2">
                              <SelectField
                                ariaLabel="Project type"
                                value={projForm.type}
                                onValueChange={(v) => setProjForm((f) => ({ ...f, type: v }))}
                                triggerClassName="h-10"
                                options={PROJECT_TYPES.map((t) => ({ value: t, label: t }))}
                              />
                              <SelectField
                                ariaLabel="Material"
                                value={projForm.material}
                                onValueChange={(v) => setProjForm((f) => ({ ...f, material: v }))}
                                triggerClassName="h-10"
                                options={[
                                  { value: "", label: "Material (optional)" },
                                  ...PROJECT_MATERIALS.map((p) => ({ value: p, label: p })),
                                ]}
                              />
                              <input
                                required
                                type="number"
                                placeholder="Amount (₹)"
                                value={projForm.amount}
                                onChange={(e) =>
                                  setProjForm((f) => ({ ...f, amount: e.target.value }))
                                }
                                className={`${inputClass} font-mono`}
                              />
                              <input
                                required
                                type="date"
                                value={projForm.projectDate}
                                onChange={(e) =>
                                  setProjForm((f) => ({ ...f, projectDate: e.target.value }))
                                }
                                className={`${inputClass} font-mono`}
                              />
                            </div>
                            <input
                              placeholder="Notes (optional)"
                              value={projForm.notes}
                              onChange={(e) => setProjForm((f) => ({ ...f, notes: e.target.value }))}
                              className={inputClass}
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setShowInvForm(false)}
                                className="rounded-brand px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-sidebar"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                disabled={savingInv}
                                className="rounded-brand gradient-primary px-3 py-1.5 text-xs font-medium text-white shadow-sm"
                              >
                                {savingInv ? "Saving..." : "Add Project"}
                              </button>
                            </div>
                          </form>
                        )}

                        {projects.length === 0 ? (
                          relatedPlaceholder("projects")
                        ) : (
                          <ul className="mt-2 divide-y divide-ink/5 rounded-brand border border-ink/10">
                            {projects.map((inv) => (
                              <li
                                key={inv._id}
                                className="flex items-center justify-between gap-2 px-3 py-2.5"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-sm text-ink">
                                    {inv.type}
                                    {inv.material ? ` · ${inv.material}` : ""}
                                  </p>
                                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                                    <ProjectStatusQuickSelect
                                      project={inv}
                                      onChanged={(updated) =>
                                        setProjects((list) =>
                                          list.map((p) =>
                                            p._id === updated._id ? { ...p, ...updated } : p
                                          )
                                        )
                                      }
                                    />
                                    <span className="font-mono text-xs text-ink-secondary">
                                      {formatDate(inv.projectDate)}
                                      {/* Completion is the date people actually
                                          ask about once a job is done, so it
                                          replaces nothing and is shown beside
                                          the order date rather than instead. */}
                                      {inv.completedDate
                                        ? ` · done ${formatDate(inv.completedDate)}`
                                        : ""}
                                      {inv.notes ? ` · ${inv.notes}` : ""}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  <span className="font-mono text-sm text-ink">
                                    {formatCurrency(inv.amount)}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label="Delete project"
                                    onClick={() => handleDeleteProject(inv._id)}
                                    className="rounded-brand p-1.5 text-ink-secondary hover:bg-danger/10 hover:text-danger"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      {/* Service Requests */}
                      <div>
                        <div className="flex items-center justify-between">
                          <SectionLabel>Service Requests</SectionLabel>
                          <button
                            type="button"
                            onClick={() => setShowSrForm((v) => !v)}
                            className="inline-flex items-center gap-1 rounded-brand px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
                          >
                            <Plus size={14} />
                            Add
                          </button>
                        </div>

                        {showSrForm && (
                          <form
                            onSubmit={handleAddServiceRequest}
                            className="mt-2 space-y-2 rounded-brand border border-ink/10 bg-sidebar/30 p-3"
                          >
                            <SelectField
                              ariaLabel="Service request type"
                              value={srForm.type}
                              onValueChange={(v) => setSrForm((f) => ({ ...f, type: v }))}
                              triggerClassName="h-10"
                              options={SERVICE_REQUEST_TYPES.map((t) => ({ value: t, label: t }))}
                            />
                            <input
                              placeholder="Notes (optional)"
                              value={srForm.notes}
                              onChange={(e) => setSrForm((f) => ({ ...f, notes: e.target.value }))}
                              className={inputClass}
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setShowSrForm(false)}
                                className="rounded-brand px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-sidebar"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                disabled={savingSr}
                                className="rounded-brand gradient-primary px-3 py-1.5 text-xs font-medium text-white shadow-sm"
                              >
                                {savingSr ? "Saving..." : "Add Request"}
                              </button>
                            </div>
                          </form>
                        )}

                        {serviceRequests.length === 0 ? (
                          relatedPlaceholder("service requests")
                        ) : (
                          <ul className="mt-2 divide-y divide-ink/5 rounded-brand border border-ink/10">
                            {serviceRequests.map((sr) => (
                              <li
                                key={sr._id}
                                className="flex items-center justify-between gap-2 px-3 py-2.5"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-sm text-ink">{sr.type}</p>
                                  <p className="font-mono text-xs text-ink-secondary">
                                    {formatDate(sr.requestDate)}
                                    {sr.notes ? ` · ${sr.notes}` : ""}
                                  </p>
                                </div>
                                <div className="flex shrink-0 items-center gap-2">
                                  {/* Keeps its status-coloured pill; only the
                                      list behind it changes. */}
                                  <SelectField
                                    ariaLabel="Change status"
                                    value={sr.status}
                                    onValueChange={(v) =>
                                      handleSrStatusChange(sr._id, v as ServiceRequestStatus)
                                    }
                                    variant="inline"
                                    stopPropagation
                                    triggerClassName={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-brand px-2.5 py-1 text-xs font-medium outline-none focus-visible:ring-1 focus-visible:ring-ink/25 ${SR_STATUS_STYLES[sr.status]}`}
                                    options={SERVICE_REQUEST_STATUSES.map((s) => ({
                                      value: s,
                                      label: s,
                                    }))}
                                  />
                                  <button
                                    type="button"
                                    aria-label="Delete service request"
                                    onClick={() => handleDeleteServiceRequest(sr._id)}
                                    className="rounded-brand p-1.5 text-ink-secondary hover:bg-danger/10 hover:text-danger"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <ActivityTimeline
                        entries={customer.activityLog}
                        note={note}
                        onNoteChange={setNote}
                        onSubmitNote={handleAddNote}
                        submittingNote={submittingNote}
                        onLogCall={() =>
                          setCallTarget({
                            kind: "customers",
                            id: customer._id,
                            name: customer.name,
                            phone: customer.phone,
                          })
                        }
                        inputClass={inputClass}
                      />
                    </div>
                  </>
                )}
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>

      {/* Edit reuses the same modal the table row opens; saving merges the
          result here rather than closing. */}
      {customer && (
        <AddCustomerModal
          customer={customer}
          open={editing}
          onOpenChange={setEditing}
          onSaved={() => {
            // AddCustomerModal reports success without the record, so refetch
            // rather than guess at the merged shape.
            fetch(`/api/customers/${customer._id}`)
              .then((r) => r.json())
              .then((d) => setCustomer(d.customer ?? customer))
              .catch(() => {});
            setEditing(false);
            onCustomerChanged?.();
          }}
        />
      )}

      {/* See LeadDetailModal — portalled from here so it paints above. */}
      <CallLogModal
        target={callTarget}
        onOpenChange={(next) => {
          if (!next) setCallTarget(null);
        }}
        onLogged={(updated) => {
          setCustomer((c) => (c ? { ...c, ...(updated as Partial<typeof c>) } : c));
          setCallTarget(null);
        }}
      />
    </Dialog.Root>
  );
}
