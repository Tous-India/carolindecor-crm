import {
  CITIES,
  CITY_OTHER,
  INTERESTED_IN_INTERIORS,
  INTERESTED_IN_KITCHENS,
  INTERESTED_IN_WARDROBES,
  LOST_REASONS,
  LOST_REASON_FAKE,
  LOST_REASON_OTHER,
  PAYMENT_MODES,
  PROJECT_MATERIALS,
  PROJECT_TYPES,
  SECTORS,
  SECTOR_OTHER,
  SOURCES,
  SPEC_OPTIONS,
  SPEC_OTHER,
} from "@/lib/constants";

/**
 * The lists Admin edits under Settings → Lists.
 *
 * lib/constants.ts holds what each list starts as. A saved list replaces its
 * own starting values and no others, so a database with nothing saved, or one
 * that can't be read, gives exactly the starting lists.
 *
 * Records store the option's text, not its id, so exports, filters and
 * reports need no lookup. A rename therefore rewrites the records too (see
 * lib/lists.server).
 *
 * Plain code with no database access: the forms, the routes and the tests all
 * use it.
 */
export const LIST_KEYS = [
  "sector",
  "city",
  "source",
  "lostReason",
  "interestedIn",
  "projectType",
  "kitchenMaterial",
  "steelGrade",
  "paymentMode",
] as const;
export type ListKey = (typeof LIST_KEYS)[number];

export const LIST_LABELS: Record<ListKey, string> = {
  sector: "Sector / society",
  city: "City",
  source: "Source",
  lostReason: "Lost reason",
  interestedIn: "Interested in",
  projectType: "Project type",
  kitchenMaterial: "Kitchen material",
  steelGrade: "Steel grade",
  paymentMode: "Payment mode",
};

/** The headings the "Interested in" tags sit under. */
export const INTEREST_GROUPS = ["Kitchens", "Wardrobes", "Interiors"] as const;

export type ListOption = {
  /** Never changes, so a rename or a move always means the same option. */
  id: string;
  value: string;
  /** Not offered for new choices. Records that have it keep it. */
  hidden?: boolean;
  /** Only on "Interested in". */
  group?: string;
  /** What it used to be called: a form opened before a rename still sends it. */
  former?: string[];
};
export type Lists = Record<ListKey, ListOption[]>;

const start = (values: readonly string[], group?: string): ListOption[] =>
  values.map((value) => ({ id: value, value, ...(group ? { group } : {}) }));

export const DEFAULT_LISTS: Lists = {
  sector: start(SECTORS),
  city: start(CITIES),
  source: start(SOURCES),
  lostReason: start(LOST_REASONS),
  interestedIn: [
    ...start(INTERESTED_IN_KITCHENS, "Kitchens"),
    ...start(INTERESTED_IN_WARDROBES, "Wardrobes"),
    ...start(INTERESTED_IN_INTERIORS, "Interiors"),
  ],
  projectType: start(PROJECT_TYPES),
  kitchenMaterial: start(SPEC_OPTIONS),
  steelGrade: start(PROJECT_MATERIALS),
  paymentMode: start(PAYMENT_MODES),
};

/**
 * Values the code itself looks for. They can be moved, but not renamed,
 * hidden or deleted.
 *
 *  - Website: the enquiry form saves it, and "Not spam" notifies on it.
 *  - Referral, Architect / Designer, Existing Client: what an import turns
 *    the old sheet's "Reference", "Architect" and "Repeat" into.
 *  - Other / Others: opens the box to type a name or a note.
 *  - TV Unit, Bathroom Vanity: what the website's "TV Unit / Vanity" means.
 *  - Kitchen (layout not decided): what the old sheet's "Kitchen" means.
 */
export const PROTECTED_VALUES: Record<ListKey, readonly string[]> = {
  sector: [SECTOR_OTHER],
  city: [CITY_OTHER],
  source: ["Website", "Referral", "Architect / Designer", "Existing Client", "Other"],
  lostReason: [LOST_REASON_OTHER],
  interestedIn: ["TV Unit", "Bathroom Vanity", "Kitchen (layout not decided)"],
  projectType: [],
  kitchenMaterial: [SPEC_OTHER],
  steelGrade: [],
  paymentMode: ["Other"],
};
export const isProtected = (key: ListKey, value: string) => PROTECTED_VALUES[key].includes(value);

/**
 * The lost reason the reports count as "fake". Found by its id, which a
 * rename never changes, so Admin may rename, move or hide it. It can't be
 * deleted. The text is only looked at for a list where that option had been
 * deleted and added again.
 */
export const fakeLeadOption = (options: readonly ListOption[]): ListOption | undefined =>
  options.find((o) => o.id === LOST_REASON_FAKE) ?? options.find((o) => o.value === LOST_REASON_FAKE);

/** Whether the reports depend on this option, so it can't be deleted. */
export const isCounted = (key: ListKey, options: readonly ListOption[], id: string) =>
  key === "lostReason" && fakeLeadOption(options)?.id === id;

/** Names the reports give to "no value" and to money with no lead behind it. */
const RESERVED = ["not recorded", "added as customer", "unassigned"];
const MAX_LENGTH = 60;
const MAX_OPTIONS = 300;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * A saved list as the app may use it, or null when it can't be trusted.
 * A protected value that went missing is put back.
 */
export function readSavedList(key: ListKey, raw: unknown): ListOption[] | null {
  if (!Array.isArray(raw)) return null;
  const out: ListOption[] = [];
  for (const row of raw as Partial<ListOption>[]) {
    if (!row || typeof row.id !== "string" || typeof row.value !== "string" || !row.value.trim()) return null;
    if (out.some((o) => o.id === row.id || o.value === row.value)) return null;
    out.push({
      id: row.id,
      value: row.value,
      ...(row.hidden && !isProtected(key, row.value) ? { hidden: true } : {}),
      ...(key === "interestedIn"
        ? { group: INTEREST_GROUPS.find((g) => g === row.group) ?? "Interiors" }
        : {}),
      ...(Array.isArray(row.former) && row.former.length ? { former: row.former.map(String) } : {}),
    });
  }
  if (!out.length) return null;
  for (const value of PROTECTED_VALUES[key]) {
    if (!out.some((o) => o.value === value)) out.push(DEFAULT_LISTS[key].find((o) => o.value === value)!);
  }
  if (key === "lostReason" && !fakeLeadOption(out)) out.push(fakeLeadOption(DEFAULT_LISTS.lostReason)!);
  return out;
}

/** Every list as saved in the `settings` collection; today's list for any not saved or not readable. */
export function readSavedLists(rows: readonly { key: string; value?: unknown }[]): Lists {
  const lists = { ...DEFAULT_LISTS };
  for (const key of LIST_KEYS) {
    const row = rows.find((r) => r.key === `list:${key}`);
    const list = row && readSavedList(key, row.value);
    if (list) lists[key] = list;
    else if (row) console.error(`[settings] the saved ${key} list can't be read; using the starting list`);
  }
  return lists;
}

export const visibleValues = (lists: Lists, key: ListKey) =>
  lists[key].filter((o) => !o.hidden).map((o) => o.value);

/** The option a text means today: itself, or the option that used to be called that. */
export const findOption = (lists: Lists, key: ListKey, text: string): ListOption | undefined =>
  lists[key].find((o) => o.value === text) ?? lists[key].find((o) => o.former?.includes(text));

/** What a picker offers: the visible options, plus the record's own value if that is hidden. */
export function formValues(lists: Lists, key: ListKey, current?: string | readonly string[] | null): string[] {
  const values = visibleValues(lists, key);
  const own = (typeof current === "string" ? [current] : (current ?? [])).filter(Boolean);
  return [...values, ...own.filter((v) => !values.includes(v))];
}

/** What a filter offers: everything, because old records still carry the hidden ones. */
export function filterOptions(lists: Lists, key: ListKey, allLabel: string) {
  return [
    { value: "", label: allLabel },
    ...lists[key].filter((o) => !o.hidden).map((o) => ({ value: o.value, label: o.value })),
    ...lists[key].filter((o) => o.hidden).map((o) => ({ value: o.value, label: `${o.value} (hidden)` })),
  ];
}

type Choice<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * One value from a list. Blank means "no value".
 *
 * A hidden option is refused, except where the record already has it (forms
 * send every field back) and in an import, so an old export can be read in.
 */
export function parseListChoice(
  raw: unknown,
  lists: Lists,
  key: ListKey,
  label: string,
  opts: { stored?: string | null; allowHidden?: boolean } = {}
): Choice<string | undefined> {
  const text = typeof raw === "string" ? raw.trim() : raw;
  if (text === undefined || text === null || text === "") return { ok: true, value: undefined };
  if (typeof text === "string") {
    if (text === opts.stored) return { ok: true, value: text };
    const option = findOption(lists, key, text);
    if (option && (!option.hidden || opts.allowHidden || option.value === opts.stored)) {
      return { ok: true, value: option.value };
    }
  }
  return {
    ok: false,
    error: `${label} "${String(text).slice(0, 60)}" is not valid. Choose one of: ${visibleValues(lists, key).join(", ")}.`,
  };
}

/** The "Interested in" tags of a request. */
export function parseInterestedIn(
  raw: unknown,
  lists: Lists,
  opts: { stored?: readonly string[] | null; allowHidden?: boolean } = {}
): Choice<string[]> {
  if (raw === undefined || raw === null || raw === "") return { ok: true, value: [] };
  if (!Array.isArray(raw)) return { ok: false, error: "Interested in must be a list." };
  const out: string[] = [];
  for (const item of raw) {
    const choice = parseListChoice(item, lists, "interestedIn", "Interested in", {
      stored: opts.stored?.find((s) => s === item),
      allowHidden: opts.allowHidden,
    });
    if (!choice.ok) return choice;
    if (choice.value && !out.includes(choice.value)) out.push(choice.value);
  }
  return { ok: true, value: out };
}

// ---------------------------------------------------------------- editing

export type ListAction =
  | { type: "add"; value: string; group?: string }
  | { type: "rename"; id: string; value: string }
  | { type: "hide"; id: string; hidden: boolean }
  | { type: "reorder"; ids: string[] }
  | { type: "delete"; id: string };

export type ListChange = {
  options: ListOption[];
  /** For the audit log. */
  detail: string;
  /** Records to rewrite. */
  rename?: { from: string; to: string };
  /** Allowed only if no record has this value. */
  removed?: string;
};

export function readListAction(raw: unknown): ListAction | null {
  const a = (raw ?? {}) as Record<string, unknown>;
  const id = typeof a.id === "string" ? a.id : null;
  const value = typeof a.value === "string" ? a.value.trim().replace(/\s+/g, " ") : null;
  if (a.type === "add" && value !== null) {
    return { type: "add", value, ...(typeof a.group === "string" ? { group: a.group } : {}) };
  }
  if (a.type === "rename" && id && value !== null) return { type: "rename", id, value };
  if (a.type === "hide" && id && typeof a.hidden === "boolean") return { type: "hide", id, hidden: a.hidden };
  if (a.type === "reorder" && Array.isArray(a.ids) && a.ids.every((i) => typeof i === "string")) {
    return { type: "reorder", ids: a.ids as string[] };
  }
  if (a.type === "delete" && id) return { type: "delete", id };
  return null;
}

/** What an edit does to a list, or why it isn't allowed. Changes nothing itself. */
export function changeList(
  key: ListKey,
  options: readonly ListOption[],
  action: ListAction,
  newId: string
): Choice<ListChange> {
  const label = LIST_LABELS[key];
  const refuse = (error: string) => ({ ok: false as const, error });

  const checkName = (value: string, own?: ListOption) => {
    if (!value) return "Enter a name.";
    if (value.length > MAX_LENGTH) return `The name is too long (${MAX_LENGTH} characters at most).`;
    // An import separates several of them with a semicolon.
    if (value.includes(";")) return "A name can't contain a semicolon.";
    if (value.startsWith("__")) return "A name can't start with __.";
    if (RESERVED.includes(value.toLowerCase())) return `"${value}" is used by the reports. Choose another name.`;
    if (options.some((o) => o !== own && same(o.value, value))) return `"${value}" is already in this list.`;
    return null;
  };
  /** A name in use again no longer stands for the option that gave it up. */
  const claim = (rows: ListOption[], value: string) =>
    rows.map((o) => {
      if (!o.former?.includes(value) || o.value === value) return o;
      const former = o.former.filter((f) => f !== value);
      const { former: _old, ...rest } = o;
      void _old;
      return former.length ? { ...rest, former } : rest;
    });

  if (action.type === "add") {
    const bad = checkName(action.value);
    if (bad) return refuse(bad);
    if (options.length >= MAX_OPTIONS) return refuse(`A list can hold ${MAX_OPTIONS} options at most.`);
    const group = INTEREST_GROUPS.find((g) => g === action.group);
    if (key === "interestedIn" && !group) return refuse("Choose Kitchens, Wardrobes or Interiors.");
    const added = { id: newId, value: action.value, ...(key === "interestedIn" ? { group } : {}) };
    return {
      ok: true,
      value: { options: [...claim([...options], action.value), added], detail: `${label}: added "${action.value}".` },
    };
  }

  if (action.type === "reorder") {
    const wanted = new Set(action.ids);
    if (wanted.size !== options.length || action.ids.length !== options.length || options.some((o) => !wanted.has(o.id))) {
      return refuse("This list has changed. Reload it and try again.");
    }
    const next = action.ids.map((id) => options.find((o) => o.id === id)!);
    if (next.every((o, i) => o === options[i])) return refuse("Nothing was changed.");
    return { ok: true, value: { options: next, detail: `${label}: order changed.` } };
  }

  const option = options.find((o) => o.id === action.id);
  if (!option) return refuse("This option is no longer in the list. Reload it and try again.");
  if (isProtected(key, option.value)) {
    return refuse(`"${option.value}" is used by the CRM itself, so it can only be moved.`);
  }

  if (action.type === "rename") {
    if (action.value === option.value) return refuse("Nothing was changed.");
    const bad = checkName(action.value, option);
    if (bad) return refuse(bad);
    const former = [...new Set([...(option.former ?? []), option.value])].filter((f) => f !== action.value);
    return {
      ok: true,
      value: {
        options: claim(
          options.map((o) => (o === option ? { ...o, value: action.value, former } : o)),
          action.value
        ),
        detail: `${label}: "${option.value}" renamed to "${action.value}".`,
        rename: { from: option.value, to: action.value },
      },
    };
  }

  const othersVisible = options.some((o) => o !== option && !o.hidden);
  if (action.type === "hide") {
    if (!!option.hidden === action.hidden) return refuse("Nothing was changed.");
    if (action.hidden && !othersVisible) return refuse("At least one option has to stay visible.");
    const { hidden: _old, ...rest } = option;
    void _old;
    return {
      ok: true,
      value: {
        options: options.map((o) => (o === option ? { ...rest, ...(action.hidden ? { hidden: true } : {}) } : o)),
        detail: `${label}: "${option.value}" ${action.hidden ? "hidden" : "shown again"}.`,
      },
    };
  }

  if (isCounted(key, options, option.id)) {
    return refuse(`"${option.value}" is counted in Reports, so it can't be deleted. You can rename or hide it.`);
  }
  if (!option.hidden && !othersVisible) return refuse("At least one option has to stay visible.");
  return {
    ok: true,
    value: {
      options: options.filter((o) => o !== option),
      detail: `${label}: deleted "${option.value}".`,
      removed: option.value,
    },
  };
}
