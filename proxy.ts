import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

const PUBLIC_PATHS = ["/login", "/change-password", "/forgot-password"];

// Endpoints a signed-in user with mustChangePassword:true must still be able
// to reach — otherwise the mustChangePassword guard below redirects the
// user's own POST to change their password before it ever runs, permanently
// trapping them on /change-password with no way out.
const MUST_CHANGE_PASSWORD_ALLOWLIST = ["/api/account/change-password"];

export default async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (
    PUBLIC_PATHS.includes(pathname) ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/reset-password") ||
    // Cron routes authenticate with a bearer secret, not a session cookie —
    // without this they'd be redirected to /login and never run.
    pathname.startsWith("/api/cron/") ||
    // Website enquiry intake. Called server-to-server by carolindecor.com,
    // which has no session cookie to send; without this exemption every
    // submission would be answered with a redirect to the login page and the
    // form would silently stop working. The route authenticates itself with
    // a shared secret and fails closed if that secret is unset.
    pathname.startsWith("/api/public/")
  ) {
    return NextResponse.next();
  }

  const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });

  if (!token) {
    const loginUrl = new URL("/login", req.nextUrl);
    loginUrl.searchParams.set("callbackUrl", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (token.mustChangePassword && !MUST_CHANGE_PASSWORD_ALLOWLIST.includes(pathname)) {
    return NextResponse.redirect(new URL("/change-password", req.nextUrl));
  }

  // Page authorisation is NOT done here any more. Middleware runs on the
  // edge and can't query MongoDB for the permission matrix, and the role
  // baked into the JWT goes stale the moment an Admin edits permissions —
  // a role check here would either lag behind the matrix or contradict it.
  // /team and /settings/permissions are gated by server-component guards in
  // their layouts, which read the live matrix per request.
  return NextResponse.next();
}

export const config = {
  // icon.png and apple-icon.png are exempt for the same reason favicon.ico
  // is: they are Next file-convention icons requested by the browser on
  // pages a signed-out visitor can reach. Without the exemption they 307 to
  // /login and the browser gets HTML where it asked for an image — the tab
  // then silently falls back to favicon.ico and the apple-touch-icon fails
  // outright.
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|api/auth|brand/).*)",
  ],
};
