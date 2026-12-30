import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { getLists } from "@/lib/settings.server";
import { Customer } from "@/models/Customer";
import { User } from "@/models/User";
import { getSessionUser } from "@/lib/session";
import { requirePermission } from "@/lib/permissions.server";
import { MAX_IMPORT_ROWS, type ParsedCustomerRow } from "@/lib/importCustomers";
import type { ClientType } from "@/lib/constants";
import { parseSiteFields } from "@/lib/recordFields";

/**
 * Creates the confirmed rows. One request for the whole batch.
 *
 * A row that fails is skipped and reported; the rest still import. Failing
 * fifty rows over three bad ones would throw away work the user has already
 * reviewed and approved.
 */
export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  const denied = await requirePermission(user, "customers.create");
  if (denied) return denied;

  await connectDB();
  const body = await request.json();
  const rows: ParsedCustomerRow[] = Array.isArray(body.rows) ? body.rows : [];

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
  let imported = 0;
  const failures: { row: number; message: string }[] = [];

  for (const r of rows) {
    try {
      const owner = (r.ownerEmail && ownerByEmail.get(r.ownerEmail.toLowerCase())) || user!.id;
      // Checked again: these rows come back from the browser.
      const site = parseSiteFields(r, lists, {}, { allowHidden: true });
      if (!site.ok) throw new Error(site.error);
      await Customer.create({
        ...site.value,
        name: r.name,
        phone: r.phone,
        email: r.email,
        // validateCustomerRows() already checked this against the enum, so
        // the cast asserts a fact rather than hiding a doubt.
        clientType: r.clientType as ClientType | undefined,
        owner,
        createdBy: user!.id,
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
        message: err instanceof Error ? err.message : "Could not create this customer.",
      });
    }
  }

  return NextResponse.json({ imported, skipped: failures.length, failures });
}
