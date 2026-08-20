import "server-only";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { generateSecret, generateURI, verifySync } from "otplib";

export const TOTP_ISSUER = "Carol InDecor";

/**
 * Clock-drift tolerance in seconds. otplib defaults to 0, which rejects a
 * code the instant its 30s window rolls over — unusable in practice when a
 * phone's clock is slightly off or the user types slowly. ±30s = ±1 step.
 */
const EPOCH_TOLERANCE = 30;

export const BACKUP_CODE_COUNT = 8;

export function createSecret() {
  return generateSecret();
}

export function buildOtpAuthUri(secret: string, accountLabel: string) {
  return generateURI({ issuer: TOTP_ISSUER, label: accountLabel, secret });
}

/** Verifies a 6-digit TOTP code against the user's secret. */
export function verifyTotp(token: string, secret: string) {
  const cleaned = token.replace(/\s/g, "");
  if (!/^\d{6}$/.test(cleaned)) return false;
  try {
    return verifySync({ token: cleaned, secret, epochTolerance: EPOCH_TOLERANCE }).valid;
  } catch {
    return false;
  }
}

/** Human-friendly single-use recovery codes, e.g. "A1B2-C3D4". */
export function generateBackupCodes(count = BACKUP_CODE_COUNT) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I/O/0/1
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    let raw = "";
    for (let j = 0; j < 8; j++) {
      raw += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4)}`);
  }
  return codes;
}

export function normalizeBackupCode(code: string) {
  return code.replace(/[\s-]/g, "").toUpperCase();
}

export async function hashBackupCodes(codes: string[]) {
  return Promise.all(codes.map((c) => bcrypt.hash(normalizeBackupCode(c), 10)));
}

/**
 * Finds which stored hash a submitted backup code matches.
 * Returns the index so the caller can consume (remove) it — codes are
 * single-use.
 */
export async function findBackupCodeIndex(code: string, hashes: string[]) {
  const normalized = normalizeBackupCode(code);
  if (!normalized) return -1;
  for (let i = 0; i < hashes.length; i++) {
    if (await bcrypt.compare(normalized, hashes[i])) return i;
  }
  return -1;
}
