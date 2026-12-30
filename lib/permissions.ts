import type { Role } from "@/lib/constants";

/**
 * Permission keys.
 *
 * Every key here maps to at least one real check in an API route — none are
 * speculative. The list was derived by auditing what each route currently
 * gates on (`role === "admin"`, or an ownership scope filter) rather than by
 * imagining a permission model and retrofitting routes to it.
 *
 * This module is deliberately free of `server-only` and of any database
 * import: the admin permission matrix is a client component and needs the
 * keys, labels, and defaults.
 */
export const PERMISSION_KEYS = [
  "leads.view_all",
  "leads.create",
  "leads.edit_any",
  "leads.delete",
  "customers.view_all",
  "customers.create",
  "customers.edit_any",
  "customers.delete",
  "projects.manage",
  "payments.view",
  "payments.manage",
  "service_requests.manage",
  "reports.view",
  "team.invite",
  "team.edit_role",
  "team.remove",
  "team.reassign",
  "team.reset_password",
  "permissions.manage",
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  "leads.view_all": "View all leads",
  "leads.create": "Create leads",
  "leads.edit_any": "Edit any lead",
  "leads.delete": "Delete leads",
  "customers.view_all": "View all customers",
  "customers.create": "Create customers",
  "customers.edit_any": "Edit any customer",
  "customers.delete": "Delete customers",
  "projects.manage": "Manage projects",
  "payments.view": "View payments",
  "payments.manage": "Record payments",
  "service_requests.manage": "Manage service requests",
  "reports.view": "View reports",
  "team.invite": "Invite team members",
  "team.edit_role": "Change member roles",
  "team.remove": "Remove team members",
  "team.reassign": "Reassign leads and customers",
  "team.reset_password": "Reset member passwords",
  "permissions.manage": "Manage permissions",
};

/** Short "what does this actually allow" text for the matrix UI. */
export const PERMISSION_DESCRIPTIONS: Record<PermissionKey, string> = {
  "leads.view_all": "See leads owned by anyone. Without it, only own leads.",
  "leads.create": "Add new leads.",
  "leads.edit_any": "Edit leads owned by someone else.",
  "leads.delete": "Permanently delete leads.",
  "customers.view_all": "See customers owned by anyone. Without it, only own customers.",
  "customers.create": "Add customers directly, and convert leads into customers.",
  "customers.edit_any": "Edit customers owned by someone else.",
  "customers.delete": "Permanently delete customers.",
  "projects.manage": "Add, edit, and delete project records.",
  "payments.view":
    "See payments, balances and statements. Without customers.view_all, only for own customers.",
  "payments.manage":
    "Record, edit and cancel payments, and change a contract value after a payment. Needs View payments too.",
  "service_requests.manage": "Create, update, and delete service requests.",
  "reports.view":
    "Open Reports. Without leads.view_all, the reports cover only the member's own leads.",
  "team.invite": "Invite new members and view the member list.",
  "team.edit_role": "Change which role a member has.",
  "team.remove": "Remove members from the team.",
  "team.reassign": "Change who owns a lead or customer.",
  "team.reset_password":
    "Set another member's password. The holder can sign in as that member, so every use is written to the audit log.",
  "permissions.manage":
    "The Admin permission. Edit role templates and any member's permissions, the lists and business settings, members' sign-in emails, and anyone's notes and calls.",
};

/** Row grouping for the matrix, in display order. */
export const PERMISSION_GROUPS: { label: string; keys: PermissionKey[] }[] = [
  {
    label: "Leads",
    keys: ["leads.view_all", "leads.create", "leads.edit_any", "leads.delete"],
  },
  {
    label: "Customers",
    keys: [
      "customers.view_all",
      "customers.create",
      "customers.edit_any",
      "customers.delete",
    ],
  },
  {
    label: "Records",
    keys: ["projects.manage", "service_requests.manage"],
  },
  {
    label: "Payments",
    keys: ["payments.view", "payments.manage"],
  },
  {
    label: "Reports",
    keys: ["reports.view"],
  },
  {
    label: "Team",
    keys: [
      "team.invite",
      "team.edit_role",
      "team.remove",
      "team.reassign",
      "team.reset_password",
    ],
  },
  {
    label: "Administration",
    keys: ["permissions.manage"],
  },
];

/**
 * Permissions an Admin can never give up.
 *
 * Only the ones whose loss would be unrecoverable are locked. Dropping
 * permissions.manage would remove the only way to edit the matrix, and
 * dropping team.remove would leave nobody able to remove a member — neither
 * could be undone from inside the app.
 *
 * team.edit_role is deliberately NOT locked: an Admin who unchecks it still
 * holds permissions.manage and can switch it back on.
 */
export const ADMIN_LOCKED_PERMISSIONS: PermissionKey[] = [
  "permissions.manage",
  "team.remove",
];

/**
 * Manager gets everything except removing members, editing this matrix, and
 * payments, which only an Admin holds until the owner says otherwise.
 */
const MANAGER_EXCLUDED: PermissionKey[] = [
  "team.remove",
  "team.edit_role",
  "team.reset_password",
  "permissions.manage",
  "payments.view",
  "payments.manage",
];

/**
 * Sales Executive holds only own-record permissions: they can create and work
 * their own records, but get no view_all (ownership scoping confines them),
 * no edit_any, and no record deletion.
 */
const SALES_EXECUTIVE_PERMISSIONS: PermissionKey[] = [
  "leads.create",
  "customers.create",
  "projects.manage",
  "service_requests.manage",
];

export const DEFAULT_ROLE_PERMISSIONS: Record<Role, PermissionKey[]> = {
  admin: [...PERMISSION_KEYS],
  manager: PERMISSION_KEYS.filter((k) => !MANAGER_EXCLUDED.includes(k)),
  sales_executive: SALES_EXECUTIVE_PERMISSIONS,
};

/**
 * Drops unknown keys and, for admin, forces the locked ones back on.
 *
 * Applied on every read and every write, so a hand-edited database row or a
 * crafted PUT body can't strip an Admin's escape hatch.
 */
export function normalizePermissions(role: Role, keys: unknown): PermissionKey[] {
  const incoming = Array.isArray(keys) ? keys : [];
  const valid = PERMISSION_KEYS.filter((k) => incoming.includes(k));
  if (role !== "admin") return valid;
  return [...new Set([...valid, ...ADMIN_LOCKED_PERMISSIONS])];
}

/**
 * Sanitiser for a USER's own permission array.
 *
 * Unlike normalizePermissions() above, this forces nothing on: with
 * permissions attached to people rather than roles, "the admin role always
 * holds permissions.manage" is no longer true and can't be relied on. The
 * escape hatch is now enforced as an invariant across the whole user
 * collection instead — see assertPermissionsManageSurvives() in
 * lib/teamGuards.ts — because the thing that must never happen is the LAST
 * holder losing it, not any individual losing it.
 */
export function sanitizePermissionKeys(keys: unknown): PermissionKey[] {
  const incoming = Array.isArray(keys) ? keys : [];
  return PERMISSION_KEYS.filter((k) => incoming.includes(k));
}
