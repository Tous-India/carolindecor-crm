import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { getLists } from "@/lib/settings.server";
import { User } from "@/models/User";
import { getSessionUser } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { importDuplicateReport } from "@/lib/duplicates.server";
import {
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  parseWorkbook,
  validateRows,
} from "@/lib/importLeads";

/**
 * Parses and validates an upload WITHOUT writing anything.
 *
 * The user confirms this plan before any lead is created — an import that
 * half-happens because row 40 was malformed is worse than one that refuses
 * to start.
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "leads.create");
  if (denied) return denied;

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
  }
  if (file.size > MAX_IMPORT_BYTES) {
    return NextResponse.json(
      { error: `File is too large (${(file.size / 1024 / 1024).toFixed(1)}MB). Maximum is 5MB.` },
      { status: 400 }
    );
  }
  if (!/\.(csv|xlsx|xls)$/i.test(file.name)) {
    return NextResponse.json(
      { error: "Unsupported file type. Upload a .csv, .xlsx or .xls file." },
      { status: 400 }
    );
  }

  let raw;
  try {
    raw = await parseWorkbook(Buffer.from(await file.arrayBuffer()), file.name);
  } catch {
    return NextResponse.json({ error: "Could not read that file." }, { status: 400 });
  }

  if (raw.length === 0) {
    return NextResponse.json({ error: "The first sheet has no rows." }, { status: 400 });
  }
  if (raw.length > MAX_IMPORT_ROWS) {
    return NextResponse.json(
      {
        error: `That file has ${raw.length} rows. The maximum is ${MAX_IMPORT_ROWS} — split it and import in batches.`,
      },
      { status: 400 }
    );
  }

  await connectDB();
  const { valid, errors } = validateRows(raw, await getLists());

  // Owner is matched by email; anything blank or unmatched falls to the
  // importing user, and the preview says which so it isn't a surprise.
  const emails = [...new Set(valid.map((v) => v.ownerEmail).filter(Boolean))] as string[];
  const owners = emails.length
    ? await User.find({ email: { $in: emails.map((e) => e.toLowerCase()) } }, "email").lean()
    : [];
  const knownEmails = new Set(owners.map((o) => String(o.email).toLowerCase()));
  const unmatchedOwners = emails.filter((e) => !knownEmails.has(e.toLowerCase()));

  // Duplicates are imported, not blocked — but each one is listed, with a
  // link to the existing record where this user may open it. Numbers are
  // compared normalised, against leads AND customers, and against earlier
  // rows of the same file.
  const { duplicateRows, duplicateDetails } = await importDuplicateReport(user!, valid);

  return NextResponse.json({
    totalRows: raw.length,
    validCount: valid.length,
    errors,
    duplicateRows,
    duplicateDetails,
    unmatchedOwners,
    rows: valid,
  });
}
