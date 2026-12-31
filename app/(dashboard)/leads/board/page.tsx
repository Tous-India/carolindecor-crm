"use client";

import { useEffect, useMemo, useState } from "react";
import { Flame } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { LoadError } from "@/components/LoadError";
import { RefreshBar, Skeleton } from "@/components/Skeleton";
import { SelectField, toOptions } from "@/components/SelectField";
import { Toast, type ToastMessage } from "@/components/Toast";
import { useCanEditRecord } from "@/components/WhatsAppButton";
import { CustomerDetailModal } from "@/components/customers/CustomerDetailModal";
import { AddLeadModal } from "@/components/leads/AddLeadModal";
import { LeadDetailModal } from "@/components/leads/LeadDetailModal";
import { StageBadge } from "@/components/leads/StageBadge";
import { StageSelect } from "@/components/leads/StageSelect";
import { useStageChange } from "@/components/leads/useStageChange";
import { useCachedResource } from "@/lib/useCachedResource";
import { fetchJson } from "@/lib/fetchJson";
import { formatCurrency } from "@/lib/format";
import { formatDate } from "@/lib/formatDate";
import { isOverdue } from "@/lib/followupDates";
import { onLeadCreated } from "@/lib/leadEvents";
import { cityLabel, sectorLabel } from "@/lib/recordFields";
import { STAGES, UNASSIGNED_LABEL, type Stage } from "@/lib/constants";
import type { LeadClient, OwnerRef } from "@/lib/types";

const EMPTY: LeadClient[] = [];
/** Cards drawn per column at first; Lost alone can run to hundreds. */
const PAGE = 30;
/** Won keeps growing and is mostly history, so it shows only the newest wins. */
const WON_SHOWN = 50;

const customerTag = "shrink-0 rounded-brand bg-mint px-2 py-1 text-xs font-medium text-success";

/** What a card is worth: the agreed price once there is one, else the quotation. */
const cardValue = (l: LeadClient) => l.finalDealValue ?? l.quotationValue ?? 0;

/**
 * Leads as cards, one column per stage.
 *
 * Two ways to move one: drag it, or use the stage menu on the card. The menu
 * is what a phone uses, where dragging would fight with scrolling, and what
 * a keyboard uses. Both go through useStageChange, so Won still asks for the
 * deal value and Lost for the reason.
 */
export default function BoardPage() {
  const canEdit = useCanEditRecord("leads");
  const { data: leads, isRefreshing, showSkeleton, loadFailed, refresh, mutate } = useCachedResource<LeadClient[]>(
    "board:leads",
    (signal) => fetchJson("/api/leads/board", signal).then((d) => d.leads),
    EMPTY
  );
  const [dragging, setDragging] = useState<LeadClient | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  const [shown, setShown] = useState<Partial<Record<Stage, number>>>({});
  const [ownerFilter, setOwnerFilter] = useState("");
  const [viewCustomerId, setViewCustomerId] = useState<string | null>(null);
  const [viewLeadId, setViewLeadId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage>(null);

  const { changeStage, savingId } = useStageChange<LeadClient>({
    // Merged: the saved lead comes back without the owner's name.
    onChanged: (updated) =>
      mutate((list) => list.map((l) => (l._id === updated._id ? { ...l, ...updated, owner: l.owner } : l))),
    onError: (text) => setToast({ text, tone: "danger" }),
  });

  useEffect(() => onLeadCreated(() => refresh()), [refresh]);

  const ownerName = (l: LeadClient) => (l.owner as OwnerRef | null)?.name ?? UNASSIGNED_LABEL;
  const owners = useMemo(() => [...new Set(leads.map(ownerName))].sort(), [leads]);
  const columns = useMemo(() => {
    const by = new Map<Stage, LeadClient[]>(STAGES.map((s) => [s, []]));
    for (const l of leads) if (!ownerFilter || ownerName(l) === ownerFilter) by.get(l.stage)?.push(l);
    // Latest win first; the ones with no date won at the end.
    by.get("Won")?.sort((a, b) => (b.wonAt ?? "").localeCompare(a.wonAt ?? "") || b.updatedAt.localeCompare(a.updatedAt));
    return by;
  }, [leads, ownerFilter]);

  function drop(stage: Stage) {
    const lead = dragging;
    setDragging(null);
    setOver(null);
    if (lead && !lead.isCustomer) void changeStage(lead, stage);
  }

  return (
    <div className="space-y-4">
      <RefreshBar active={isRefreshing && !showSkeleton} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-heading text-xl font-semibold text-ink">Board</h1>
        <div className="flex items-center gap-2">
          {owners.length > 1 && (
            <div className="w-44">
              <SelectField
                ariaLabel="Filter by owner"
                value={ownerFilter}
                onValueChange={setOwnerFilter}
                options={toOptions(owners, "All owners")}
                triggerClassName="h-9"
              />
            </div>
          )}
          <AddLeadModal />
        </div>
      </div>

      {showSkeleton ? (
        <div role="status" aria-label="Loading the board" className="flex gap-3 overflow-hidden">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-80 w-72 shrink-0" />
          ))}
        </div>
      ) : loadFailed ? (
        <LoadError what="the board" onRetry={refresh} />
      ) : leads.length === 0 ? (
        <EmptyState title="No leads yet" description="Add a lead and it appears here under New." />
      ) : (
        // One column fills most of a phone and the next one peeks in, so it
        // is plain that there is more to the side.
        <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-3 md:snap-none">
          {STAGES.map((stage) => {
            const cards = columns.get(stage) ?? [];
            const limit = stage === "Won" ? WON_SHOWN : (shown[stage] ?? PAGE);
            const value = cards.reduce((sum, l) => sum + Math.round(cardValue(l) * 100), 0) / 100;
            return (
              <section
                key={stage}
                aria-label={stage}
                onDragOver={(e) => {
                  if (!dragging) return;
                  e.preventDefault();
                  setOver(stage);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  drop(stage);
                }}
                className={`flex max-h-[calc(100dvh-11rem)] w-[80vw] shrink-0 snap-center flex-col rounded-brand border bg-white/60 md:w-72 ${
                  over === stage && dragging?.stage !== stage ? "border-grad-blue bg-grad-blue/[0.06]" : "border-ink/10"
                }`}
              >
                <header className="shrink-0 border-b border-ink/5 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <StageBadge stage={stage} />
                    <span className="font-mono text-sm text-ink">{cards.length}</span>
                  </div>
                  <p className="mt-1 flex flex-wrap justify-between gap-x-2 text-xs text-ink-secondary">
                    <span className="font-mono">{formatCurrency(value)}</span>
                    {stage === "Won" && cards.length > limit && <span>Showing the latest {limit}</span>}
                  </p>
                </header>
                <ul className="min-h-24 flex-1 space-y-2 overflow-y-auto p-2">
                  {cards.slice(0, limit).map((lead) => {
                    // A customer stays won, so the card can't go anywhere else.
                    const editable = canEdit(lead) && !lead.isCustomer;
                    const customerId = lead.convertedCustomerId;
                    const place = [sectorLabel(lead), cityLabel(lead)].filter(Boolean).join(", ");
                    return (
                      <li
                        key={lead._id}
                        draggable={editable && savingId === null}
                        onDragStart={(e) => {
                          // Text selected on the card can be dragged even
                          // when the card itself can't.
                          if (!editable || savingId !== null) {
                            e.preventDefault();
                            return;
                          }
                          // Firefox won't start a drag that carries nothing.
                          e.dataTransfer.setData("text/plain", lead._id);
                          e.dataTransfer.effectAllowed = "move";
                          setDragging(lead);
                        }}
                        onDragEnd={() => {
                          setDragging(null);
                          setOver(null);
                        }}
                        className={`rounded-brand border border-ink/10 bg-white p-2.5 text-sm shadow-sm ${
                          editable ? "md:cursor-grab" : ""
                        } ${dragging?._id === lead._id || savingId === lead._id ? "opacity-50" : ""}`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setViewLeadId(lead._id)}
                            className="min-w-0 break-words text-left font-medium text-ink hover:underline"
                          >
                            {lead.name}
                          </button>
                          {lead.isHot && (
                            <Flame size={14} aria-label="Hot lead" className="mt-0.5 shrink-0 text-warning" fill="currentColor" />
                          )}
                        </div>
                        {place && <p className="break-words text-xs text-ink-secondary">{place}</p>}
                        <p className="mt-1 flex flex-wrap items-center justify-between gap-x-2 text-xs text-ink-secondary">
                          <span className="font-mono text-ink">
                            {cardValue(lead) ? formatCurrency(cardValue(lead)) : "No value yet"}
                          </span>
                          {/* Nothing is due on a customer's old lead, nor on a Lost one. */}
                          {lead.nextFollowUpDate && !lead.isCustomer && (
                            <span className={stage !== "Lost" && isOverdue(lead.nextFollowUpDate) ? "font-medium text-danger" : ""}>
                              Follow-up {formatDate(lead.nextFollowUpDate)}
                            </span>
                          )}
                        </p>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          {editable ? (
                            <StageSelect
                              value={lead.stage}
                              onValueChange={(next) => void changeStage(lead, next)}
                              disabled={savingId !== null}
                              ariaLabel={`Move ${lead.name}`}
                            />
                          ) : lead.isCustomer ? (
                            customerId ? (
                              <button
                                type="button"
                                aria-label={`Open customer ${lead.name}`}
                                onClick={() => setViewCustomerId(customerId)}
                                className={`${customerTag} underline-offset-2 hover:underline`}
                              >
                                Customer
                              </button>
                            ) : (
                              <span className={customerTag} title="This customer belongs to someone else">
                                Customer
                              </span>
                            )
                          ) : (
                            <span />
                          )}
                          <span className="min-w-0 truncate text-xs text-ink-secondary">{ownerName(lead)}</span>
                        </div>
                      </li>
                    );
                  })}
                  {stage !== "Won" && cards.length > limit && (
                    <li>
                      <button
                        type="button"
                        onClick={() => setShown((s) => ({ ...s, [stage]: limit + PAGE }))}
                        className="w-full rounded-brand py-2 text-xs font-medium text-primary hover:bg-sidebar"
                      >
                        Show more ({cards.length - limit})
                      </button>
                    </li>
                  )}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <LeadDetailModal
        leadId={viewLeadId}
        onOpenChange={(next) => {
          if (!next) setViewLeadId(null);
        }}
        onChanged={refresh}
        onViewCustomer={setViewCustomerId}
        onDeleted={(id) => {
          mutate((list) => list.filter((l) => l._id !== id));
          setToast("Lead deleted");
        }}
      />
      <CustomerDetailModal
        customerId={viewCustomerId}
        onOpenChange={(next) => {
          if (!next) setViewCustomerId(null);
        }}
        onCustomerChanged={refresh}
      />
      <Toast message={toast} />
    </div>
  );
}
