import { SPAM_REASON_LABELS } from "@/lib/constants";
import type { LeadClient } from "@/lib/types";

/**
 * Small badges beside a lead's name: why it is in the Spam view, and whether
 * the website intake found its number already in the CRM.
 *
 * The duplicate badge says only that a match exists. Which record it is —
 * and whether this viewer may know — is resolved when the lead is opened.
 */
export function LeadFlags({ lead }: { lead: LeadClient }) {
  const reasons = (lead.spamReasons ?? []).map((r) => SPAM_REASON_LABELS[r] ?? r);
  return (
    <>
      {lead.isSpam && (
        <span
          title={reasons.join(", ") || "Spam"}
          className="mt-0.5 shrink-0 rounded-brand bg-danger/10 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-danger"
        >
          Spam
        </span>
      )}
      {lead.duplicateOf && (
        <span
          title="This number was already in the CRM when the enquiry arrived"
          className="mt-0.5 shrink-0 rounded-brand bg-butter px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-ink"
        >
          Duplicate?
        </span>
      )}
    </>
  );
}
