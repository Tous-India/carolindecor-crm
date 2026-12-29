import { config } from "dotenv";

// Honour an already-exported MONGODB_URI instead of letting .env.local win.
config({ path: ".env.local", override: false });

import { connectAndAnnounce, printErrorSafely } from "./announceDb";

/**
 * Runs the website spam rules (lib/spam) over Website leads saved before
 * those rules existed, and flags only the ones you approve.
 *
 * Leads from before Phase 1 have no isSpam at all, so live spam still counts
 * in every total until something marks it. This does that, one reviewed id
 * at a time.
 *
 * LIST (the default — never writes):
 *   npx tsx scripts/flag-existing-spam.ts
 *
 * FLAG the ids you approved:
 *   npx tsx scripts/flag-existing-spam.ts --apply --by=<admin email> --ids=<id>,<id>
 *
 * - Never deletes anything. Flagging only sets isSpam + spamReasons and adds
 *   a timeline note; "Not spam" in the app undoes it.
 * - --apply flags ONLY the ids given, and only if each one still matches the
 *   rules right now; an id that isn't a match is refused and named.
 * - --by names the person who approved it, for the timeline entry.
 * - Converted leads are never flagged (the app refuses that too); they are
 *   listed separately so you can see them.
 * - The honeypot can't be detected after the fact — the old intake dropped
 *   those submissions rather than saving them — so only the link and
 *   invalid-mobile rules apply here.
 * - Prints ids, dates, reasons, masked numbers and the link that matched.
 *   Never names or full numbers.
 */

const INTAKE_HEADER = "Enquiry from the website contact form.";

/** The visitor's message(s), from the intake notes on the timeline. */
function intakeMessages(activityLog: { type?: string; text?: string }[] = []) {
  return activityLog
    .filter((a) => a.type === "note" && a.text?.startsWith(INTAKE_HEADER))
    .map((a) => {
      const text = a.text ?? "";
      const at = text.indexOf("\nMessage: ");
      if (at === -1) return "";
      // Message is the last line the intake writes, apart from the duplicate
      // remark the newer intake appends after it.
      return text.slice(at + "\nMessage: ".length).split("\nPossible duplicate:")[0];
    })
    .filter(Boolean);
}

async function main() {
  const argv = process.argv.slice(2);
  const apply = argv.includes("--apply");
  const arg = (name: string) =>
    argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? "";
  const approvedIds = arg("ids")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const byEmail = arg("by").toLowerCase();

  if (apply && (!approvedIds.length || !byEmail)) {
    console.error("--apply needs both --ids=<id>,<id> and --by=<admin email>. Nothing written.");
    process.exit(2);
  }

  const { mongoose } = await connectAndAnnounce(
    `flag existing website spam ${apply ? `(APPLY — ${approvedIds.length} approved id(s))` : "(LIST ONLY — no writes)"}`,
    // Read access when not writing: "write" lets Mongoose build indexes,
    // which would make a dry run change the database.
    { access: apply ? "write" : "read" }
  );

  const { Lead } = await import("@/models/Lead");
  const { User } = await import("@/models/User");
  const { detectSpam, findLink } = await import("@/lib/spam");
  const { normalisePhone, maskPhone } = await import("@/lib/phone");
  const { SPAM_REASON_LABELS } = await import("@/lib/constants");
  const { Customer } = await import("@/models/Customer");

  const [leads, converted] = await Promise.all([
    Lead.collection
      .find(
        { source: "Website", isSpam: { $ne: true } },
        { projection: { name: 1, phone: 1, stage: 1, owner: 1, createdAt: 1, activityLog: 1 } }
      )
      .sort({ createdAt: 1 })
      .toArray(),
    // Same source as lib/convertedLeads (server-only, so not importable here).
    Customer.distinct("convertedFromLead", { convertedFromLead: { $ne: null } }),
  ]);
  const convertedSet = new Set(converted.map(String));

  type Match = {
    id: string;
    created: string;
    stage: string;
    owned: boolean;
    reasons: string[];
    phone: string;
    link: string | null;
    converted: boolean;
  };
  const matches: Match[] = [];

  for (const l of leads) {
    const phone = normalisePhone(l.phone);
    const messages = intakeMessages(l.activityLog);
    const message = messages.join("\n");
    const reasons = detectSpam({ phone, name: l.name, message });
    if (!reasons.length) continue;
    matches.push({
      id: String(l._id),
      created: l.createdAt ? new Date(l.createdAt).toISOString().slice(0, 10) : "?",
      stage: l.stage ?? "?",
      owned: !!l.owner,
      reasons,
      phone: phone ? maskPhone(phone) : "(no digits)",
      link: findLink(message) ?? findLink(l.name),
      converted: convertedSet.has(String(l._id)),
    });
  }

  const flaggable = matches.filter((m) => !m.converted);
  const convertedMatches = matches.filter((m) => m.converted);

  console.log(`\nWebsite leads not yet marked spam: ${leads.length}`);
  console.log(`Match the spam rules:               ${matches.length}  (flaggable ${flaggable.length}, converted ${convertedMatches.length})\n`);

  const label = (r: string) => SPAM_REASON_LABELS[r as keyof typeof SPAM_REASON_LABELS] ?? r;
  const print = (m: Match) =>
    console.log(
      `  ${m.id}  ${m.created}  ${m.stage.padEnd(14)} ${m.owned ? "owned     " : "unassigned"}  ${m.phone.padEnd(12)}  ${m.reasons.map(label).join(", ")}${m.link ? `  [${m.link}]` : ""}`
    );
  if (flaggable.length) {
    console.log("  id                        created     stage          owner       phone         reason(s)  [link]");
    flaggable.forEach(print);
  }
  if (convertedMatches.length) {
    console.log("\n  Converted to a customer — will NOT be flagged, listed for review only:");
    convertedMatches.forEach(print);
  }

  if (!apply) {
    console.log("\nList only — nothing written.");
    if (flaggable.length) {
      console.log("To flag, approve ids from the list above and run:");
      console.log("  npx tsx scripts/flag-existing-spam.ts --apply --by=<admin email> --ids=<id>,<id>");
    }
    await mongoose.disconnect();
    return;
  }

  // --- apply -----------------------------------------------------------------
  const approver = await User.findOne({ email: byEmail, role: "admin" }, "_id email").lean();
  if (!approver) {
    console.error(`\n--by=${byEmail} is not an admin on this database. Nothing written.`);
    await mongoose.disconnect();
    process.exit(2);
  }

  const byId = new Map(flaggable.map((m) => [m.id, m]));
  const refused = approvedIds.filter((id) => !byId.has(id));
  if (refused.length) {
    console.error(
      `\nThese ids are not flaggable matches right now (not a match, already spam, converted, not Website, or no such lead):\n  ${refused.join("\n  ")}\nNothing written.`
    );
    await mongoose.disconnect();
    process.exit(2);
  }

  const now = new Date();
  let flagged = 0;
  for (const id of approvedIds) {
    const m = byId.get(id)!;
    const text = `Marked as spam during the existing-spam review (${m.reasons.map(label).join(", ")}), approved by ${approver.email}`;
    // Raw write so updatedAt isn't touched, guarded so a lead someone marked
    // or converted in the meantime is left alone.
    const res = await Lead.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(id), source: "Website", isSpam: { $ne: true } },
      {
        $set: { isSpam: true, spamReasons: m.reasons },
        $push: {
          activityLog: {
            _id: new mongoose.Types.ObjectId(),
            type: "note",
            text,
            date: now,
            by: approver._id,
            outcome: null,
            durationMinutes: null,
          },
        } as never,
      }
    );
    flagged += res.modifiedCount;
    console.log(`  ${id}  ${res.modifiedCount ? "flagged" : "SKIPPED (changed since listing)"}`);
  }

  const verified = await Lead.collection.countDocuments({
    _id: { $in: approvedIds.map((id) => new mongoose.Types.ObjectId(id)) },
    isSpam: true,
  });
  console.log(`\nflagged: ${flagged}/${approvedIds.length}   verified isSpam in database: ${verified}/${approvedIds.length}`);
  await mongoose.disconnect();
  if (verified !== approvedIds.length) process.exit(1);
}

main().catch((err) => {
  printErrorSafely(err);
  process.exit(1);
});
