import type { PermissionKey } from "@/lib/permissions";
import type {
  City,
  ClientType,
  InterestedIn,
  LostReason,
  PaymentMode,
  PaymentStage,
  Sector,
  Source,
  Stage,
  ActivityType,
  CallOutcome,
  ProjectType,
  ProjectMaterial,
  ProjectStatus,
  ServiceRequestType,
  ServiceRequestStatus,
  Role,
  SpamReason,
} from "@/lib/constants";
import type { DuplicateMatch } from "@/lib/duplicates";
import type { MessageSentMark } from "@/lib/messageSent";
import type { SpecRow } from "@/lib/projectFields";
import type { OverallStatus, PaymentSummary, StagePlanRow } from "@/lib/payments";

export type OwnerRef = {
  _id: string;
  name: string;
  email: string;
};

export type ActivityEntry = {
  _id: string;
  type: ActivityType;
  text: string;
  date: string;
  by: string;
  /** Present only on call entries. */
  outcome?: CallOutcome | null;
  durationMinutes?: number | null;
  /** Typed by a person. Missing on entries older than the field. */
  manual?: boolean;
  editedAt?: string;
  editedByName?: string;
};

/** Site, referral and value fields a lead and a customer share. */
export type SiteFields = {
  address?: string;
  sector?: Sector;
  sectorOther?: string;
  city?: City;
  cityOther?: string;
  architect?: string;
  referredBy?: string;
  quotationValue?: number | null;
  finalDealValue?: number | null;
};

export type LeadClient = SiteFields & MessageSentMark & {
  _id: string;
  name: string;
  /** Missing only on leads from the old tracking sheet that never had one. */
  phone?: string;
  email?: string;
  clientType?: ClientType;
  interestedIn: InterestedIn[];
  /** Missing only on leads from the old tracking sheet that never had one. */
  source?: Source;
  /** Only on leads from the old tracking sheet: the name it had there. */
  sheetSalesperson?: string;
  stage: Stage;
  owner: OwnerRef | string;
  estimatedBudget?: number;
  isHot?: boolean;
  nextFollowUpDate?: string;
  tags: string[];
  activityLog: ActivityEntry[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  // Set server-side on list responses: the Customer this lead was converted
  // into, or null. Used to guard against double-conversion in the UI.
  convertedCustomerId?: string | null;
  /** On the board: this lead became a customer, whether or not the viewer may open them. */
  isCustomer?: boolean;
  /** In the Spam view — see lib/spamFilter. */
  isSpam?: boolean;
  spamReasons?: SpamReason[];
  /** Set by the website intake when the number was already known. */
  duplicateOf?: { kind: "lead" | "customer"; id: string } | null;
  /** duplicateOf resolved for the viewer — only on the single-lead GET. */
  duplicate?: DuplicateMatch | null;
  lostReason?: LostReason;
  lostNote?: string;
  /** null on older leads — show createdAt instead. */
  enquiryDate?: string | null;
  lastContactedAt?: string | null;
  lostAt?: string | null;
  wonAt?: string | null;
};

export type TeamMember = {
  _id: string;
  name: string;
  email: string;
  role: Role;
  status: "active" | "pending" | "deactivated";
  /** This member's own permission keys — the role is only a template. */
  permissions?: PermissionKey[];
  createdAt: string;
  /**
   * How many records this member owns, for the removal warning. Only sent to
   * callers holding team.remove, so absent on the ?assignable=1 fetch the
   * reassign dropdowns use.
   */
  ownedLeads?: number;
  ownedCustomers?: number;
};

export type CustomerClient = SiteFields & MessageSentMark & {
  _id: string;
  name: string;
  phone: string;
  email?: string;
  clientType?: ClientType;
  /** Carried over from the lead on conversion; informational only. */
  interestedIn: InterestedIn[];
  convertedFromLead?: string | null;
  owner: OwnerRef | string;
  activityLog: ActivityEntry[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  // Computed server-side by summing the customer's projects.
  totalProjectValue?: number;
};

export type CustomerRef = {
  _id: string;
  name: string;
  phone?: string;
  owner?: OwnerRef | string;
};

export type ProjectClient = {
  _id: string;
  customer: CustomerRef | string;
  type: ProjectType;
  material?: ProjectMaterial | null;
  amount: number;
  status: ProjectStatus;
  scope?: string;
  specs?: SpecRow[];
  stagePlan?: StagePlanRow[];
  /** The handover date. Set only while status is "Completed". */
  completedDate?: string | null;
  projectDate: string;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type PaymentClient = {
  _id: string;
  project: string;
  stage: PaymentStage;
  amount: number;
  receivedOn: string;
  mode: PaymentMode;
  reference?: string;
  note?: string;
  enteredByName: string;
  cancelledAt?: string | null;
  cancelledByName?: string;
  cancelReason?: string;
  /** Missing on a payment never edited, which counts as 0. */
  revision?: number;
  editedAt?: string;
  editedByName?: string;
  createdAt: string;
};

/** One project on the Payments page. */
export type PaymentRow = {
  _id: string;
  type: ProjectType;
  status: ProjectStatus;
  projectDate: string;
  customer: CustomerRef | null;
  contractValue: number;
  received: number;
  balance: number;
  paymentStatus: OverallStatus;
  overdueAmount: number;
  hasOverdue: boolean;
  nextDue: PaymentSummary["nextDue"];
};

export type ServiceRequestClient = {
  _id: string;
  customer: CustomerRef | string;
  type: ServiceRequestType;
  status: ServiceRequestStatus;
  requestDate: string;
  completedDate?: string | null;
  notes?: string;
  assignedTo?: OwnerRef | string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};
