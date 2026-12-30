import "server-only";
import type { ClientSession, Types } from "mongoose";
import { AuditLog, type AuditAction, type AuditRecordKind } from "@/models/AuditLog";

/**
 * Writes an audit row.
 *
 * Emails are denormalised alongside the ids on purpose: the log has to stay
 * readable after a user is removed, and a dangling ObjectId tells you nothing
 * about who did what.
 *
 * Unlike notifications, a failure here is NOT swallowed. The whole point of
 * the password-reset entry is that the action can't happen unobserved, so if
 * it can't be recorded the action should fail rather than proceed silently.
 */
export async function recordAudit(input: {
  action: AuditAction;
  actor: { id: string; email: string };
  target: { id: string; email: string };
  detail?: string;
}, session?: ClientSession) {
  await AuditLog.create(
    [
      {
        action: input.action,
        actor: input.actor.id,
        actorEmail: input.actor.email,
        target: input.target.id,
        targetEmail: input.target.email,
        detail: input.detail ?? "",
      },
    ],
    { session }
  );
}

const DELETE_ACTION: Record<Exclude<AuditRecordKind, "setting">, AuditAction> = {
  lead: "lead_deleted",
  customer: "customer_deleted",
  project: "project_deleted",
  service_request: "service_request_deleted",
};

/**
 * One audit row per deleted record.
 *
 * Call it with what was read BEFORE the delete — afterwards there is nothing
 * left to read a name from. Like recordAudit, a failure is not swallowed.
 */
export async function recordDeletions(input: {
  kind: keyof typeof DELETE_ACTION;
  actor: { id: string; email?: string | null };
  records: { id: unknown; label: string; detail?: string }[];
}, session?: ClientSession) {
  if (input.records.length === 0) return;
  await AuditLog.insertMany(
    input.records.map((r) => ({
      action: DELETE_ACTION[input.kind],
      actor: input.actor.id,
      // Required on the schema, and an empty string fails "required".
      actorEmail: input.actor.email || "(unknown)",
      recordKind: input.kind,
      recordId: r.id,
      recordLabel: r.label,
      detail: r.detail ?? "",
    })),
    { session }
  );
}

/** A change to one project's money or handover date, saved with the change itself. */
export async function recordProjectEvent(
  input: {
    action: Extract<
      AuditAction,
      "payment_recorded" | "payment_edited" | "payment_cancelled" | "contract_changed" | "handover_date_cleared"
    >;
    actor: { id: string; email?: string | null };
    project: Types.ObjectId | string;
    label: string;
    detail: string;
  },
  session?: ClientSession
) {
  await AuditLog.create(
    [
      {
        action: input.action,
        actor: input.actor.id,
        actorEmail: input.actor.email || "(unknown)",
        recordKind: "project",
        recordId: input.project,
        recordLabel: input.label,
        detail: input.detail,
      },
    ],
    { session }
  );
}

/** A change under Settings → Lists or Settings → Business, saved with the change itself. */
export async function recordSettingsChange(
  input: {
    action: Extract<AuditAction, "list_changed" | "business_settings_changed">;
    actor: { id: string; email?: string | null };
    setting: unknown;
    detail: string;
  },
  session?: ClientSession
) {
  await AuditLog.create(
    [
      {
        action: input.action,
        actor: input.actor.id,
        actorEmail: input.actor.email || "(unknown)",
        recordKind: "setting",
        recordId: input.setting as Types.ObjectId,
        recordLabel: "Settings",
        detail: input.detail,
      },
    ],
    { session }
  );
}

/** An edited or deleted note or call. `detail` keeps the text it had. */
export async function recordActivityChange(
  input: {
    action: Extract<AuditAction, "activity_edited" | "activity_deleted">;
    actor: { id: string; email?: string | null };
    kind: "lead" | "customer";
    record: { id: unknown; label: string };
    detail: string;
  },
  session?: ClientSession
) {
  await AuditLog.create(
    [
      {
        action: input.action,
        actor: input.actor.id,
        actorEmail: input.actor.email || "(unknown)",
        recordKind: input.kind,
        recordId: input.record.id as Types.ObjectId,
        recordLabel: input.record.label,
        detail: input.detail,
      },
    ],
    { session }
  );
}
