import "server-only";
import { User } from "@/models/User";

/**
 * The lockout guards for per-user permissions.
 *
 * Under the role matrix, the escape hatch was "the admin ROLE always holds
 * permissions.manage and team.remove" — enforced by forcing those keys back
 * on whenever the admin row was written. With permissions attached to
 * individual people that guarantee evaporates: there is no row to force, and
 * an admin can now be an ordinary user who happens to hold the key.
 *
 * So the invariant moves from the role to the collection:
 *
 *   at least one ACTIVE user must hold permissions.manage, at all times.
 *
 * Every path that could break it — revoking the permission, deactivating,
 * removing, or changing a role in a way that resets permissions — has to ask
 * first. A count-based check alone is still racy under concurrent requests,
 * so it is paired with a rule that needs no coordination at all: you can
 * never drop permissions.manage from yourself. That makes the common
 * one-click self-lockout impossible regardless of timing, and leaves only the
 * genuinely concurrent two-admin case to the count.
 */

export const MANAGE_KEY = "permissions.manage";

/** Active users other than `excludeUserId` who hold permissions.manage. */
export async function countOtherManageHolders(excludeUserId: string) {
  return User.countDocuments({
    _id: { $ne: excludeUserId },
    status: "active",
    permissions: MANAGE_KEY,
  });
}

export type GuardFailure = { error: string; status: number };

/**
 * Call before anything that would stop `targetUserId` being an active holder
 * of permissions.manage. Returns null when the action is safe.
 *
 * `actingUserId` is compared against the target so self-revocation can be
 * refused outright rather than allowed-if-someone-else-has-it: an admin who
 * removes their own last access can't undo it, and "someone else can fix it"
 * is a worse guarantee than "this simply can't happen".
 */
export async function assertPermissionsManageSurvives({
  targetUserId,
  actingUserId,
  targetWillHoldManage,
  action,
}: {
  targetUserId: string;
  actingUserId: string;
  /** Will the target still be an active holder after this change? */
  targetWillHoldManage: boolean;
  /** Verb for the message, e.g. "deactivate" or "remove". */
  action: string;
}): Promise<GuardFailure | null> {
  if (targetWillHoldManage) return null;

  if (targetUserId === actingUserId) {
    return {
      error: `You can't ${action} your own permission to manage permissions. Ask another admin to do it.`,
      status: 400,
    };
  }

  const others = await countOtherManageHolders(targetUserId);
  if (others === 0) {
    return {
      error: `This is the only active member who can manage permissions. Give someone else that permission before you ${action} this one.`,
      status: 400,
    };
  }

  return null;
}

/**
 * The same promise for the Admin ROLE. The Team page, the website enquiries
 * and the alerts to admins all look for it, so holding permissions.manage
 * under another role isn't enough.
 *
 * Call before an active admin stops being one: a role change, deactivation or
 * removal. Returns null when another active admin is left.
 */
export async function assertAdminRoleSurvives(
  target: { _id: unknown; role?: string | null; status?: string | null },
  action: string
): Promise<GuardFailure | null> {
  if (target.role !== "admin" || target.status !== "active") return null;
  const others = await User.countDocuments({ _id: { $ne: target._id }, role: "admin", status: "active" });
  if (others > 0) return null;
  return {
    error: `This is the only active Admin. Make someone else an Admin before you ${action} this one.`,
    status: 400,
  };
}
