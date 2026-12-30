import type { AuthOptions } from "next-auth";
import type { Role } from "@/lib/constants";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/db";
import { sanitizePermissionKeys } from "@/lib/permissions";
import { User } from "@/models/User";
import { findBackupCodeIndex, verifyTotp } from "@/lib/twoFactor";
// Thrown from authorize() so the login page can tell "this account needs a
// 2FA code" apart from "wrong password". next-auth surfaces a thrown error's
// message on the signIn() result.
import {
  ACCOUNT_DEACTIVATED,
  TWO_FACTOR_INVALID,
  TWO_FACTOR_REQUIRED,
} from "@/lib/authErrors";

export const authOptions: AuthOptions = {
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        // Optional: only sent on the second step, by accounts with 2FA on.
        token: { label: "Authentication code", type: "text" },
      },
      async authorize(credentials) {
        if (!credentials?.email || !credentials?.password) return null;

        await connectDB();
        const user = await User.findOne({ email: credentials.email.toLowerCase() });
        if (!user) return null;

        const valid = await bcrypt.compare(credentials.password, user.passwordHash);
        if (!valid) return null;

        // Checked after the password so a wrong guess can't be used to
        // discover which accounts exist and are deactivated.
        if (user.status === "deactivated") throw new Error(ACCOUNT_DEACTIVATED);

        // Accounts without 2FA take exactly the same path as before —
        // nothing below runs for them.
        if (user.twoFactorEnabled && user.twoFactorSecret) {
          const token = (credentials.token ?? "").trim();

          // Password was correct but we need the second factor. Throwing a
          // distinct message lets the UI switch to the code step instead of
          // showing "invalid email or password".
          if (!token) throw new Error(TWO_FACTOR_REQUIRED);

          let accepted = verifyTotp(token, user.twoFactorSecret);

          if (!accepted) {
            // Fall back to a single-use backup code, consuming it on success.
            const codes = (user.twoFactorBackupCodes ?? []) as string[];
            const idx = await findBackupCodeIndex(token, codes);
            if (idx >= 0) {
              codes.splice(idx, 1);
              user.twoFactorBackupCodes = codes;
              await user.save();
              accepted = true;
            }
          }

          if (!accepted) throw new Error(TWO_FACTOR_INVALID);
        }

        return {
          id: user._id.toString(),
          name: user.name,
          email: user.email,
          role: user.role,
          mustChangePassword: user.mustChangePassword,
          sessionVersion: user.sessionVersion ?? 0,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.mustChangePassword = user.mustChangePassword;
        token.sessionVersion = user.sessionVersion;
        return token;
      }

      // On every subsequent call (not just initial sign-in), re-verify
      // mustChangePassword/role against the DB rather than trusting the
      // value frozen into the token at sign-in. Without this, a JWT-strategy
      // session never re-syncs with the DB — a flag flipped after a user's
      // token was issued (e.g. an admin clearing a pending invite's
      // mustChangePassword) stays stale until that user gets a brand-new
      // token, which can trap them in a redirect loop indefinitely.
      if (token.id) {
        await connectDB();
        // .lean() matters here: a hydrated document applies the schema
        // default `permissions: []`, so an unmigrated user whose field is
        // absent would read back as "explicitly no permissions" and the
        // fallback below could never fire. lean() skips defaults, so absent
        // stays absent and is distinguishable from a deliberate empty array.
        const dbUser = await User.findById(
          token.id,
          "name role mustChangePassword status permissions sessionVersion"
        ).lean();

        // Deleted or deactivated: strip the token to nothing. The session
        // callback then yields a session with no user, getSessionUser()
        // returns null, and the proxy redirects to /login — so deactivation
        // takes effect on the very next request instead of waiting for the
        // JWT to expire. This costs no extra query: the re-read below was
        // already happening on every call.
        //
        // The same for a session opened before the sign-in email was changed.
        const outdated = (dbUser?.sessionVersion ?? 0) !== (token.sessionVersion ?? 0);
        if (!dbUser || dbUser.status === "deactivated" || outdated) {
          return {};
        }

        // name is re-read too so editing it in Settings updates the sidebar
        // (via useSession().update()) without needing a fresh sign-in.
        token.name = dbUser.name;
        token.role = dbUser.role;
        token.mustChangePassword = dbUser.mustChangePassword;
        // Permissions ride the token because they're re-read here every
        // request anyway — so a permission toggled off applies to the next
        // request, with no re-login and no extra database round trip.
        //
        // MIGRATION SAFETY: a user whose `permissions` field is ABSENT has
        // never been migrated off the role model. Deploying this code before
        // running scripts/migrate-user-permissions.ts would otherwise strip
        // every permission from everyone — including the last admin, locking
        // the team out of the screen that could fix it. Those users fall back
        // to their role's template, which is exactly what the migration would
        // have given them.
        //
        // An EMPTY array is different and is honoured: that is an admin
        // deliberately revoking everything, and must not silently restore
        // access. Absent means "not migrated"; empty means "no permissions".
        if (dbUser.permissions === undefined || dbUser.permissions === null) {
          const { loadRolePermissions } = await import("@/lib/permissions.server");
          const templates = await loadRolePermissions();
          token.permissions = [...(templates[dbUser.role as keyof typeof templates] ?? [])];
        } else {
          token.permissions = sanitizePermissionKeys(dbUser.permissions);
        }
      }

      return token;
    },
    async session({ session, token }) {
      // An emptied token (deleted or deactivated user) must not produce a
      // usable session — dropping the user is what makes every downstream
      // `if (!user) return 401` fire.
      if (!token?.id) {
        return { ...session, user: undefined } as typeof session;
      }
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role as Role;
        session.user.mustChangePassword = token.mustChangePassword as boolean;
        session.user.permissions = sanitizePermissionKeys(token.permissions);
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};
