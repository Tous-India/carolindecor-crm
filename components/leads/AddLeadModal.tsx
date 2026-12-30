"use client";

import { useEffect, useState } from "react";
import { useLists } from "@/components/providers/SettingsProvider";
import { formValues } from "@/lib/lists";
import * as Dialog from "@radix-ui/react-dialog";
import { motion, AnimatePresence } from "framer-motion";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { Plus } from "lucide-react";
import {
  CLIENT_TYPES,
  type ClientType,
  type Stage,
} from "@/lib/constants";
import type { LeadClient, OwnerRef, TeamMember } from "@/lib/types";
import { emitLeadCreated } from "@/lib/leadEvents";
import { Toast } from "@/components/Toast";
import { RequiredMark } from "@/components/RequiredMark";
import { StageSelect } from "@/components/leads/StageSelect";
import { InterestedInPicker } from "@/components/InterestedInPicker";
import { SelectField, toOptions } from "@/components/SelectField";
import { useConfirm } from "@/components/ConfirmDialog";
import { MODAL_BODY, MODAL_PANEL } from "@/lib/modalCard";
import { DuplicateWarning, FormFooterMessages } from "@/components/DuplicateWarning";
import type { DuplicateMatch } from "@/lib/duplicates";
import { EMPTY_SITE_FORM, SiteFieldInputs, siteFormFrom } from "@/components/SiteFields";
import { LostFields } from "@/components/leads/StageOutcomeDialog";

const EMPTY_FORM = {
  name: "",
  phone: "",
  email: "",
  clientType: "" as ClientType | "",
  interestedIn: [] as string[],
  // Never preselected: a default here was saved as if someone had chosen it.
  source: "",
  stage: "" as Stage | "",
  estimatedBudget: "",
  nextFollowUpDate: "",
  owner: "",
  ...EMPTY_SITE_FORM,
  lostReason: "",
  lostNote: "",
  enquiryDate: "",
  lastContactedAt: "",
};

function formFromLead(lead: LeadClient) {
  return {
    name: lead.name,
    phone: lead.phone ?? "",
    email: lead.email ?? "",
    clientType: (lead.clientType ?? "") as ClientType | "",
    interestedIn: lead.interestedIn as string[],
    source: lead.source ?? "",
    stage: lead.stage as Stage | "",
    estimatedBudget: lead.estimatedBudget?.toString() ?? "",
    nextFollowUpDate: lead.nextFollowUpDate ? lead.nextFollowUpDate.slice(0, 10) : "",
    owner: typeof lead.owner === "string" ? lead.owner : (lead.owner as OwnerRef)?._id ?? "",
    ...siteFormFrom(lead),
    // Only while Lost: a reopened lead keeps its old reason on the record, and
    // losing it again has to ask afresh.
    lostReason: (lead.stage === "Lost" && lead.lostReason) || "",
    lostNote: (lead.stage === "Lost" && lead.lostNote) || "",
    enquiryDate: lead.enquiryDate?.slice(0, 10) ?? "",
    lastContactedAt: lead.lastContactedAt?.slice(0, 10) ?? "",
  };
}

export function AddLeadModal({
  lead,
  open: openProp,
  onOpenChange: onOpenChangeProp,
  onSaved,
}: {
  lead?: LeadClient;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSaved?: (
    lead: LeadClient,
    meta?: { customerCreated?: boolean; convertedCustomerId?: string | null }
  ) => void;
}) {
  // Assigning to another owner requires team.reassign, matching the server.
  const { can } = usePermissions();
  const isAdmin = can("team.reassign");
  const isEdit = !!lead;
  const controlled = openProp !== undefined;

  const confirm = useConfirm();
  const lists = useLists();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlled ? openProp : internalOpen;

  const [members, setMembers] = useState<TeamMember[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Matches the server reported for this number. Cleared as soon as the
  // number changes, so the warning always describes what is in the field.
  const [duplicates, setDuplicates] = useState<DuplicateMatch[] | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  // Start fresh each time the dialog opens (or opens on a different lead).
  // Done while rendering, not in an effect, so the first frame of the dialog
  // already shows the right values instead of the previous ones.
  const openKey = open ? (lead?._id ?? "new") : null;
  const [lastOpenKey, setLastOpenKey] = useState<string | null>(null);
  if (openKey !== lastOpenKey) {
    setLastOpenKey(openKey);
    if (openKey) {
      setForm(lead ? formFromLead(lead) : EMPTY_FORM);
      setError(null);
      setDuplicates(null);
    }
  }

  useEffect(() => {
    if (open && isAdmin) {
      fetch("/api/team?assignable=1")
        .then((res) => res.json())
        .then((data) => setMembers(data.members ?? []))
        .catch(() => {});
    }
  }, [open, isAdmin]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  function toggleInterestedIn(option: string) {
    setForm((f) => ({
      ...f,
      interestedIn: f.interestedIn.includes(option)
        ? f.interestedIn.filter((o) => o !== option)
        : [...f.interestedIn, option],
    }));
  }

  async function handleClientTypeChange(value: string) {
    if (value === form.clientType) {
      setForm((f) => ({ ...f, clientType: value as ClientType | "" }));
      return;
    }

    setForm((f) => ({ ...f, clientType: value as ClientType | "" }));
  }

  function setOpen(next: boolean) {
    if (controlled) onOpenChangeProp?.(next);
    else setInternalOpen(next);
  }

  function handleOpenChange(next: boolean) {
    if (!next) {
      const baseline = lead ? formFromLead(lead) : EMPTY_FORM;
      const dirty = Object.entries(form).some(
        ([key, value]) => String(value) !== String((baseline as Record<string, unknown>)[key])
      );
      const message = isEdit
        ? "Discard your changes to this lead?"
        : "Discard this lead? Your changes won't be saved.";
      if (dirty) {
        // Radix calls onOpenChange synchronously, so the close can't be
        // awaited here — hold the dialog open and re-close only if the user
        // confirms discarding.
        void confirm({
          title: isEdit ? "Discard your changes?" : "Discard this lead?",
          message: message,
          confirmLabel: "Discard",
          destructive: true,
        }).then((ok) => {
          if (ok) {
            setError(null);
            setOpen(false);
          }
        });
        return;
      }
      setError(null);
    }
    setOpen(next);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await save(false);
  }

  async function save(allowDuplicate: boolean) {
    // The server checks this too; the picker can't use the browser's own
    // "required", so say it here without a round trip.
    if (!form.source && !(isEdit && !lead?.source)) {
      setError("Choose a source.");
      return;
    }
    setError(null);
    setSubmitting(true);

    // The Lost fields only travel with a Lost lead; the server ignores them
    // otherwise, and an Add has no stage at all.
    const { lostReason, lostNote, lastContactedAt, ...rest } = form;
    const payload = {
      ...rest,
      ...(isEdit ? { lastContactedAt } : {}),
      ...(isEdit && form.stage === "Lost" ? { lostReason, lostNote } : {}),
      estimatedBudget: form.estimatedBudget
        ? Number(form.estimatedBudget)
        : undefined,
      owner: isAdmin && form.owner ? form.owner : undefined,
      allowDuplicate,
    };

    const res = await fetch(isEdit ? `/api/leads/${lead!._id}` : "/api/leads", {
      method: isEdit ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    setSubmitting(false);

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      // A known number: show the matches and let the user decide.
      if (res.status === 409 && Array.isArray(data.duplicates)) {
        setDuplicates(data.duplicates);
        return;
      }
      setError(data.error ?? `Failed to ${isEdit ? "save" : "create"} lead.`);
      return;
    }
    setDuplicates(null);

    const data = await res.json();

    if (isEdit) {
      onSaved?.(data.lead, {
        customerCreated: data.customerCreated,
        convertedCustomerId: data.convertedCustomerId,
      });
      setOpen(false);
      return;
    }

    emitLeadCreated();
    setForm(EMPTY_FORM);
    setToast("Lead added");
    setOpen(false);
  }

  const hasDuplicates = !!duplicates && duplicates.length > 0;

  const inputClass =
    "mt-1 block w-full rounded-brand border border-ink/10 bg-white px-3 py-2 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";
  const labelClass = "block text-sm font-medium text-ink";

  return (
    <>
      <Dialog.Root open={open} onOpenChange={handleOpenChange}>
        {!controlled && (
          <Dialog.Trigger asChild>
            {/* Only rendered from md up — below that the header uses an
                icon button. nowrap so the label never breaks mid-phrase. */}
            <button className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-brand gradient-primary px-4 py-2 text-sm font-medium text-white shadow-sm transition-transform duration-150 ease-out hover:scale-[1.02] hover:gradient-primary/90">
              <Plus size={16} />
              Add Lead
            </button>
          </Dialog.Trigger>
        )}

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
                  className={`${MODAL_PANEL} md:w-[92vw] md:max-w-[560px] md:max-h-[85vh]`}
                >
                  <Dialog.Title className="px-6 pt-6 font-heading text-lg font-semibold text-ink">
                    {isEdit ? "Edit Lead" : "Add Lead"}
                  </Dialog.Title>

                  <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
                    <div className={`${MODAL_BODY} space-y-4 px-6 py-4`}>
                      <div className="grid grid-cols-2 gap-3 [&>div]:min-w-0">
                        <div>
                          <label className={labelClass}>
                            Name
                            <RequiredMark />
                          </label>
                          <input
                            required
                            value={form.name}
                            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label className={labelClass}>
                            Phone
                            <RequiredMark />
                          </label>
                          <input
                            required
                            value={form.phone}
                            onChange={(e) => {
                              setForm((f) => ({ ...f, phone: e.target.value }));
                              setDuplicates(null);
                            }}
                            aria-invalid={hasDuplicates || undefined}
                            aria-describedby={hasDuplicates ? "lead-phone-duplicate" : undefined}
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label className={labelClass}>Email</label>
                          <input
                            type="email"
                            value={form.email}
                            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                            className={inputClass}
                          />
                        </div>
                        <div>
                          <label className={labelClass}>
                            Source
                            <RequiredMark />
                          </label>
                          <div className="mt-1">
                            <SelectField
                              ariaLabel="Source"
                              value={form.source}
                              onValueChange={(v) => setForm((f) => ({ ...f, source: v }))}
                              placeholder="Select"
                              // Only an old lead that never had one may stay blank.
                              options={toOptions(
                                formValues(lists, "source", form.source),
                                isEdit && !lead?.source ? "Not recorded" : undefined
                              )}
                              triggerClassName="h-10"
                            />
                          </div>
                        </div>
                        <div>
                          <label className={labelClass}>Client Type</label>
                          <div className="mt-1">
                            <SelectField
                              ariaLabel="Client type"
                              value={form.clientType}
                              onValueChange={handleClientTypeChange}
                              placeholder="Select"
                              options={toOptions(CLIENT_TYPES)}
                              triggerClassName="h-10"
                            />
                          </div>
                        </div>
                        {isEdit && (
                          <div>
                            <label className={labelClass}>Stage</label>
                            {/* Same control as the inline table dropdown, so
                                the stage legend reads identically in both
                                places. Converted stays selectable here — it's
                                one of the two ways conversion is triggered. */}
                            <div className="mt-1">
                              <StageSelect
                                value={(form.stage || "New") as Stage}
                                onValueChange={(stage) =>
                                  setForm((f) => ({ ...f, stage }))
                                }
                                ariaLabel="Stage"
                                triggerClassName="h-10 px-3 text-sm"
                              />
                            </div>
                          </div>
                        )}
                        {isEdit && form.stage === "Lost" && (
                          <LostFields
                            reason={form.lostReason}
                            note={form.lostNote}
                            required={lead!.stage !== "Lost" || !!lead!.lostReason}
                            onChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
                          />
                        )}
                        <div>
                          <label className={labelClass}>Estimated Budget (₹)</label>
                          <input
                            type="number"
                            value={form.estimatedBudget}
                            onChange={(e) =>
                              setForm((f) => ({ ...f, estimatedBudget: e.target.value }))
                            }
                            className={`${inputClass} font-mono`}
                          />
                        </div>
                        <div>
                          <label className={labelClass}>Next Follow-up Date</label>
                          <input
                            type="date"
                            value={form.nextFollowUpDate}
                            onChange={(e) =>
                              setForm((f) => ({ ...f, nextFollowUpDate: e.target.value }))
                            }
                            className={`${inputClass} font-mono`}
                          />
                        </div>
                        <div>
                          <label htmlFor="lead-enquiry-date" className={labelClass}>
                            Enquiry Date
                          </label>
                          <input
                            id="lead-enquiry-date"
                            type="date"
                            value={form.enquiryDate}
                            onChange={(e) => setForm((f) => ({ ...f, enquiryDate: e.target.value }))}
                            className={`${inputClass} font-mono`}
                          />
                          <p className="mt-1 text-xs text-ink-secondary">
                            Blank uses the day the lead was added.
                          </p>
                        </div>
                        {isEdit && (
                          <div>
                            <label htmlFor="lead-last-contacted" className={labelClass}>
                              Last Contacted
                            </label>
                            <input
                              id="lead-last-contacted"
                              type="date"
                              value={form.lastContactedAt}
                              onChange={(e) =>
                                setForm((f) => ({ ...f, lastContactedAt: e.target.value }))
                              }
                              className={`${inputClass} font-mono`}
                            />
                          </div>
                        )}
                        <SiteFieldInputs
                          idPrefix="lead"
                          form={form}
                          onChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
                          dealValueRequired={isEdit && form.stage === "Won" && lead!.stage !== "Won"}
                        />
                        {isAdmin && (
                          <div>
                            <label className={labelClass}>Owner</label>
                            <div className="mt-1">
                              <SelectField
                                ariaLabel="Owner"
                                value={form.owner}
                                onValueChange={(v) => setForm((f) => ({ ...f, owner: v }))}
                                options={[
                                  { value: "", label: "Myself" },
                                  ...members.map((m) => ({ value: m._id, label: m.name })),
                                ]}
                                triggerClassName="h-10"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <div>
                        <label className={labelClass}>Interested In</label>
                        <InterestedInPicker
                          selected={form.interestedIn}
                          onToggle={toggleInterestedIn}
                        />
                      </div>
                    </div>

                    {(hasDuplicates || error) && (
                      <FormFooterMessages>
                        {hasDuplicates && (
                          <DuplicateWarning
                            id="lead-phone-duplicate"
                            matches={duplicates!}
                            busy={submitting}
                            onSaveAnyway={() => void save(true)}
                          />
                        )}
                        {error && (
                          <p role="alert" className="text-sm text-danger">
                            {error}
                          </p>
                        )}
                      </FormFooterMessages>
                    )}

                    <div className="flex shrink-0 items-center justify-end gap-2 border-t border-ink/10 px-6 py-3">
                      <Dialog.Close asChild>
                        <button
                          type="button"
                          className="rounded-brand px-4 py-2 text-sm font-medium text-ink-secondary hover:bg-sidebar"
                        >
                          Cancel
                        </button>
                      </Dialog.Close>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="rounded-brand gradient-primary px-4 py-2 text-sm font-medium text-white shadow-sm"
                      >
                        {submitting ? "Saving..." : isEdit ? "Save Changes" : "Add Lead"}
                      </button>
                    </div>
                  </form>
                </motion.div>
              </Dialog.Content>
            </Dialog.Portal>
          )}
        </AnimatePresence>
      </Dialog.Root>
      {!controlled && <Toast message={toast} />}
    </>
  );
}
