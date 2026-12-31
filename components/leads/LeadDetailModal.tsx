"use client";

import { InterestedInTags } from "@/components/InterestedInPicker";
import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { motion, AnimatePresence } from "framer-motion";
import { X } from "lucide-react";
import { StageBadge } from "@/components/leads/StageBadge";
import { ActivityTimeline } from "@/components/ActivityTimeline";
import { CallLogModal, type CallLogTarget } from "@/components/CallLogModal";
import { RecordActionBar } from "@/components/RecordActionBar";
import { AddLeadModal } from "@/components/leads/AddLeadModal";
import { toggleHot } from "@/components/leads/HotToggle";
import { buildLeadActions } from "@/lib/recordActions";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { useConfirm } from "@/components/ConfirmDialog";
import type { LeadClient, OwnerRef } from "@/lib/types";
import { formatDate } from "@/lib/formatDate";
import { MODAL_BODY, MODAL_PANEL } from "@/lib/modalCard";
import { setLeadSpam } from "@/components/leads/spamActions";
import { DuplicateMatchList } from "@/components/DuplicateWarning";
import { SPAM_REASON_LABELS } from "@/lib/constants";
import { DetailField as Field, SiteDetails } from "@/components/SiteFields";
import { useStageOutcome } from "@/components/leads/StageOutcomeDialog";
import { MessageSentField } from "@/components/MessageSent";
import { WhatsAppButton } from "@/components/WhatsAppButton";
import { LoadError } from "@/components/LoadError";
import { Skeleton } from "@/components/Skeleton";
import { enquiryDateOf } from "@/lib/recordFields";
import { fetchJson } from "@/lib/fetchJson";
import { daysSinceUpdate, followUpStatus, isStuck, type FollowUpStatus } from "@/lib/attention";
import { useSettings } from "@/components/providers/SettingsProvider";

const FOLLOW_UP_STYLES: Record<FollowUpStatus, string> = {
  Overdue: "bg-danger/10 text-danger",
  Today: "bg-butter text-ink",
  Upcoming: "bg-sky text-ink",
  "No date": "bg-neutral-pastel text-ink-secondary",
};
/** A field's value with its label beside it, wrapping under it on a phone. */
function Labelled({ value, label, className }: { value?: string; label?: string | null; className: string }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {value}
      {label && (
        <span className={`whitespace-nowrap rounded-brand px-2 py-0.5 font-sans text-xs font-medium ${className}`}>{label}</span>
      )}
    </span>
  );
}
const daysText = (days: number) => `${days} ${days === 1 ? "day" : "days"}`;

export function LeadDetailModal({
  leadId,
  onOpenChange,
  onChanged,
  onDeleted,
  onViewCustomer,
}: {
  leadId: string | null;
  onOpenChange: (open: boolean) => void;
  /** The record changed — the list behind this modal should refetch. */
  onChanged?: () => void;
  /** Deleted; the modal has already closed itself. */
  onDeleted?: (leadId: string) => void;
  /** Opens the customer this lead was converted into. */
  onViewCustomer?: (customerId: string) => void;
}) {
  const { can } = usePermissions();
  const { stuckDays } = useSettings();
  const confirm = useConfirm();
  const askOutcome = useStageOutcome();
  const [lead, setLead] = useState<LeadClient | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  // Bumped by Retry to run the load again.
  const [attempt, setAttempt] = useState(0);
  const [note, setNote] = useState("");
  // Rendered inside this modal rather than lifted to the page: portalling it
  // from here puts it after the detail dialog in the DOM, so it paints above
  // instead of behind — both sit on the same z tier.
  const [callTarget, setCallTarget] = useState<CallLogTarget | null>(null);
  const [submittingNote, setSubmittingNote] = useState(false);
  const [editing, setEditing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Start clean for each lead. Done while rendering, not in an effect, so the
  // previous lead is never on screen under the new one's name.
  const [shownId, setShownId] = useState(leadId);
  if (shownId !== leadId) {
    setShownId(leadId);
    setLead(null);
    setLoadFailed(false);
    setActionError(null);
  }

  useEffect(() => {
    if (!leadId) return;
    const abort = new AbortController();
    fetchJson(`/api/leads/${leadId}`, abort.signal)
      .then((data) => setLead(data.lead))
      .catch(() => {
        if (!abort.signal.aborted) setLoadFailed(true);
      });
    return () => abort.abort();
  }, [leadId, attempt]);

  /** Re-reads the record in place, keeping what is on screen if it fails. */
  async function reload() {
    if (!leadId) return;
    await fetchJson(`/api/leads/${leadId}`)
      .then((data) => setLead(data.lead))
      .catch(() => {});
  }

  /**
   * Convert, in place.
   *
   * The table row's version opens the new customer instead; here the point
   * is to stay on the record and see it flip to its linked-customer state,
   * so this refetches rather than navigating away. The 409 path matters:
   * a lead converted in another tab should land on the same result, not an
   * error.
   */
  async function handleConvert() {
    if (!lead) return;
    const outcome = await askOutcome({
      stage: "Won",
      title: `Convert "${lead.name}" to a customer?`,
      message: "The lead is kept as a historical record and its stage is set to Won.",
      confirmLabel: "Convert",
      finalDealValue: lead.finalDealValue,
    });
    if (!outcome) return;

    setActionError(null);
    const res = await fetch(`/api/leads/${lead._id}/convert`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(outcome),
    });
    const data = await res.json().catch(() => ({}));
    // A 409 with a customer means it was converted elsewhere; any other
    // refusal has a reason worth showing.
    if (!res.ok && !data.customerId) {
      setActionError(data.error ?? "Couldn't convert this lead. Please try again.");
      return;
    }

    await reload();
    onChanged?.();
  }

  async function handleDelete() {
    if (!lead) return;
    const ok = await confirm({
      title: "Delete this lead?",
      message: "This can't be undone.",
      destructive: true,
    });
    if (!ok) return;

    const res = await fetch(`/api/leads/${lead._id}`, { method: "DELETE" });
    if (!res.ok) return;

    const deletedId = lead._id;
    onOpenChange(false);
    onDeleted?.(deletedId);
  }

  async function handleToggleSpam(record: LeadClient) {
    const toSpam = !record.isSpam;
    if (toSpam) {
      const ok = await confirm({
        title: `Mark "${record.name}" as spam?`,
        message:
          "It moves to the Spam view and leaves every list, count and reminder. Nothing is deleted — Not spam puts it back.",
        confirmLabel: "Mark as spam",
      });
      if (!ok) return;
    }
    setActionError(null);
    const result = await setLeadSpam(record, toSpam);
    if ("error" in result) {
      setActionError(result.error);
      return;
    }
    // The spam route returns the bare lead; keep the resolved fields.
    setLead((prev) => (prev ? { ...prev, ...result.lead } : prev));
    onChanged?.();
  }

  /**
   * One list, rendered twice — as icons beside the close button below md and
   * as a labelled row under the badge above it. Built here rather than inline
   * so the two shapes cannot drift apart.
   */
  function actionsFor(record: LeadClient) {
    return buildLeadActions({
      lead: record,
      canDelete: can("leads.delete"),
      onEdit: () => setEditing(true),
      onDelete: () => void handleDelete(),
      onLogCall: () =>
        setCallTarget({
          kind: "leads",
          id: record._id,
          name: record.name,
          phone: record.phone,
          nextFollowUpDate: record.nextFollowUpDate,
        }),
      onToggleHot: (l) =>
        void toggleHot(l, (updated) => {
          setLead((prev) => (prev ? { ...prev, ...updated } : prev));
          onChanged?.();
        }),
      onConvert: () => void handleConvert(),
      onToggleSpam: (l) => void handleToggleSpam(l),
      onViewCustomer: (customerId) => {
        onOpenChange(false);
        onViewCustomer?.(customerId);
      },
    });
  }

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
    if (!lead || !note.trim()) return;
    setSubmittingNote(true);

    const res = await fetch(`/api/leads/${lead._id}/activity`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "note", text: note.trim() }),
    });

    setSubmittingNote(false);

    if (res.ok) {
      const data = await res.json();
      // The route returns the bare lead; keep the resolved fields.
      setLead((prev) => (prev ? { ...prev, ...data.lead, owner: prev.owner } : prev));
      setNote("");
    }
  }

  const open = !!leadId;
  const followUp = lead ? followUpStatus(lead) : null;
  const waited = lead ? daysSinceUpdate(lead) : null;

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
                className={`${MODAL_PANEL} md:w-[92vw] md:max-w-[640px] md:max-h-[85vh]`}
              >
                {!lead ? (
                  <div className="space-y-3 p-6">
                    <Dialog.Title className="sr-only">Lead details</Dialog.Title>
                    {loadFailed ? (
                      <LoadError
                        what="this lead"
                        onRetry={() => {
                          setLoadFailed(false);
                          setAttempt((n) => n + 1);
                        }}
                      />
                    ) : (
                      <div role="status" aria-label="Loading lead" className="space-y-3">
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
                        {/* Truncates: the action cluster on the right leaves
                            roughly 135px here at 390px, and a wrapped name
                            pushes the whole header onto two lines. */}
                        <Dialog.Title className="truncate font-heading text-lg font-semibold text-ink">
                          {lead.name}
                        </Dialog.Title>
                        <div className="mt-1.5">
                          <StageBadge stage={lead.stage} />
                        </div>
                      </div>
                      {/* Actions share the name's row at every width: icons
                          below md, labelled from md up.

                          Only Edit and Log call keep a label here. All five
                          measure about 530px inside a 640px dialog, which
                          would leave the name roughly 60px — the rest fold
                          into "More". */}
                      <div className="flex shrink-0 items-center gap-1">
                        <div className="md:hidden">
                          <RecordActionBar
                            variant="icons"
                            label={lead.name}
                            actions={actionsFor(lead)}
                          />
                        </div>
                        <div className="hidden md:block">
                          <RecordActionBar
                            variant="labels"
                            labelledKeys={["edit", "call"]}
                            label={lead.name}
                            actions={actionsFor(lead)}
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

                    <div className={`${MODAL_BODY} mt-4 space-y-5 px-6 pb-6`}>
                      {actionError && <p className="text-sm text-danger">{actionError}</p>}
                      {lead.isSpam && (
                        <div className="rounded-brand border border-danger/25 bg-danger/5 px-3 py-2 text-sm text-ink">
                          <span className="font-medium text-danger">In the Spam view.</span>{" "}
                          {(lead.spamReasons ?? []).length > 0 && (
                            <>
                              Flagged because:{" "}
                              {(lead.spamReasons ?? [])
                                .map((r) => SPAM_REASON_LABELS[r] ?? r)
                                .join(", ")}
                              .{" "}
                            </>
                          )}
                          It isn&rsquo;t counted or reminded about until it&rsquo;s marked Not spam.
                        </div>
                      )}
                      {lead.duplicate && (
                        <div className="rounded-brand border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-ink">
                          <span className="font-medium">Possible duplicate:</span> this number was
                          already in the CRM when the enquiry arrived —{" "}
                          <DuplicateMatchList matches={[lead.duplicate]} inline />.
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                        <Field
                          label="Phone"
                          mono
                          value={
                            <span className="flex flex-wrap items-center gap-2">
                              {lead.phone ?? (
                                <span className="font-sans">
                                  Not recorded
                                  <span className="block text-xs text-ink-secondary">
                                    Needed before this lead can become a customer.
                                  </span>
                                </span>
                              )}
                              <WhatsAppButton
                                kind="leads"
                                record={lead}
                                onLogged={() => void reload()}
                              />
                            </span>
                          }
                        />
                        <Field
                          label="WhatsApp Message"
                          value={
                            <MessageSentField
                              kind="leads"
                              record={lead}
                              onChanged={(mark) => {
                                setLead((prev) => (prev ? { ...prev, ...mark } : prev));
                                // For the new timeline entry.
                                void reload();
                                onChanged?.();
                              }}
                            />
                          }
                        />
                        <Field label="Email" value={lead.email || "-"} />
                        <Field label="Source" value={lead.source ?? "Not recorded"} />
                        <Field label="Client Type" value={lead.clientType ?? "-"} />
                        <Field
                          label="Estimated Budget (₹)"
                          value={
                            lead.estimatedBudget
                              ? `₹${lead.estimatedBudget.toLocaleString("en-IN")}`
                              : "-"
                          }
                          mono
                        />
                        <Field
                          label="Next Follow-up"
                          value={
                            <Labelled
                              value={lead.nextFollowUpDate ? formatDate(lead.nextFollowUpDate) : followUp ? undefined : "-"}
                              label={followUp}
                              className={followUp ? FOLLOW_UP_STYLES[followUp] : ""}
                            />
                          }
                          mono
                        />
                        <Field label="Owner" value={(lead.owner as OwnerRef)?.name ?? "-"} />
                        {lead.sheetSalesperson && (
                          <Field label="Salesperson in Excel" value={lead.sheetSalesperson} />
                        )}
                        <Field
                          label="Enquiry Date"
                          value={formatDate(enquiryDateOf(lead))}
                          mono
                        />
                        <Field
                          label="Last Contacted"
                          value={formatDate(lead.lastContactedAt)}
                          mono
                        />
                        <Field
                          label="Days Since Update"
                          value={
                            waited !== null && isStuck(lead, stuckDays) ? (
                              <Labelled label={`Stuck · ${daysText(waited)}`} className="bg-danger/10 text-danger" />
                            ) : waited === null ? (
                              "-"
                            ) : (
                              daysText(waited)
                            )
                          }
                          mono
                        />
                        <Field
                          label="Created"
                          value={formatDate(lead.createdAt)}
                          mono
                        />
                        <SiteDetails record={lead} />
                        {lead.stage === "Lost" && (
                          <Field
                            label="Lost Reason"
                            value={
                              [lead.lostReason, lead.lostNote].filter(Boolean).join(" — ") || "-"
                            }
                            wide
                          />
                        )}
                      </div>

                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                          Interested In
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          <InterestedInTags values={lead.interestedIn ?? []} />
                        </div>
                      </div>


                      <ActivityTimeline
                        entries={lead.activityLog}
                        url={`/api/leads/${lead._id}/activity`}
                        owner={lead.owner}
                        editAnyKey="leads.edit_any"
                        onChanged={(change) => {
                          setLead((l) => (l ? { ...l, ...change } : l));
                          onChanged?.();
                        }}
                        note={note}
                        onNoteChange={setNote}
                        onSubmitNote={handleAddNote}
                        submittingNote={submittingNote}
                        onLogCall={
                          lead.phone
                            ? () =>
                                setCallTarget({
                                  kind: "leads",
                                  id: lead._id,
                                  name: lead.name,
                                  phone: lead.phone,
                                  nextFollowUpDate: lead.nextFollowUpDate,
                                })
                            : undefined
                        }
                        inputClass="rounded-brand border border-ink/10 bg-white px-3 py-2 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
                      />
                    </div>
                  </>
                )}
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>

      {/* Edit reuses the same modal the table row opens. Saving merges the
          result here rather than closing, so you stay on the record. */}
      {lead && (
        <AddLeadModal
          lead={lead}
          open={editing}
          onOpenChange={setEditing}
          onSaved={(updated) => {
            setLead((prev) => (prev ? { ...prev, ...updated } : updated));
            setEditing(false);
            onChanged?.();
          }}
        />
      )}

      {/* Portalled from inside this modal so it lands after the detail
          dialog in the DOM and paints above it — both use --z-modal. */}
      <CallLogModal
        target={callTarget}
        onOpenChange={(next) => {
          if (!next) setCallTarget(null);
        }}
        onLogged={(updated) => {
          // Merge rather than refetch: the response carries the record with
          // its new activity entry already appended.
          setLead((l) => (l ? { ...l, ...(updated as Partial<typeof l>) } : l));
          setCallTarget(null);
        }}
      />
    </Dialog.Root>
  );
}
