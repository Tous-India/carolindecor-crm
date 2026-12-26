"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { DetailField } from "@/components/SiteFields";
import { LoadError } from "@/components/LoadError";
import { Skeleton } from "@/components/Skeleton";
import { Toast, type ToastMessage } from "@/components/Toast";
import { useConfirm } from "@/components/ConfirmDialog";
import { useCanEditRecord, WhatsAppButton } from "@/components/WhatsAppButton";
import { AddProjectModal } from "@/components/customers/AddProjectModal";
import { CustomerDetailModal } from "@/components/customers/CustomerDetailModal";
import { ProjectStatusQuickSelect } from "@/components/customers/ProjectStatusSelect";
import { PaymentsSection } from "@/components/projects/PaymentsSection";
import { usePermissions } from "@/components/permissions/PermissionsProvider";
import { useCachedResource } from "@/lib/useCachedResource";
import { fetchJson } from "@/lib/fetchJson";
import { formatCurrency } from "@/lib/format";
import { formatDate } from "@/lib/formatDate";
import { emitProjectChanged, onProjectChanged } from "@/lib/projectEvents";
import { cityLabel, sectorLabel } from "@/lib/recordFields";
import { specLabel } from "@/lib/projectFields";
import { SPEC_PARTS } from "@/lib/constants";
import type { CustomerClient, OwnerRef, ProjectClient } from "@/lib/types";

type FullProject = Omit<ProjectClient, "customer"> & { customer: CustomerClient };

export default function ProjectPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const confirm = useConfirm();
  const { can } = usePermissions();
  const canEditRecord = useCanEditRecord("customers");
  const { data: project, loadFailed, refresh } = useCachedResource<FullProject | null>(
    `project:${id}`,
    (signal) => fetchJson(`/api/projects/${id}`, signal).then((d) => d.project),
    null
  );
  const [editing, setEditing] = useState(false);
  const [viewCustomer, setViewCustomer] = useState(false);
  const [toast, setToast] = useState<ToastMessage>(null);

  useEffect(() => onProjectChanged(refresh), [refresh]);

  const back = (
    <Link
      href="/customers/projects"
      className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
    >
      <ArrowLeft size={15} />
      Projects
    </Link>
  );

  if (!project) {
    return (
      <div className="space-y-4">
        {back}
        {loadFailed ? (
          <LoadError what="this project" onRetry={refresh} />
        ) : (
          <div role="status" aria-label="Loading project" className="space-y-3">
            <Skeleton className="h-7 w-56" />
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        )}
      </div>
    );
  }

  const { customer } = project;
  const canEdit = can("projects.manage") && canEditRecord(customer);
  const place = [customer.address, sectorLabel(customer), cityLabel(customer)].filter(Boolean).join(", ");
  const card = "rounded-brand border border-ink/5 bg-white p-4 shadow-sm";
  const iconButton =
    "inline-flex h-9 items-center gap-1.5 rounded-brand border border-ink/10 bg-white px-3 text-sm font-medium shadow-sm";

  async function handleDelete() {
    const ok = await confirm({
      title: "Delete this project?",
      message: "This can't be undone.",
      destructive: true,
    });
    if (!ok) return;
    const res = await fetch(`/api/projects/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      const data = await res?.json().catch(() => ({}));
      setToast({ text: data?.error ?? "Could not delete this project.", tone: "danger" });
      return;
    }
    router.replace("/customers/projects");
    emitProjectChanged();
  }

  return (
    <div className="space-y-5">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="break-words font-heading text-xl font-semibold text-ink">
            <button type="button" onClick={() => setViewCustomer(true)} className="text-left hover:underline">
              {customer.name}
            </button>
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-secondary">
            {project.type}
            {canEdit ? (
              <ProjectStatusQuickSelect
                project={project}
                // Read again from the server: the handover date moves with it.
                onChanged={() => {}}
                onError={(text) => setToast({ text, tone: "danger" })}
              />
            ) : (
              <span>· {project.status}</span>
            )}
          </div>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <button type="button" onClick={() => setEditing(true)} className={`${iconButton} text-ink`}>
              <Pencil size={14} />
              Edit
            </button>
            <button type="button" onClick={() => void handleDelete()} className={`${iconButton} text-danger`}>
              <Trash2 size={14} />
              Delete
            </button>
          </div>
        )}
      </div>

      <div className={`grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3 ${card}`}>
        <DetailField
          label="Mobile"
          mono
          value={
            <span className="flex flex-wrap items-center gap-2">
              {customer.phone}
              <WhatsAppButton kind="customers" record={customer} />
            </span>
          }
        />
        <DetailField label="Address" value={place || "-"} />
        <DetailField label="Owner" value={(customer.owner as OwnerRef)?.name ?? "Unassigned"} />
        <DetailField label="Product / scope" value={project.scope || "-"} />
        <DetailField label="Contract value" mono value={formatCurrency(project.amount)} />
        <DetailField label="Steel grade" value={project.material ?? "Not decided"} />
        <DetailField label="Order date" mono value={formatDate(project.projectDate)} />
        <DetailField label="Handover date" mono value={formatDate(project.completedDate)} />
        <DetailField label="Notes" value={project.notes || "-"} />
      </div>

      <section aria-label="Specifications">
        <h2 className="font-heading text-base font-semibold text-ink">Specifications</h2>
        <div className={`mt-2 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4 ${card}`}>
          {SPEC_PARTS.map((part) => {
            const row = project.specs?.find((s) => s.part === part);
            return <DetailField key={part} label={part} value={row ? specLabel(row) : "Not decided"} />;
          })}
        </div>
      </section>

      {can("payments.view") && (
        <PaymentsSection
          projectId={id}
          projectType={project.type}
          customer={customer}
          canRecord={can("payments.manage") && canEditRecord(customer)}
          onNotice={setToast}
        />
      )}

      <AddProjectModal
        open={editing}
        onOpenChange={setEditing}
        onCreated={setToast}
        customer={customer}
        project={project as unknown as ProjectClient}
      />
      <CustomerDetailModal
        customerId={viewCustomer ? customer._id : null}
        onOpenChange={setViewCustomer}
        onCustomerChanged={refresh}
      />
      <Toast message={toast} />
    </div>
  );
}
