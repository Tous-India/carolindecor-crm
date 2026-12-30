import type { Role } from "@/lib/constants";
import type { PermissionKey } from "@/lib/permissions";
import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    /**
     * Optional because a deactivated or deleted user yields a session with
     * no user at all — the jwt callback empties the token and this callback
     * drops the user, which is what makes every `if (!user) return 401`
     * fire on the request after deactivation.
     */
    user?: {
      id: string;
      role: Role;
      mustChangePassword: boolean;
      /** This user's own permission keys, re-read from the DB per request. */
      permissions: PermissionKey[];
      name?: string | null;
      email?: string | null;
    };
  }

  interface User {
    id: string;
    role: Role;
    mustChangePassword: boolean;
    sessionVersion: number;
  }
}

declare module "next-auth/jwt" {
  /**
   * All optional: the jwt callback returns an empty token to invalidate the
   * session of a user who has been deactivated or deleted.
   */
  interface JWT {
    id?: string;
    role?: Role;
    mustChangePassword?: boolean;
    /** See User.sessionVersion. */
    sessionVersion?: number;
    permissions?: PermissionKey[];
  }
}
