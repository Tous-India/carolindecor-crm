import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import type { Types } from "mongoose";
import { connectDB } from "@/lib/db";
import { Lead } from "@/models/Lead";
import { User } from "@/models/User";
import { adminIds, createNotifications } from "@/lib/notifications";
import type { InterestedIn } from "@/lib/constants";
import { normalisePhone } from "@/lib/phone";
import { detectSpam } from "@/lib/spam";
import { findDuplicateRecords } from "@/lib/duplicates.server";
import { NOT_SPAM } from "@/lib/spamFilter";

/**
 * Website enquiry intake — the public form on carolindecor.com posts here.
 *
 * This is the only route in the app reachable without a session, so the rules
 * are stricter than anywhere else:
 *
 *  - It authenticates with a shared secret, compared in constant time.
 *  - It FAILS CLOSED. With LEAD_INTAKE_API_KEY unset the route refuses every
 *    request rather than running unauthenticated, so a misconfigured deploy
 *    is a dead form and not an open pipe into the leads table.
 *  - It is meant to be called SERVER-to-SERVER, from PHP. There are
 *    deliberately no CORS headers: browsers cannot call it, which is what
 *    keeps the key out of page source where anyone could read it.
 *  - It never reports whether a phone number is already known, or whether
 *    the enquiry was flagged as spam. Answering either would turn the form
 *    into a lookup tool for the customer list, or teach a bot what to avoid.
 *
 * Nothing that passes authentication is silently thrown away. Spam —
 * a filled honeypot, a link in the message, a number that isn't a valid
 * Indian mobile — is SAVED with isSpam and its reasons, kept out of the
 * lists, counts and notifications, and shown in the Spam view where a
 * wrongly flagged enquiry can be put back with one click.
 */

/** Requests per IP per window. Generous for humans, useless for a bot. */
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 10 * 60 * 1000;

/**
 * Best-effort, in-process rate limiting.
 *
 * Honest about what this is: on a serverless deploy each instance keeps its
 * own counter, so the effective limit is per instance rather than global. It
 * stops a naive flood from one source, which is the realistic threat to a
 * contact form; it is not a substitute for a WAF. The real guard is the API
 * key.
 */
const hits = new Map<string, { count: number; resetAt: number }>();

function rateLimited(ip: string) {
  const now = Date.now();
  const entry = hits.get(ip);

  if (!entry || now > entry.resetAt) {
    hits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    // Opportunistic sweep — without it this map is a slow memory leak on a
    // long-lived server.
    if (hits.size > 5000) {
      for (const [key, value] of hits) if (now > value.resetAt) hits.delete(key);
    }
    return false;
  }

  entry.count += 1;
  return entry.count > RATE_LIMIT;
}

/** Constant-time compare that doesn't leak the key's length either. */
function secretMatches(provided: string, expected: string) {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * The website's "I'm Interested In" dropdown is coarser than the CRM's
 * fourteen layouts, and deliberately so — someone filling in a contact form
 * has not chosen between an L-shape and an island yet.
 *
 * So it only maps where the answer is unambiguous. "Modular Kitchen" tells
 * you nothing about WHICH kitchen, and guessing one would put a fact in the
 * record that the customer never said. The raw answer is written to the
 * activity note below instead, where it reads as what it is: something they
 * mentioned, for the salesperson to firm up on the call.
 */
const INTEREST_MAP: Record<string, InterestedIn[]> = {
  "TV Unit / Vanity": ["TV Unit", "Bathroom Vanity"],
};

export async function POST(request: NextRequest) {
  const expected = process.env.LEAD_INTAKE_API_KEY;
  if (!expected) {
    console.error("[intake] LEAD_INTAKE_API_KEY is not set — refusing the request");
    return NextResponse.json({ error: "Intake is not configured" }, { status: 503 });
  }

  const provided = request.headers.get("x-api-key") ?? "";
  if (!secretMatches(provided, expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";
  if (rateLimited(ip)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  // Honeypot: a field hidden from humans that bots fill in anyway. It used to
  // end the request here with a silent 200. It is now saved as spam instead,
  // because browser autofill fills hidden fields too, and a real customer
  // whose browser did that would otherwise vanish without trace. The
  // response is identical to a clean enquiry's, so a bot still learns
  // nothing.
  const honeypot = !!(str(body.website) || str(body.company_url));

  const name = str(body.name);
  const phoneRaw = str(body.phone);
  const phone = normalisePhone(phoneRaw);
  const email = str(body.email).toLowerCase();
  const interest = str(body.interest);
  const message = str(body.message);
  const page = str(body.page);

  // The only refusals left: a lead needs a name and something in the phone
  // field. That is a 400 the PHP side sees, not a silent drop. A phone
  // that isn't a valid mobile ("NA", eight digits, a foreign number) is no
  // longer refused — it is saved and flagged.
  if (!name || !phoneRaw) {
    return NextResponse.json({ error: "name and phone are required" }, { status: 400 });
  }

  const spamReasons = detectSpam({ phone, name, message, honeypot });
  const isSpam = spamReasons.length > 0;

  await connectDB();

  // Leads need a creator, and a website visitor is not a user. The oldest
  // admin stands in — the same account the seed creates — so the record has
  // a valid author without inventing a fake one.
  const author = await User.findOne({ role: "admin" }, "_id").sort({ createdAt: 1 }).lean();
  if (!author) {
    console.error("[intake] no admin user to attribute the lead to");
    return NextResponse.json({ error: "Intake is not configured" }, { status: 503 });
  }

  const noteLines = [
    "Enquiry from the website contact form.",
    interest ? `Interested in: ${interest}` : null,
    email ? `Email: ${email}` : null,
    phoneRaw && phoneRaw !== phone ? `Phone as entered: ${phoneRaw}` : null,
    page ? `Page: ${page}` : null,
    message ? `Message: ${message}` : null,
  ].filter(Boolean);

  const note = {
    type: "note" as const,
    text: noteLines.join("\n"),
    date: new Date(),
    by: author._id,
  };

  // The same person submitting twice in a day is one enquiry, not two — a
  // double-click, or a second submission after remembering a detail. The
  // repeat lands on the existing lead's timeline and the list stays clean.
  //
  // Only clean into clean. A genuine enquiry is never folded into a lead
  // sitting in the Spam view (nobody would see it), and a spam submission is
  // never folded into a real lead (it would hide there). Either way a new
  // lead is created instead.
  if (!isSpam && phone) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const existing = await Lead.findOne({
      $or: [{ phoneNormalized: phone }, { phoneNormalized: { $exists: false }, phone }],
      createdAt: { $gte: since },
      ...NOT_SPAM,
    }).sort({ createdAt: -1 });

    if (existing) {
      existing.activityLog.push(note);
      await existing.save();
      return NextResponse.json({ ok: true, deduplicated: true }, { status: 200 });
    }
  }

  // An older lead or a customer with this number: still a new lead (a past
  // customer enquiring about a wardrobe is new business), but flagged and
  // pointed at the match. The note deliberately names neither the record nor
  // its owner — whoever this lead is assigned to later may not be allowed to
  // see it; the link is resolved per viewer when the lead is opened.
  let duplicateOf: { kind: "lead" | "customer"; id: Types.ObjectId } | null = null;
  if (phone) {
    const { leads, customers } = await findDuplicateRecords(phone);
    if (customers[0]) duplicateOf = { kind: "customer", id: customers[0]._id as Types.ObjectId };
    else if (leads[0]) duplicateOf = { kind: "lead", id: leads[0]._id as Types.ObjectId };
  }
  if (duplicateOf) {
    note.text += `\nPossible duplicate: this number matches an existing ${duplicateOf.kind}.`;
  }

  const lead = await Lead.create({
    name,
    // The bare ten digits when the number is recognisable; otherwise what was
    // typed, so a flagged lead still shows what the visitor entered.
    phone: phone || phoneRaw.slice(0, 40),
    email: email || undefined,
    source: "Website",
    stage: "New",
    interestedIn: INTEREST_MAP[interest] ?? [],
    // Left unassigned on purpose. Nobody has picked this up yet, and the
    // Unassigned filter plus the dashboard count are what make that visible
    // — quietly handing it to the admin would hide a lead nobody is working.
    owner: null,
    isSpam,
    spamReasons,
    duplicateOf,
    activityLog: [note],
    createdBy: author._id,
  });

  // Spam is kept out of notifications: it would train people to ignore the
  // bell. The count on the Spam tab is how it gets looked at instead.
  if (isSpam) {
    return NextResponse.json({ ok: true, id: String(lead._id) }, { status: 201 });
  }

  // Notifying is best-effort: a failure here must not lose the enquiry, which
  // is already saved above.
  try {
    await createNotifications(await adminIds(), {
      type: "lead_from_website",
      title: "New website enquiry",
      body: `${name}${interest ? ` — ${interest}` : ""}`,
      link: `/leads?lead=${lead._id}`,
      createdBy: null,
    });
  } catch (err) {
    console.error("[intake] lead saved but notifying failed:", err);
  }

  return NextResponse.json({ ok: true, id: String(lead._id) }, { status: 201 });
}
