import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { Lead } from "@/models/Lead";
import { User } from "@/models/User";
import { getSessionUser } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { MAX_IMPORT_ROWS, type ParsedRow } from "@/lib/importLeads";
import type { ClientType, InterestedIn, Source, Stage } from "@/lib/constants";
import { stageTimestamps } from "@/lib/leadStage";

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

  let imported = 0;
  const failures: { row: number; message: string }[] = [];

  for (const r of rows) {
    try {
      const owner = (r.ownerEmail && ownerByEmail.get(r.ownerEmail.toLowerCase())) || user!.id;
      const stage = (r.stage || "New") as Stage;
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
        // validateRows() already checked every one of these against its
        // enum, so the cast asserts a fact rather than hiding a doubt.
        clientType: r.clientType as ClientType | undefined,
        interestedIn: (r.interestedIn ?? []) as InterestedIn[],
        source: r.source as Source,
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
