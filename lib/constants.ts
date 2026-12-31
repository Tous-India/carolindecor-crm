/**
 * Who the client is.
 *
 * A modular kitchen sale runs very differently depending on which of these
 * you are talking to: a homeowner decides on the spot and pays in two
 * instalments, a builder orders twenty units against a purchase order, and an
 * architect specifies on someone else's behalf and never signs the cheque.
 */
export const CLIENT_TYPES = [
  "Homeowner",
  "Builder / Developer",
  "Architect / Interior Designer",
  "Commercial",
] as const;
export type ClientType = (typeof CLIENT_TYPES)[number];

/**
 * What a lead has expressed interest in.
 *
 * Split into three groups because the Add/Edit Lead form renders them under
 * separate headings rather than as one wall of fourteen tags — and because
 * "which kitchen layout" and "which wardrobe type" are answered at different
 * points in the conversation.
 *
 * These are the layouts and units actually offered on carolindecor.com. The
 * eight service types further down are a different kind of thing entirely —
 * see the note on SERVICE_REQUEST_TYPES.
 */
export const INTERESTED_IN_KITCHENS = [
  "L-Shaped Kitchen",
  "Island Kitchen",
  "Parallel Kitchen",
  "U-Shaped Kitchen",
  "Straight-Line Kitchen",
  "Custom / G-Shape Kitchen",
  "Kitchen (layout not decided)",
] as const;

export const INTERESTED_IN_WARDROBES = [
  "Sliding Door Wardrobe",
  "Hinged Wardrobe",
  "Walk-In Wardrobe",
  "Loft & Storage Unit",
] as const;

export const INTERESTED_IN_INTERIORS = [
  "TV Unit",
  "Bathroom Vanity",
  "Modular Interiors",
  "Mirror & Finish Options",
] as const;

/**
 * The flat list — the Lead model's enum, the filter, the importer's
 * validation and the export all read this, so adding to any group above
 * reaches every one of them without further edits.
 */
export const INTERESTED_IN_OPTIONS = [
  ...INTERESTED_IN_KITCHENS,
  ...INTERESTED_IN_WARDROBES,
  ...INTERESTED_IN_INTERIORS,
] as const;
/** Any text: Admin can change this list. See lib/lists. */
export type InterestedIn = string;

/**
 * After-sales work raised against a Customer who already has an installed
 * project.
 *
 * Deliberately NOT the same list as INTERESTED_IN_* above, and nothing
 * derives one from the other: what a lead says they want during the sales
 * conversation and what an existing customer needs done to a fitted kitchen
 * are different objects with different lifecycles.
 */
export const SERVICE_REQUEST_TYPES = [
  "Site Measurement",
  "Installation",
  "Repair / Maintenance",
  "Warranty Claim",
  "Hardware Replacement",
  "Shutter Alignment",
  "Finish Touch-Up",
  "Annual Service",
] as const;
export type ServiceRequestType = (typeof SERVICE_REQUEST_TYPES)[number];

export const SERVICE_REQUEST_STATUSES = ["Open", "In Progress", "Completed", "Cancelled"] as const;
export type ServiceRequestStatus = (typeof SERVICE_REQUEST_STATUSES)[number];

/** The unit of work sold and delivered. One customer can have several. */
export const PROJECT_TYPES = [
  "Modular Kitchen",
  "Wardrobe",
  "TV Unit",
  "Bathroom Vanity",
  "Full Home Interior",
] as const;
/** Any text: Admin can change this list. See lib/lists. */
export type ProjectType = string;

/**
 * What it is built from — the whole basis of the business's pitch, so it is
 * recorded per project rather than assumed. Nullable on the Project model:
 * the material is often not settled until the quotation stage.
 */
export const PROJECT_MATERIALS = [
  "Stainless Steel 304",
  "Stainless Steel 202",
  "Galvanized Steel",
  "Mixed / Hybrid",
] as const;
/** Any text: Admin can change this list. See lib/lists. */
export type ProjectMaterial = string;

/**
 * Where a sold project has got to on the floor.
 *
 * Ordered as the work actually runs — design signed off, cut and fabricated,
 * fitted on site, done — with "On Hold" last because it is not a step but a
 * pause that can happen at any of them.
 *
 * Distinct from the lead pipeline (STAGES), which ends at Won: that tracks
 * whether the sale happens, this tracks whether the kitchen gets built.
 */
export const PROJECT_STATUSES = [
  "Design",
  "In Production",
  "Installation",
  "Completed",
  "On Hold",
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/**
 * The parts of a kitchen whose board is chosen separately, and what each can
 * be. Kept apart from PROJECT_MATERIALS, which is the steel grade. There is
 * no default anywhere: the old sheet showed the same specification for every
 * client, and a guessed one ends up on a client's statement.
 */
export const SPEC_PARTS = [
  "Base Box",
  "Wall Box",
  "Tall Box",
  "Sink Box",
  "Drawers Back & Bottom",
  "Shelf",
  "Loft",
] as const;
export type SpecPart = (typeof SPEC_PARTS)[number];

export const SPEC_OPTIONS = ["Boilo", "HDHMR", "Only Shutter On Frame", "Other"] as const;
/** Any text: Admin can change this list. See lib/lists. */
export type SpecOption = string;
export const SPEC_OTHER: SpecOption = "Other";

/** When a client pays, in order. The last stage absorbs any rounding (lib/payments). */
export const PAYMENT_STAGES = ["Booking", "Production", "Before Installation", "Handover"] as const;
export type PaymentStage = (typeof PAYMENT_STAGES)[number];

/** The standard split. A project can carry its own; it must total 100. */
export const DEFAULT_STAGE_PERCENTS: Record<PaymentStage, number> = {
  Booking: 30,
  Production: 40,
  "Before Installation": 25,
  Handover: 5,
};

export const PAYMENT_MODES = ["Cash", "Account Transfer", "UPI", "Cheque", "Other"] as const;
/** Any text: Admin can change this list. See lib/lists. */
export type PaymentMode = string;

/** Pill colours, matching the stage badges' treatment. */
export const PROJECT_STATUS_COLORS: Record<ProjectStatus, string> = {
  Design: "bg-sky text-ink ring-ink/10",
  "In Production": "bg-butter text-ink ring-ink/10",
  Installation: "bg-peach text-ink ring-ink/10",
  Completed: "bg-success/20 text-success ring-success/20",
  "On Hold": "bg-neutral-pastel text-ink-secondary ring-ink/10",
};

// Recharts and the option dots can't resolve a CSS variable, so these mirror
// the pastel tokens as literals — same reason as STAGE_HEX.
export const PROJECT_STATUS_HEX: Record<ProjectStatus, string> = {
  Design: "#DCEEFF",
  "In Production": "#FFF3D6",
  Installation: "#FFE3D1",
  Completed: "#2F6B4F",
  "On Hold": "#E6E5F0",
};

/**
 * Where an enquiry came from.
 *
 * The client's sheet says "Reference", "Architect" and "Repeat". Those are
 * "Referral", "Architect / Designer" and "Existing Client" here, not extra
 * entries: two names for one source would split every report in half.
 * SOURCE_ALIASES is what lets an import read the sheet's words.
 */
export const SOURCES = [
  "Referral",
  "Website",
  "Walk-in",
  "Call",
  "Social Media",
  "Architect / Designer",
  "Builder",
  "Exhibition",
  "Existing Client",
  "Site Scanning Team",
  "Digital",
  "BNI",
  "Other",
] as const;
/** Any text: Admin can change this list. See lib/lists. */
export type Source = string;

/** The sheet's names for sources that already exist here, in lower case. */
export const SOURCE_ALIASES: Record<string, Source> = {
  reference: "Referral",
  architect: "Architect / Designer",
  repeat: "Existing Client",
};

/** Stands in for a client's name the old tracking sheet didn't have. */
export const NAME_NOT_RECORDED = "Name not recorded";

/** The localities the team works in. "Others" comes with a free-text name. */
export const SECTORS = [
  "Sector 7",
  "Sector 8",
  "Sector 12",
  "Sector 13",
  "Sector 14",
  "Sector 15",
  "Sector 23",
  "Village",
  "Rangoli Greens",
  "Ansal City",
  "Omaxe City",
  "Mapsko City",
  "Tulip White Lily Sec 7",
  "White Lily Sec 27",
  "Colony",
  "Shri Ram Society",
  "Parsavnath",
  "Model Town",
  "TDI City",
  "Others",
] as const;
/** Any text: Admin can change this list. See lib/lists. */
export type Sector = string;
export const SECTOR_OTHER: Sector = "Others";

/** "Other" comes with a free-text name. */
export const CITIES = [
  "Sonipat",
  "Panipat",
  "Gohana",
  "Kundli",
  "Delhi",
  "Gurugram",
  "Noida",
  "Rohtak",
  "Karnal",
  "UP",
  "Other",
] as const;
/** Any text: Admin can change this list. See lib/lists. */
export type City = string;
export const CITY_OTHER: City = "Other";

/** Why a lead was lost. Required on entering Lost; "Other" needs a note. */
export const LOST_REASONS = [
  "Out of Budget",
  "Delay in Approach",
  "Fake Lead",
  "Low Budget",
  "Location Not in Reach",
  "No Requirement",
  "Competitor",
  "No Response",
  "Carpenter",
  "Other",
] as const;
/** Any text: Admin can change this list. See lib/lists. */
export type LostReason = string;
export const LOST_REASON_OTHER: LostReason = "Other";
/** What the reports count as a fake lead. Admin may rename it: see fakeLeadOption in lib/lists. */
export const LOST_REASON_FAKE: LostReason = "Fake Lead";

/**
 * Why a lead sits in the Spam view.
 *
 * The first three are set automatically by the website intake; "manual" is a
 * person pressing "Mark as spam". Spam is never deleted or dropped — it is
 * kept out of the working lists, the counts and the notifications, and a
 * single "Not spam" puts it back.
 *
 * "honeypot" is deliberately kept rather than discarded: browser autofill can
 * fill a hidden field, so a real person can trip it.
 */
export const SPAM_REASONS = ["honeypot", "link_in_message", "invalid_mobile", "manual"] as const;
export type SpamReason = (typeof SPAM_REASONS)[number];

export const SPAM_REASON_LABELS: Record<SpamReason, string> = {
  honeypot: "Hidden form field filled",
  link_in_message: "Link in the enquiry",
  invalid_mobile: "Not a valid Indian mobile",
  manual: "Marked by a team member",
};

/**
 * The sales pipeline, in order.
 *
 * Each step is a real milestone in a modular kitchen sale rather than a
 * generic CRM stage: nothing can be quoted before the site is measured, and
 * the measurement only happens after someone has been out to look at it.
 *
 * "On Hold" is a pause, not an ending: a lead on hold still counts as open.
 *
 * Entering Won needs a final deal value and entering Lost needs a reason —
 * see checkStageChange in lib/leadStage, which every path goes through.
 */
export const STAGES = [
  "New",
  "Contacted",
  "Site Visit",
  "Measurement",
  "In Designing",
  "Quotation Sent",
  "Negotiation",
  "On Hold",
  "Won",
  "Lost",
] as const;
export type Stage = (typeof STAGES)[number];

/**
 * Every stage, in pipeline order — used where a stage is SET or CHARTED
 * rather than filtered by: the bulk bar's stage picker and the dashboard's
 * stage bars. Both need the full list, Won included.
 *
 * Not the tab row — see STAGE_TABS.
 */
export const FILTERABLE_STAGES = STAGES;

/**
 * Stages that get a tab on All Leads.
 *
 * "Won" is deliberately absent. It stays a perfectly valid stage — settable
 * from the inline dropdown, the Edit modal and the bulk bar — it just isn't
 * something to filter the working list by.
 *
 * Derived by exclusion rather than retyped, so a stage added to STAGES later
 * gets a tab automatically instead of silently going missing.
 *
 * There is nothing for the tab to show in any case: All Leads hides Won
 * outright. Converted leads were always hidden by their Customer link (see
 * lib/convertedLeads), and the leads route now also drops stage "Won", which
 * covers the ones marked Won that nobody converted. Neither appears in the
 * list or in the "All" count; both are still in the export.
 */
export const STAGE_TABS = STAGES.filter((s) => s !== "Won");

/**
 * Sentinel for the Owner filter meaning "no owner at all".
 *
 * A record lands here when the member who owned it is removed from the team —
 * removal unassigns rather than being blocked. It cannot collide with a real
 * value because every real owner value is a 24-character hex ObjectId.
 *
 * Shared by the filter UI and both list APIs so the wire value is written
 * once; the APIs translate it to a null match.
 */
export const UNASSIGNED_OWNER = "unassigned";

/** What an empty owner reads as in tables and filters. */
export const UNASSIGNED_LABEL = "Unassigned";

// One pastel per stage, reused everywhere a stage appears (badges, table, Kanban, reports).
export const STAGE_COLORS: Record<Stage, string> = {
  New: "bg-sky text-ink ring-ink/10",
  Contacted: "bg-butter text-ink ring-ink/10",
  "Site Visit": "bg-peach text-ink ring-ink/10",
  Measurement: "bg-blush text-ink ring-ink/10",
  "In Designing": "bg-[#E4DDFB] text-ink ring-ink/10",
  "Quotation Sent": "bg-mint text-ink ring-ink/10",
  Negotiation: "bg-[#CFEDF2] text-ink ring-ink/10",
  "On Hold": "bg-[#EFE8DC] text-ink ring-ink/10",
  Won: "bg-success/20 text-success ring-success/20",
  Lost: "bg-neutral-pastel text-ink-secondary ring-ink/10",
};

// Same pastel as STAGE_COLORS, background-only (for the stage tab fills).
export const STAGE_BG: Record<Stage, string> = {
  New: "bg-sky",
  Contacted: "bg-butter",
  "Site Visit": "bg-peach",
  Measurement: "bg-blush",
  "In Designing": "bg-[#E4DDFB]",
  "Quotation Sent": "bg-mint",
  Negotiation: "bg-[#CFEDF2]",
  "On Hold": "bg-[#EFE8DC]",
  Won: "bg-success/20",
  Lost: "bg-neutral-pastel",
};

// Charts read these directly. Recharts can't resolve a CSS variable, so
// these mirror the pastel tokens as literals.
export const STAGE_HEX: Record<Stage, string> = {
  New: "#DCEEFF",
  Contacted: "#FFF3D6",
  "Site Visit": "#FFE3D1",
  Measurement: "#FCE1EC",
  "In Designing": "#E4DDFB",
  "Quotation Sent": "#D7F5E9",
  Negotiation: "#CFEDF2",
  "On Hold": "#EFE8DC",
  Won: "#2F6B4F",
  Lost: "#E6E5F0",
};

/**
 * The chance of winning an open lead at each stage, for the weighted
 * forecast. This is the only place these are set: change a number here and
 * the Reports page, its total and its Excel export all follow.
 */
export const STAGE_FORECAST_PERCENT: Record<Exclude<Stage, "Won" | "Lost">, number> = {
  New: 5,
  Contacted: 10,
  "Site Visit": 30,
  Measurement: 30,
  "In Designing": 20,
  "Quotation Sent": 50,
  Negotiation: 70,
  "On Hold": 10,
};

export const ACTIVITY_TYPES = ["call", "email", "note", "stage_change"] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

/** How a logged call ended. Stored on the activity entry, not a separate model. */
export const CALL_OUTCOMES = [
  "Connected",
  "No answer",
  "Busy",
  "Wrong number",
  "Callback requested",
] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export const CALL_OUTCOME_COLORS: Record<CallOutcome, string> = {
  Connected: "bg-success/15 text-success",
  "No answer": "bg-butter text-ink",
  Busy: "bg-peach text-ink",
  "Wrong number": "bg-neutral-pastel text-ink-secondary",
  "Callback requested": "bg-sky text-ink",
};

export const ROLES = ["admin", "manager", "sales_executive"] as const;
export type Role = (typeof ROLES)[number];

// Roles are stored snake_cased; these are the display strings. Deriving them
// with replace("_", " ") would give "Sales executive", so they're explicit.
export const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  manager: "Manager",
  sales_executive: "Sales Executive",
};
