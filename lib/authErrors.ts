/**
 * Sentinels thrown from authorize() and surfaced on the signIn() result.
 * They live here rather than in lib/auth.ts so the login page can import
 * them without pulling the server-only auth module into the client bundle.
 */
export const TWO_FACTOR_REQUIRED = "2FA_REQUIRED";
export const TWO_FACTOR_INVALID = "2FA_INVALID";
/** Correct credentials, but the account has been deactivated. */
export const ACCOUNT_DEACTIVATED = "ACCOUNT_DEACTIVATED";
