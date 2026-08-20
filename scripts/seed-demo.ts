import { config } from "dotenv";
// Honour an already-exported MONGODB_URI (how this is run against a
// non-local database) instead of letting .env.local overwrite it.
config({ path: ".env.local", override: false });
import { writeFileSync, readFileSync, existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { connectAndAnnounce, deleteByIds } from "./announceDb";
// Type-only, so these are erased and cannot run before dotenv above.
import type {
  ClientType,
  InterestedIn,
  Source,
  Stage,
  ProjectType,
  ProjectMaterial,
  ProjectStatus,
  ServiceRequestType,
  ServiceRequestStatus,
} from "@/lib/constants";

/**
 * Demonstration leads, customers, projects and service requests.
 *
 * Every id this creates is written to scripts/.demo-seed-ids.json, and
 * `--clean` deletes exactly those ids and nothing else. That ledger is the
 * whole point: the obvious alternative — matching on a name prefix or a
 * "demo" tag — silently misses any record that has since been renamed or
 * edited, and leaves it behind looking like real data. See AGENTS.md.
 *
 *   npx tsx scripts/seed-demo.ts            # create
 *   npx tsx scripts/seed-demo.ts --clean    # remove exactly what was created
 *   npx tsx scripts/seed-demo.ts --dry-run  # print the plan, write nothing
 *
 * Refuses to run against anything that doesn't look like a development
 * database unless --force is passed. Demo records in production are worse
 * than no demo records.
 */

const LEDGER = join(process.cwd(), "scripts", ".demo-seed-ids.json");

const argv = process.argv.slice(2);
const CLEAN = argv.includes("--clean");
const DRY_RUN = argv.includes("--dry-run");
const FORCE = argv.includes("--force");

/** Whole days from now, as a Date. Negative is the past. */
function daysOut(n: number) {
  const d = new Date();
  d.setHours(10, 0, 0, 0);
  d.setDate(d.getDate() + n);
  return d;
}

type LeadSeed = {
  name: string;
  phone: string;
  email?: string;
  clientType: ClientType;
  interestedIn: InterestedIn[];
  source: Source;
  stage: Stage;
  estimatedBudget?: number;
  isHot?: boolean;
  /** Days from now; negative is overdue. */
  followUpIn?: number;
  createdDaysAgo: number;
  tags?: string[];
  notes?: { text: string; type: "call" | "note" | "email"; daysAgo: number; outcome?: string; minutes?: number }[];
  /** No owner — exercises the Unassigned filter and dashboard count. */
  unassigned?: boolean;
};

// Spread across every stage so the pipeline tabs, the dashboard bars and the
// follow-up windows all have something to show. Sonipat/Kundli area, since
// that is the service region.
const LEADS: LeadSeed[] = [
  {
    name: "Rajesh Malik", phone: "9812345671", email: "rajesh.malik@example.com",
    clientType: "Homeowner", interestedIn: ["L-Shaped Kitchen"], source: "Website",
    stage: "New", estimatedBudget: 320000, createdDaysAgo: 1, followUpIn: 2,
    notes: [{ text: "Enquiry from website contact form. 3BHK in Sector 15.", type: "note", daysAgo: 1 }],
  },
  {
    name: "Sunita Chauhan", phone: "9812345672", email: "sunita.c@example.com",
    clientType: "Homeowner", interestedIn: ["Island Kitchen", "Walk-In Wardrobe"], source: "Referral",
    stage: "New", estimatedBudget: 850000, isHot: true, createdDaysAgo: 2, followUpIn: 1,
    tags: ["premium"],
    notes: [{ text: "Referred by Mr. Ahlawat. Wants island with breakfast counter.", type: "note", daysAgo: 2 }],
  },
  {
    name: "Deepak Sehrawat", phone: "9812345673",
    clientType: "Homeowner", interestedIn: ["Straight-Line Kitchen"], source: "Walk-in",
    stage: "New", estimatedBudget: 180000, createdDaysAgo: 3, followUpIn: 4,
    notes: [{ text: "Walked into Sector 14 showroom. Budget conscious.", type: "note", daysAgo: 3 }],
  },
  {
    name: "Meena Rathee", phone: "9812345674", email: "meena.rathee@example.com",
    clientType: "Homeowner", interestedIn: ["Parallel Kitchen", "Sliding Door Wardrobe"], source: "Social Media",
    stage: "New", estimatedBudget: 410000, createdDaysAgo: 4, followUpIn: 3,
  },
  {
    name: "Ankit Bhardwaj", phone: "9812345675",
    clientType: "Homeowner", interestedIn: ["TV Unit", "Bathroom Vanity"], source: "Call",
    stage: "New", estimatedBudget: 95000, createdDaysAgo: 5, unassigned: true,
    notes: [{ text: "Called the showroom line. Nobody assigned yet.", type: "note", daysAgo: 5 }],
  },

  {
    name: "Vikram Dahiya", phone: "9812345676", email: "vikram.dahiya@example.com",
    clientType: "Homeowner", interestedIn: ["U-Shaped Kitchen"], source: "Referral",
    stage: "Contacted", estimatedBudget: 520000, createdDaysAgo: 8, followUpIn: 1,
    notes: [
      { text: "Discussed U-shape vs parallel for a 10x12 kitchen.", type: "call", daysAgo: 6, outcome: "Connected", minutes: 12 },
      { text: "Sent finish catalogue over WhatsApp.", type: "note", daysAgo: 6 },
    ],
  },
  {
    name: "Pooja Antil", phone: "9812345677", email: "pooja.antil@example.com",
    clientType: "Homeowner", interestedIn: ["Hinged Wardrobe", "Loft & Storage Unit"], source: "Website",
    stage: "Contacted", estimatedBudget: 240000, createdDaysAgo: 9, followUpIn: -1,
    notes: [{ text: "No answer, trying again tomorrow.", type: "call", daysAgo: 3, outcome: "No answer" }],
  },
  {
    name: "Harish Solanki", phone: "9812345678",
    clientType: "Commercial", interestedIn: ["Modular Interiors"], source: "Exhibition",
    stage: "Contacted", estimatedBudget: 1400000, isHot: true, createdDaysAgo: 11, followUpIn: 2,
    tags: ["office-fitout"],
    notes: [
      { text: "Met at the Sonipat home expo. Office pantry + storage for 40-seat floor.", type: "note", daysAgo: 11 },
      { text: "Asked for a GST-inclusive estimate.", type: "call", daysAgo: 5, outcome: "Connected", minutes: 18 },
    ],
  },
  {
    name: "Neha Kaushik", phone: "9812345679", email: "neha.kaushik@example.com",
    clientType: "Homeowner", interestedIn: ["Custom / G-Shape Kitchen"], source: "Existing Client",
    stage: "Contacted", estimatedBudget: 460000, createdDaysAgo: 12, followUpIn: 5,
    notes: [{ text: "Sister of an existing client. Second home in Kundli.", type: "note", daysAgo: 12 }],
  },

  {
    name: "Arun Malhotra", phone: "9812345680", email: "arun.m@example.com",
    clientType: "Homeowner", interestedIn: ["Island Kitchen"], source: "Referral",
    stage: "Site Visit", estimatedBudget: 780000, isHot: true, createdDaysAgo: 15, followUpIn: 1,
    notes: [
      { text: "Site visit done at TDI City. Kitchen opens to dining, island works.", type: "note", daysAgo: 4 },
      { text: "Confirmed appointment for measurement.", type: "call", daysAgo: 2, outcome: "Connected", minutes: 7 },
    ],
  },
  {
    name: "Kavita Yadav", phone: "9812345681",
    clientType: "Homeowner", interestedIn: ["Sliding Door Wardrobe", "Mirror & Finish Options"], source: "Website",
    stage: "Site Visit", estimatedBudget: 195000, createdDaysAgo: 16, followUpIn: 3,
    notes: [{ text: "Visited on Saturday. Wants mirror-finish sliding doors.", type: "note", daysAgo: 5 }],
  },
  {
    name: "Sandeep Kadyan", phone: "9812345682", email: "sandeep.kadyan@example.com",
    clientType: "Builder / Developer", interestedIn: ["Straight-Line Kitchen", "Hinged Wardrobe"], source: "Builder",
    stage: "Site Visit", estimatedBudget: 3200000, isHot: true, createdDaysAgo: 18, followUpIn: 2,
    tags: ["bulk", "12-units"],
    notes: [
      { text: "12 flats in a Kundli project. Standard kitchen + wardrobe per unit.", type: "note", daysAgo: 18 },
      { text: "Walked the site with the site engineer.", type: "call", daysAgo: 6, outcome: "Connected", minutes: 25 },
    ],
  },
  {
    name: "Ritu Panwar", phone: "9812345683", email: "ritu.panwar@example.com",
    clientType: "Architect / Interior Designer", interestedIn: ["Modular Interiors", "TV Unit"], source: "Architect / Designer",
    stage: "Site Visit", estimatedBudget: 640000, createdDaysAgo: 19, followUpIn: 4,
    notes: [{ text: "Specifying for a client in Sector 23. Wants finish samples.", type: "email", daysAgo: 7 }],
  },

  {
    name: "Mohit Grewal", phone: "9812345684", email: "mohit.grewal@example.com",
    clientType: "Homeowner", interestedIn: ["L-Shaped Kitchen", "Loft & Storage Unit"], source: "Walk-in",
    stage: "Measurement", estimatedBudget: 385000, createdDaysAgo: 22, followUpIn: 1,
    notes: [
      { text: "Measurements taken. 9x11 kitchen, loft above the utility door.", type: "note", daysAgo: 3 },
      { text: "Confirmed SS 304 for the base units.", type: "call", daysAgo: 1, outcome: "Connected", minutes: 9 },
    ],
  },
  {
    name: "Anjali Tanwar", phone: "9812345685",
    clientType: "Homeowner", interestedIn: ["Walk-In Wardrobe"], source: "Referral",
    stage: "Measurement", estimatedBudget: 290000, isHot: true, createdDaysAgo: 24, followUpIn: -2,
    notes: [{ text: "Measured the spare bedroom for a walk-in. Awaiting layout sign-off.", type: "note", daysAgo: 5 }],
  },
  {
    name: "Jagdeep Saini", phone: "9812345686", email: "jagdeep.saini@example.com",
    clientType: "Homeowner", interestedIn: ["Parallel Kitchen"], source: "Social Media",
    stage: "Measurement", estimatedBudget: 355000, createdDaysAgo: 25, followUpIn: 6,
  },

  {
    name: "Priyanka Ahlawat", phone: "9812345687", email: "priyanka.a@example.com",
    clientType: "Homeowner", interestedIn: ["Island Kitchen", "Sliding Door Wardrobe"], source: "Referral",
    stage: "Quotation Sent", estimatedBudget: 920000, isHot: true, createdDaysAgo: 30, followUpIn: 2,
    tags: ["premium"],
    notes: [
      { text: "Quotation sent: island in SS 304 with matte finish, 2 wardrobes.", type: "email", daysAgo: 4 },
      { text: "Asked about a phased payment schedule.", type: "call", daysAgo: 1, outcome: "Connected", minutes: 15 },
    ],
  },
  {
    name: "Naveen Hooda", phone: "9812345688", email: "naveen.hooda@example.com",
    clientType: "Commercial", interestedIn: ["Modular Interiors", "Bathroom Vanity"], source: "Call",
    stage: "Quotation Sent", estimatedBudget: 1750000, createdDaysAgo: 33, followUpIn: 3,
    tags: ["office-fitout"],
    notes: [{ text: "Quotation sent for the cafeteria fitout. Comparing with one other vendor.", type: "email", daysAgo: 6 }],
  },
  {
    name: "Simran Kaur", phone: "9812345689",
    clientType: "Homeowner", interestedIn: ["U-Shaped Kitchen", "TV Unit"], source: "Website",
    stage: "Quotation Sent", estimatedBudget: 540000, createdDaysAgo: 35, followUpIn: -3,
    notes: [{ text: "Quote sent, no response in a week. Chase.", type: "note", daysAgo: 3 }],
  },

  {
    name: "Rakesh Nandal", phone: "9812345690", email: "rakesh.nandal@example.com",
    clientType: "Homeowner", interestedIn: ["Straight-Line Kitchen"], source: "Walk-in",
    stage: "Won", estimatedBudget: 210000, createdDaysAgo: 40,
    notes: [{ text: "Agreed on the revised quote. Advance to follow.", type: "call", daysAgo: 8, outcome: "Connected", minutes: 11 }],
  },
  {
    name: "Shweta Beniwal", phone: "9812345691",
    clientType: "Homeowner", interestedIn: ["Hinged Wardrobe", "Bathroom Vanity"], source: "Referral",
    stage: "Won", estimatedBudget: 165000, createdDaysAgo: 44,
    notes: [{ text: "Confirmed. Not yet converted to a customer record.", type: "note", daysAgo: 6 }],
  },

  {
    name: "Tarun Bhatia", phone: "9812345692", email: "tarun.bhatia@example.com",
    clientType: "Homeowner", interestedIn: ["Island Kitchen"], source: "Website",
    stage: "Lost", estimatedBudget: 700000, createdDaysAgo: 50,
    notes: [{ text: "Went with a wooden modular vendor on price.", type: "note", daysAgo: 10 }],
  },
  {
    name: "Geeta Sharma", phone: "9812345693",
    clientType: "Homeowner", interestedIn: ["Sliding Door Wardrobe"], source: "Call",
    stage: "Lost", estimatedBudget: 130000, createdDaysAgo: 55,
    notes: [{ text: "Wrong number — enquiry was for a different city.", type: "call", daysAgo: 20, outcome: "Wrong number" }],
  },
  {
    name: "Mahesh Phogat", phone: "9812345694", email: "mahesh.p@example.com",
    clientType: "Builder / Developer", interestedIn: ["Straight-Line Kitchen"], source: "Builder",
    stage: "Lost", estimatedBudget: 2400000, createdDaysAgo: 60, unassigned: true,
    notes: [{ text: "Project shelved. Revisit next financial year.", type: "note", daysAgo: 15 }],
  },
];

type CustomerSeed = {
  name: string;
  phone: string;
  email?: string;
  clientType: ClientType;
  interestedIn: InterestedIn[];
  createdDaysAgo: number;
  projects: { type: ProjectType; material?: ProjectMaterial; status?: ProjectStatus; amount: number; daysAgo: number; notes?: string }[];
  serviceRequests?: { type: ServiceRequestType; status: ServiceRequestStatus; daysAgo: number; notes?: string }[];
  notes?: { text: string; type: "call" | "note" | "email"; daysAgo: number; outcome?: string; minutes?: number }[];
  unassigned?: boolean;
};

const CUSTOMERS: CustomerSeed[] = [
  {
    name: "Ravinder Kaushik", phone: "9811100001", email: "ravinder.kaushik@example.com",
    clientType: "Homeowner", interestedIn: ["L-Shaped Kitchen", "Sliding Door Wardrobe"], createdDaysAgo: 120,
    projects: [
      { type: "Modular Kitchen", material: "Stainless Steel 304", status: "Completed", amount: 425000, daysAgo: 110, notes: "L-shape with tall unit" },
      { type: "Wardrobe", material: "Galvanized Steel", status: "Completed", amount: 148000, daysAgo: 96, notes: "Master bedroom, 8ft sliding" },
      { type: "TV Unit", material: "Stainless Steel 304", status: "Design", amount: 92000, daysAgo: 5, notes: "Living room, added this month" },
    ],
    serviceRequests: [{ type: "Annual Service", status: "Completed", daysAgo: 30, notes: "Hinge and channel servicing" }],
    notes: [{ text: "Handover completed. Very happy — agreed to a testimonial video.", type: "note", daysAgo: 90 }],
  },
  {
    name: "Sneha Malik", phone: "9811100002", email: "sneha.malik@example.com",
    clientType: "Homeowner", interestedIn: ["Island Kitchen"], createdDaysAgo: 95,
    projects: [
      { type: "Modular Kitchen", material: "Stainless Steel 304", status: "Completed", amount: 810000, daysAgo: 88, notes: "Island with breakfast counter" },
      { type: "Bathroom Vanity", material: "Galvanized Steel", status: "In Production", amount: 58000, daysAgo: 9, notes: "Guest bath, added this month" },
    ],
    serviceRequests: [{ type: "Shutter Alignment", status: "Open", daysAgo: 4, notes: "Two shutters sagging near the sink" }],
    notes: [{ text: "Called about shutter alignment under warranty.", type: "call", daysAgo: 4, outcome: "Connected", minutes: 6 }],
  },
  {
    name: "Gurpreet Singh", phone: "9811100003",
    clientType: "Homeowner", interestedIn: ["U-Shaped Kitchen", "Loft & Storage Unit"], createdDaysAgo: 78,
    projects: [{ type: "Modular Kitchen", material: "Stainless Steel 202", status: "Completed", amount: 368000, daysAgo: 70 }],
    serviceRequests: [{ type: "Hardware Replacement", status: "In Progress", daysAgo: 9, notes: "Soft-close hinge replacement, 4 units" }],
  },
  {
    name: "Aarti Deswal", phone: "9811100004", email: "aarti.deswal@example.com",
    clientType: "Homeowner", interestedIn: ["Walk-In Wardrobe", "Bathroom Vanity"], createdDaysAgo: 64,
    projects: [
      { type: "Wardrobe", material: "Stainless Steel 304", status: "Installation", amount: 295000, daysAgo: 58, notes: "Walk-in with island drawer" },
      { type: "Bathroom Vanity", material: "Galvanized Steel", status: "Installation", amount: 62000, daysAgo: 52 },
    ],
    notes: [{ text: "Asked for a quote on a matching TV unit next year.", type: "note", daysAgo: 20 }],
  },
  {
    name: "Vinod Kaushik & Sons", phone: "9811100005", email: "accounts@vkbuilders.example.com",
    clientType: "Builder / Developer", interestedIn: ["Straight-Line Kitchen", "Hinged Wardrobe"], createdDaysAgo: 150,
    projects: [
      { type: "Modular Kitchen", material: "Galvanized Steel", status: "Completed", amount: 1850000, daysAgo: 140, notes: "8 units, Kundli project" },
      { type: "Wardrobe", material: "Galvanized Steel", status: "Completed", amount: 720000, daysAgo: 132, notes: "8 units, 6ft hinged" },
    ],
    serviceRequests: [
      { type: "Installation", status: "Completed", daysAgo: 120, notes: "Phase 1 handover, 8 flats" },
      { type: "Warranty Claim", status: "Open", daysAgo: 6, notes: "Surface rust reported on one unit — inspect" },
    ],
    notes: [{ text: "Phase 2 (10 more flats) expected next quarter.", type: "email", daysAgo: 14 }],
  },
  {
    name: "Manisha Rana", phone: "9811100006", email: "manisha.rana@example.com",
    clientType: "Architect / Interior Designer", interestedIn: ["Modular Interiors", "Mirror & Finish Options"], createdDaysAgo: 88,
    projects: [{ type: "Full Home Interior", material: "Mixed / Hybrid", status: "Completed", amount: 1240000, daysAgo: 80, notes: "3BHK, specified for her client" }],
    notes: [{ text: "Repeat specifier — third project routed through her.", type: "note", daysAgo: 40 }],
  },
  {
    name: "Sonipat Steel Cafe", phone: "9811100007", email: "ops@steelcafe.example.com",
    clientType: "Commercial", interestedIn: ["Modular Interiors"], createdDaysAgo: 55,
    projects: [
      { type: "Full Home Interior", material: "Stainless Steel 304", status: "Installation", amount: 1580000, daysAgo: 48, notes: "Commercial kitchen + service counter" },
      { type: "Wardrobe", material: "Stainless Steel 202", status: "Design", amount: 134000, daysAgo: 2, notes: "Staff lockers, added this month" },
    ],
    serviceRequests: [{ type: "Repair / Maintenance", status: "Open", daysAgo: 2, notes: "Counter edge trim lifting" }],
  },
  {
    name: "Bhupender Sangwan", phone: "9811100008",
    clientType: "Homeowner", interestedIn: ["TV Unit"], createdDaysAgo: 41, unassigned: true,
    projects: [{ type: "TV Unit", material: "Stainless Steel 202", status: "Installation", amount: 78000, daysAgo: 36 }],
  },
];

async function main() {
  const { conn, mongoose, isProduction } = await connectAndAnnounce(
    CLEAN ? "remove demo data" : "seed demo leads and customers"
  );

  if (isProduction && !FORCE) {
    console.error(
      "\nRefusing to touch a database that doesn't look like development.\n" +
        "Demo records are very hard to tell from real ones once they are in.\n" +
        "Pass --force if this is genuinely what you want.\n"
    );
    await mongoose.disconnect();
    process.exit(1);
  }

  // ---------- clean ----------
  if (CLEAN) {
    if (!existsSync(LEDGER)) {
      console.log("No ledger at scripts/.demo-seed-ids.json — nothing recorded to remove.");
      await mongoose.disconnect();
      return;
    }
    const created = JSON.parse(readFileSync(LEDGER, "utf8")) as Record<string, string[]>;
    const total = Object.values(created).reduce((n, ids) => n + ids.length, 0);
    console.log(`Ledger holds ${total} ids across ${Object.keys(created).length} collections.`);

    if (DRY_RUN) {
      for (const [c, ids] of Object.entries(created)) console.log(`  would delete ${ids.length} from ${c}`);
      await mongoose.disconnect();
      return;
    }

    await deleteByIds(conn as never, created);
    unlinkSync(LEDGER);
    console.log("Ledger removed.");
    await mongoose.disconnect();
    return;
  }

  // ---------- create ----------
  const { User } = await import("@/models/User");
  const { Lead } = await import("@/models/Lead");
  const { Customer } = await import("@/models/Customer");
  const { Project } = await import("@/models/Project");
  const { ServiceRequest } = await import("@/models/ServiceRequest");

  if (existsSync(LEDGER)) {
    console.error(
      "\nscripts/.demo-seed-ids.json already exists — demo data appears to be seeded.\n" +
        "Run with --clean first, or delete the ledger if you know it is stale.\n"
    );
    await mongoose.disconnect();
    process.exit(1);
  }

  // Records need an owner and a creator. Rather than invent sign-in-capable
  // accounts with known passwords, everything hangs off the existing admin —
  // except the few marked `unassigned`, which deliberately have no owner so
  // the Unassigned filter and the dashboard's unassigned counts have
  // something real to show.
  const admin = await User.findOne({ role: "admin" }).sort({ createdAt: 1 });
  if (!admin) {
    console.error("\nNo admin user found. Run `npm run seed` first.\n");
    await mongoose.disconnect();
    process.exit(1);
  }
  const by = admin._id;
  console.log(`Owner for seeded records: ${admin.email}\n`);

  if (DRY_RUN) {
    console.log(`would create ${LEADS.length} leads`);
    for (const s of ["New", "Contacted", "Site Visit", "Measurement", "Quotation Sent", "Won", "Lost"]) {
      console.log(`  ${s.padEnd(16)} ${LEADS.filter((l) => l.stage === s).length}`);
    }
    console.log(`would create ${CUSTOMERS.length} customers`);
    console.log(`  ${CUSTOMERS.reduce((n, c) => n + c.projects.length, 0)} projects`);
    console.log(`  ${CUSTOMERS.reduce((n, c) => n + (c.serviceRequests?.length ?? 0), 0)} service requests`);
    await mongoose.disconnect();
    return;
  }

  const created: Record<string, string[]> = {
    leads: [], customers: [], projects: [], servicerequests: [],
  };

  const activity = (
    entries: NonNullable<LeadSeed["notes"]>
  ) =>
    entries.map((n) => ({
      type: n.type,
      text: n.text,
      date: daysOut(-n.daysAgo),
      by,
      outcome: n.outcome ?? null,
      durationMinutes: n.minutes ?? null,
    }));

  // `timestamps: false` on the write is what makes the backdated createdAt
  // below actually stick. Both schemas declare `timestamps: true`, which
  // otherwise stamps "now" over whatever is passed — and every record landing
  // on today's date would flatten the dashboard's this-month metrics and its
  // month-by-month chart into a single bar.
  const noStamp = { timestamps: false } as const;

  for (const seed of LEADS) {
    const createdAt = daysOut(-seed.createdDaysAgo);
    const doc = new Lead({
      name: seed.name,
      phone: seed.phone,
      email: seed.email,
      clientType: seed.clientType,
      interestedIn: seed.interestedIn,
      source: seed.source,
      stage: seed.stage,
      lostAt: seed.stage === "Lost" ? daysOut(-Math.max(1, seed.createdDaysAgo - 40)) : null,
      owner: seed.unassigned ? null : by,
      estimatedBudget: seed.estimatedBudget,
      isHot: seed.isHot ?? false,
      nextFollowUpDate: seed.followUpIn === undefined ? undefined : daysOut(seed.followUpIn),
      tags: seed.tags ?? [],
      activityLog: activity(seed.notes ?? []),
      createdBy: by,
      createdAt,
      updatedAt: createdAt,
    });
    await doc.save(noStamp);
    created.leads.push(String(doc._id));
  }
  console.log(`leads             ${created.leads.length}`);

  for (const seed of CUSTOMERS) {
    const createdAt = daysOut(-seed.createdDaysAgo);
    const customer = new Customer({
      name: seed.name,
      phone: seed.phone,
      email: seed.email,
      clientType: seed.clientType,
      interestedIn: seed.interestedIn,
      owner: seed.unassigned ? null : by,
      activityLog: activity(seed.notes ?? []),
      createdBy: by,
      createdAt,
      updatedAt: createdAt,
    });
    await customer.save(noStamp);
    created.customers.push(String(customer._id));

    for (const p of seed.projects) {
      // Backdated too, so "projects by month" on the dashboard has a spread
      // of months to chart rather than one spike on today.
      const proj = new Project({
        customer: customer._id,
        type: p.type,
        material: p.material ?? null,
        status: p.status ?? "Design",
        // Derived here the same way the PATCH route derives it, so seeded
        // rows are indistinguishable in shape from ones made through the UI.
        // Dated a few days after the order rather than today — a job finished
        // months ago did not finish this morning.
        completedDate: p.status === "Completed" ? daysOut(-Math.max(0, p.daysAgo - 21)) : null,
        amount: p.amount,
        projectDate: daysOut(-p.daysAgo),
        notes: p.notes,
        createdBy: by,
        createdAt: daysOut(-p.daysAgo),
        updatedAt: daysOut(-p.daysAgo),
      });
      await proj.save(noStamp);
      created.projects.push(String(proj._id));
    }

    for (const s of seed.serviceRequests ?? []) {
      const sr = new ServiceRequest({
        customer: customer._id,
        type: s.type,
        status: s.status,
        requestDate: daysOut(-s.daysAgo),
        completedDate: s.status === "Completed" ? daysOut(-Math.max(0, s.daysAgo - 5)) : null,
        notes: s.notes,
        assignedTo: seed.unassigned ? undefined : by,
        createdBy: by,
        createdAt: daysOut(-s.daysAgo),
        updatedAt: daysOut(-s.daysAgo),
      });
      await sr.save(noStamp);
      created.servicerequests.push(String(sr._id));
    }
  }
  console.log(`customers         ${created.customers.length}`);
  console.log(`projects          ${created.projects.length}`);
  console.log(`service requests  ${created.servicerequests.length}`);

  writeFileSync(LEDGER, JSON.stringify(created, null, 2));
  console.log(
    `\nWrote scripts/.demo-seed-ids.json — run \`npm run seed:demo -- --clean\` to remove exactly these records.`
  );

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
