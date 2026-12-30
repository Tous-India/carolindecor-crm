import "server-only";
import mongoose, { type ClientSession } from "mongoose";
import { Setting } from "@/models/Setting";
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
 * first, inside withAdminLock, so two admins acting on each other at the same
 * moment can't both pass the count. On top of that you can never drop
 * permissions.manage from yourself.
 */

export const MANAGE_KEY = "permissions.manage";

/** Not a setting: the record withAdminLock writes to. */
const LOCK_KEY = "lock:admins";

/** Active users other than `excludeUserId` who hold permissions.manage. */
export async function countOtherManageHolders(excludeUserId: string, session?: ClientSession) {
  return User.countDocuments(
    {
      _id: { $ne: excludeUserId },
      status: "active",
      permissions: MANAGE_KEY,
    },
    { session }
  );
}

/**
 * Runs a guard and the change it allows so that no other can overlap it.
 *
 * The first thing inside is a write to one shared record. Otherwise two
 * admins removing each other would both count the other as still there; this
 * makes the second wait, then re-count.
 */
export async function withAdminLock<T>(body: (session: ClientSession) => Promise<T>): Promise<T> {
  await Setting.init();
  // Made beforehand: two transactions can't both create it.
  await Setting.updateOne({ key: LOCK_KEY }, { $setOnInsert: { value: null, version: 0 } }, { upsert: true }).catch(
    (err: { code?: number }) => {
      if (err.code !== 11000) throw err;
    }
  );
  return mongoose.connection.transaction(async (session) => {
    await Setting.updateOne({ key: LOCK_KEY }, { $inc: { version: 1 } }, { session });
    return body(session);
  }) as Promise<T>;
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
  session,
}: {
  targetUserId: string;
  actingUserId: string;
  /** Will the target still be an active holder after this change? */
  targetWillHoldManage: boolean;
  /** Verb for the message, e.g. "deactivate" or "remove". */
  action: string;
  session?: ClientSession;
}): Promise<GuardFailure | null> {
  if (targetWillHoldManage) return null;

  if (targetUserId === actingUserId) {
    return {
      error: `You can't ${action} your own permission to manage permissions. Ask another admin to do it.`,
      status: 400,
    };
  }

  const others = await countOtherManageHolders(targetUserId, session);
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
 * under another role isn't enough: one active Admin must hold it.
 *
 * Call before such an Admin stops being one: a role change, deactivation,
 * removal, or losing permissions.manage. Returns null when another is left.
 */
export async function assertAdminRoleSurvives(
  target: { _id: unknown; role?: string | null; status?: string | null; permissions?: readonly string[] | null },
  action: string,
  session?: ClientSession
): Promise<GuardFailure | null> {
  if (target.role !== "admin" || target.status !== "active" || !target.permissions?.includes(MANAGE_KEY)) return null;
  const others = await User.countDocuments(
    { _id: { $ne: target._id }, role: "admin", status: "active", permissions: MANAGE_KEY },
    { session }
  );
  if (others > 0) return null;
  return {
    error: `This is the only active Admin. Make someone else an Admin before you ${action} this one.`,
    status: 400,
  };
}
