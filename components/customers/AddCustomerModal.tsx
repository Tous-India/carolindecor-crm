"use client";

import { SelectField, toOptions } from "@/components/SelectField";
import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { motion, AnimatePresence } from "framer-motion";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { Plus } from "lucide-react";
import { CLIENT_TYPES, type ClientType } from "@/lib/constants";
import type { CustomerClient, OwnerRef, TeamMember } from "@/lib/types";
import { RequiredMark } from "@/components/RequiredMark";
import { MODAL_PANEL } from "@/lib/modalCard";
import { DuplicateWarning, FormFooterMessages } from "@/components/DuplicateWarning";
import type { DuplicateMatch } from "@/lib/duplicates";
import { InterestedInPicker } from "@/components/InterestedInPicker";
import { EMPTY_SITE_FORM, SiteFieldInputs, siteFormFrom } from "@/components/SiteFields";

const EMPTY_FORM = {
  name: "",
  phone: "",
  email: "",
  clientType: "" as ClientType | "",
  interestedIn: [] as string[],
  owner: "",
  ...EMPTY_SITE_FORM,
};

function formFromCustomer(customer: CustomerClient) {
  return {
    name: customer.name,
    phone: customer.phone,
    email: customer.email ?? "",
    clientType: (customer.clientType ?? "") as ClientType | "",
    interestedIn: (customer.interestedIn ?? []) as string[],
    owner:
      typeof customer.owner === "string" ? customer.owner : (customer.owner as OwnerRef)?._id ?? "",
    ...siteFormFrom(customer),
  };
}

export function AddCustomerModal({
  customer,
  open: openProp,
  onOpenChange: onOpenChangeProp,
  onSaved,
}: {
  customer?: CustomerClient;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSaved?: (customer: CustomerClient) => void;
}) {
  // Assigning to another owner requires team.reassign, matching the server.
  const { can } = usePermissions();
  const isAdmin = can("team.reassign");
  const isEdit = !!customer;
  const controlled = openProp !== undefined;

  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlled ? openProp : internalOpen;

  const [members, setMembers] = useState<TeamMember[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Matches the server reported for this number. Cleared as soon as the
  // number changes, so the warning always describes what is in the field.
  const [duplicates, setDuplicates] = useState<DuplicateMatch[] | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  // Start fresh each time the dialog opens (or opens on a different
  // customer). Done while rendering, not in an effect, so the first frame of
  // the dialog already shows the right values instead of the previous ones.
  const openKey = open ? (customer?._id ?? "new") : null;
  const [lastOpenKey, setLastOpenKey] = useState<string | null>(null);
  if (openKey !== lastOpenKey) {
    setLastOpenKey(openKey);
    if (openKey) {
      setForm(customer ? formFromCustomer(customer) : EMPTY_FORM);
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

  function setOpen(next: boolean) {
    if (controlled) onOpenChangeProp?.(next);
    else setInternalOpen(next);
  }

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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await save(false);
  }

  async function save(allowDuplicate: boolean) {
    setError(null);
    setSubmitting(true);

    const payload = {
      ...form,
      owner: isAdmin && form.owner ? form.owner : undefined,
      allowDuplicate,
    };

    const res = await fetch(isEdit ? `/api/customers/${customer!._id}` : "/api/customers", {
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
      setError(data.error ?? `Failed to ${isEdit ? "save" : "create"} customer.`);
      return;
    }
    setDuplicates(null);

    const data = await res.json();

    if (isEdit) {
      onSaved?.(data.customer);
      setOpen(false);
      return;
    }

    onSaved?.(data.customer);
    setForm(EMPTY_FORM);
    setOpen(false);
  }

  const hasDuplicates = !!duplicates && duplicates.length > 0;

  const inputClass =
    "mt-1 block w-full rounded-brand border border-ink/10 bg-white px-3 py-2 text-sm shadow-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary";
  const labelClass = "block text-sm font-medium text-ink";

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      {!controlled && (
        <Dialog.Trigger asChild>
          {/* Only rendered from md up — see AddLeadModal. */}
          <button className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-brand gradient-primary px-4 py-2 text-sm font-medium text-white shadow-sm transition-transform duration-150 ease-out hover:scale-[1.02] hover:gradient-primary/90">
            <Plus size={16} />
            Add Customer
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
                className={`${MODAL_PANEL} md:w-[92vw] md:max-w-[520px] md:max-h-[85vh]`}
              >
                <Dialog.Title className="px-6 pt-6 font-heading text-lg font-semibold text-ink">
                  {isEdit ? "Edit Customer" : "Add Customer"}
                </Dialog.Title>

                <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
                  <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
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
                          aria-describedby={hasDuplicates ? "customer-phone-duplicate" : undefined}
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
                      <SiteFieldInputs
                        idPrefix="customer"
                        form={form}
                        onChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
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

                    {/* Same position as the Lead form: after the identity and
                        ownership fields, before the document checklist. */}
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
                          id="customer-phone-duplicate"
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
                      {submitting ? "Saving..." : isEdit ? "Save Changes" : "Add Customer"}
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
