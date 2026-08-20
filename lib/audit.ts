import "server-only";
import { AuditLog, type AuditAction } from "@/models/AuditLog";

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
}) {
  return AuditLog.create({
    action: input.action,
    actor: input.actor.id,
    actorEmail: input.actor.email,
    target: input.target.id,
    targetEmail: input.target.email,
    detail: input.detail ?? "",
  });
}
