import { isValidIndianMobile } from "@/lib/phone";
import type { SpamReason } from "@/lib/constants";

/**
 * Spam rules for website enquiries.
 *
 * Deliberately few and conservative. A wrongly flagged lead is a real
 * customer who never gets a call, so each rule has to be something a genuine
 * kitchen enquiry almost never does. Flagged leads are kept and shown in the
 * Spam view with a count, so a false positive is noticed rather than lost.
 */

/**
 * Something a human pasted as a link: a scheme, a www., or a bare domain
 * with a common TLD.
 *
 * Bare domains need a letter immediately before the dot and a word boundary
 * after the TLD, so "Rs.50000", "12.5ft", "3.5 lakh" and "Sector 14.B" don't
 * read as links. An email address is not a link either: it is stripped
 * before testing, because "you can mail me at name@gmail.com" is exactly what
 * a genuine customer writes.
 */
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/gi;
/**
 * Carol's own site is not a link to flag: "I saw your kitchens on
 * carolindecor.com" is what a genuine customer writes. Stripped like an email
 * address, with any scheme, www. and path. (SEO pitches that name the site
 * still trip the rule when they include their own link, which they nearly
 * always do; the rest can be marked by hand.)
 */
// The domain must END at ".com" (a path may follow); "carolindecor.com.spam.ru"
// and "carolindecor.com-deals.xyz" are someone else's host and stay links.
const OWN_SITE = /(?:https?:\/\/)?(?:www\.)?carolindecor\.com(?:\/\S*|(?![\w-]|\.\w))/gi;
const LINK =
  /\bhttps?:\/\/|\bwww\.|[a-z0-9-]*[a-z]\.(?:com|net|org|info|biz|xyz|top|site|online|link|click|ru|cn|io|co|in|me|ly|shop|store|live|app)\b/i;

export function containsLink(text: string | undefined | null): boolean {
  return findLink(text) !== null;
}

/**
 * The link that containsLink found, with the rest of that word, for showing
 * a reviewer why something was flagged. Capped at 60 characters.
 */
export function findLink(text: string | undefined | null): string | null {
  if (!text) return null;
  const stripped = text.replace(EMAIL, " ").replace(OWN_SITE, " ");
  const m = LINK.exec(stripped);
  if (!m) return null;
  const rest = stripped.slice(m.index).match(/^\S+/)?.[0] ?? m[0];
  return rest.slice(0, 60);
}

export type SpamInput = {
  /** Already normalised — see lib/phone. */
  phone: string;
  name?: string;
  message?: string;
  /** Any hidden honeypot field had a value. */
  honeypot?: boolean;
};

/** Every rule the enquiry trips, in a stable order. Empty means clean. */
export function detectSpam(input: SpamInput): SpamReason[] {
  const reasons: SpamReason[] = [];
  if (input.honeypot) reasons.push("honeypot");
  if (containsLink(input.message) || containsLink(input.name)) reasons.push("link_in_message");
  if (!isValidIndianMobile(input.phone)) reasons.push("invalid_mobile");
  return reasons;
}
