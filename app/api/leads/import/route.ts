import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { parseInterestedIn } from "@/lib/lists";
import { getLists } from "@/lib/settings.server";
import { Lead } from "@/models/Lead";
import { User } from "@/models/User";
import { getSessionUser } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { MAX_IMPORT_ROWS, type ParsedRow } from "@/lib/importLeads";
import type { ClientType, Stage } from "@/lib/constants";
import { checkStageChange, stageTimestamps } from "@/lib/leadStage";
import { hasPhone, parseLeadSource, parsePastDay, parseSiteFields } from "@/lib/recordFields";

/**
 * Creates the confirmed rows. One request for the whole batch, not one per
 * row.
 *
 * A row that fails is skipped and reported; the rest still import. Failing
 * the whole batch over three bad rows out of fifty would throw away work the
 * user has already reviewed and approved.
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "leads.create");
  if (denied) return denied;

  await connectDB();
  const body = await request.json();
  const rows: ParsedRow[] = Array.isArray(body.rows) ? body.rows : [];

  if (rows.length === 0) {
    return NextResponse.json({ error: "No rows to import." }, { status: 400 });
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    return NextResponse.json(
      { error: `Too many rows. The maximum is ${MAX_IMPORT_ROWS}.` },
      { status: 400 }
    );
  }

  // Resolve owners once rather than per row.
  const emails = [...new Set(rows.map((r) => r.ownerEmail).filter(Boolean))] as string[];
  const owners = emails.length
    ? await User.find(
        { email: { $in: emails.map((e) => e.toLowerCase()) }, status: { $ne: "deactivated" } },
        "email"
      ).lean()
    : [];
  const ownerByEmail = new Map(owners.map((o) => [String(o.email).toLowerCase(), String(o._id)]));

  const lists = await getLists();
  // An older export may bring back an option since hidden.
  const allowHidden = true;
  let imported = 0;
  const failures: { row: number; message: string }[] = [];

  for (const r of rows) {
    try {
      const owner = (r.ownerEmail && ownerByEmail.get(r.ownerEmail.toLowerCase())) || user!.id;
      const stage = (r.stage || "New") as Stage;
      // The rows come back from the browser, so the preview having checked
      // them proves nothing: the same rules run again here.
      if (!hasPhone(r.phone)) throw new Error("Phone is required.");
      const source = parseLeadSource(r.source, lists, { allowHidden });
      if (!source.ok) throw new Error(source.error);
      const site = parseSiteFields(r, lists, {}, { allowHidden });
      if (!site.ok) throw new Error(site.error);
      const interested = parseInterestedIn(r.interestedIn, lists, { allowHidden });
      if (!interested.ok) throw new Error(interested.error);
      const enquiryDate = parsePastDay(r.enquiryDate, "Enquiry date");
      if (!enquiryDate.ok) throw new Error(enquiryDate.error);
      const lastContactedAt = parsePastDay(r.lastContactedAt, "Last contacted date");
      if (!lastContactedAt.ok) throw new Error(lastContactedAt.error);
      const check = checkStageChange({ previous: null, next: stage, given: r, lists, allowHidden });
      if (!check.ok) throw new Error(check.error);

      // A row arriving as Won or Lost gets its date the same way an edit
      // would. The spreadsheet carries no win date, so it is the import.
      const { lostAt, wonAt } = stageTimestamps({
        previous: null,
        next: stage,
        current: {},
        isConverted: false,
      });
      await Lead.create({
        name: r.name,
        phone: r.phone,
        email: r.email,
        // The model checks this one against its enum.
        clientType: r.clientType as ClientType | undefined,
        interestedIn: interested.value,
        source: source.value,
        ...site.value,
        ...check.set,
        enquiryDate: enquiryDate.value,
        lastContactedAt: lastContactedAt.value,
        stage,
        lostAt,
        wonAt,
        owner,
        createdBy: user!.id,
        estimatedBudget: r.estimatedBudget,
        nextFollowUpDate: r.nextFollowUpDate ? new Date(r.nextFollowUpDate) : undefined,
        isHot: !!r.isHot,
        // Flagged so an imported duplicate is traceable later.
        importedAt: new Date(),
        activityLog: [
          {
            type: "note",
            text: `Created by import from a spreadsheet (row ${r.row}).`,
            date: new Date(),
            by: user!.id,
          },
        ],
      });
      imported++;
    } catch (err) {
      failures.push({
        row: r.row,
        message: err instanceof Error ? err.message : "Could not create this lead.",
      });
    }
  }

  return NextResponse.json({
    imported,
    skipped: failures.length,
    failures,
  });
}
