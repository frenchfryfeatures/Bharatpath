/**
 * What a builder draft would change on the candidate's current resume: the
 * answer to "what is different?", when saving the primary resume.
 *
 * The app keeps the same file (mobile-app/services/profile/draftChanges.ts);
 * frontend/tests/draft-changes.test.mjs runs both.
 */
export interface ResumeChange {
  label: string;
  before: string;
  after: string;
  context?: string;
  entryIndex?: number;
}

/** The resume on the profile, from its version detail. */
export interface ComparedResume {
  content: object;
  source: string;
  /** `parsed.extractor`: for a built resume, the template and look it was drawn with. */
  extractor?: unknown;
}

export interface ComparedDraft {
  content: object;
  templateKey: string;
  style?: {
    font?: string | null;
    accent?: string | null;
    show_photo?: boolean;
    hidden_sections?: string[];
    section_order?: string[];
    two_columns?: boolean;
    sidebar_sections?: string[];
    hidden_projects?: string[];
  } | null;
  photoAvailable?: boolean;
}

export interface ComparedTemplate {
  key: string;
  name: string;
  font?: string;
  accent?: string;
  supports_photo?: boolean;
}

type Fields = Record<string, unknown>;

/** The app's rule for what an internship is (utils/quickResume.ts), and the PDF's. */
export const INTERNSHIP =
  /\b(interns?|internships?|apprentice(ship)?s?|articleship)\b/i;

const CONTACTS = [
  ["email", "Email"],
  ["phone", "Phone"],
  ["linkedin", "LinkedIn"],
  ["github", "GitHub"],
  ["website", "Website"],
  ["behance", "Behance"],
  ["instagram", "Instagram"],
  ["tiktok", "TikTok"],
  ["pinterest", "Pinterest"],
  ["x_twitter", "X / Twitter"],
  ["medium", "Medium"],
  ["dev_to", "DEV Community"],
  ["stack_overflow", "Stack Overflow"],
] as const;

const fields = (value: unknown): Fields =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Fields)
    : {};
const text = (value: unknown): string =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
const entries = (value: unknown): Fields[] =>
  Array.isArray(value) ? value.map(fields) : [];
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(text).filter(Boolean) : [];
const lower = (value: string) => value.toLowerCase();

/** Without the differences nobody would call a change: spacing, blanks, key order. */
function canonical(value: unknown): unknown {
  if (typeof value === "string") return text(value) || undefined;
  if (Array.isArray(value)) {
    const items = value.map(canonical).filter((item) => item !== undefined);
    return items.length ? items : undefined;
  }
  if (value && typeof value === "object") {
    const kept = Object.keys(value)
      .sort()
      .flatMap((key) => {
        const item = canonical((value as Fields)[key]);
        return item === undefined ? [] : [[key, item] as const];
      });
    return kept.length ? Object.fromEntries(kept) : undefined;
  }
  return value === false || value === null ? undefined : value;
}
const same = (a: unknown, b: unknown) =>
  JSON.stringify(canonical(a) ?? null) === JSON.stringify(canonical(b) ?? null);

const link = (value: string) =>
  lower(value)
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/+$/, "");
const digits = (value: string) => value.replace(/\D/g, "").slice(-10);
const masked = (value: string) => /[xX*•]/.test(value);

function sameContact(key: string, before: string, after: string): boolean {
  // A masked number hides what it is, so it cannot be called different.
  if (key === "phone")
    return masked(before) || masked(after) || digits(before) === digits(after);
  return link(before) === link(after);
}

function listed(
  label: string,
  before: string[],
  after: string[],
): ResumeChange[] {
  const missing = (from: string[], inList: string[]) => {
    const known = new Set(inList.map(lower));
    return from.filter((item) => !known.has(lower(item))).join("\n");
  };
  const removed = missing(before, after);
  const added = missing(after, before);
  return removed || added ? [{ label, before: removed, after: added }] : [];
}

const valueOf = (value: unknown) =>
  Array.isArray(value) ? strings(value).join("\n") : text(value);
const fieldLabel = (key: string) =>
  key === "is_current"
    ? "Current role"
    : key[0].toUpperCase() + key.slice(1).replace(/_/g, " ");

/** Match repeated entries once each, showing only fields that differ. */
function entryChanges(
  label: string,
  before: Fields[],
  after: Fields[],
  nameOf: (entry: Fields) => string,
  original = after,
): ResumeChange[] {
  const left = before.map((entry) => ({ entry, used: false }));
  const changes: ResumeChange[] = [];
  const order: number[] = [];
  for (const entry of after) {
    const entryIndex = original.indexOf(entry);
    const index = left.findIndex(
      (item) =>
        !item.used && lower(nameOf(item.entry)) === lower(nameOf(entry)),
    );
    if (index < 0) {
      changes.push({ label, entryIndex, before: "", after: nameOf(entry) });
      continue;
    }
    left[index].used = true;
    order.push(index);
    const previous = left[index].entry;
    for (const key of new Set([
      ...Object.keys(previous),
      ...Object.keys(entry),
    ])) {
      if (same(previous[key], entry[key])) continue;
      const display = (item: Fields) =>
        key === "is_current" ? (item[key] ? "Yes" : "No") : valueOf(item[key]);
      changes.push({
        label: label + " · " + fieldLabel(key),
        context: nameOf(entry),
        entryIndex,
        before: display(previous),
        after: display(entry),
      });
    }
  }
  for (const item of left) {
    if (!item.used)
      changes.push({ label, before: nameOf(item.entry), after: "" });
  }
  if (
    !changes.length &&
    order.some((position, i) => i > 0 && position < order[i - 1])
  ) {
    changes.push({
      label: label + " · Order",
      before: before.map(nameOf).join("\n"),
      after: after.map(nameOf).join("\n"),
    });
  }
  return changes;
}

const joined = (first: string, second: string) => (entry: Fields) =>
  [text(entry[first]), text(entry[second])].filter(Boolean).join(" at ") ||
  "an entry";
const single = (key: string) => (entry: Fields) =>
  text(entry[key]) || "an entry";

export function draftChanges(
  current: ComparedResume,
  draft: ComparedDraft,
  templates: ComparedTemplate[] = [],
): ResumeChange[] {
  const was = fields(current.content);
  const now = { ...fields(draft.content) };
  for (const key of draft.style?.hidden_sections ?? []) {
    now[key] = key === "summary" ? "" : [];
  }
  const originalProjects = entries(now.projects);
  const hiddenProjects = draft.style?.hidden_projects;
  if (hiddenProjects?.length) {
    now.projects = entries(now.projects).filter(
      (project) => !hiddenProjects.includes(text(project.name)),
    );
  }
  const changes: ResumeChange[] = [];
  for (const [key, label] of [
    ["full_name", "Name"],
    ["headline", "Headline"],
    ["location", "City"],
  ] as const) {
    if (text(was[key]) !== text(now[key]))
      changes.push({ label, before: text(was[key]), after: text(now[key]) });
  }
  if (text(was.summary) !== text(now.summary))
    changes.push({
      label: "Summary",
      before: text(was.summary),
      after: text(now.summary),
    });

  const wasContacts = fields(was.contacts);
  const nowContacts = fields(now.contacts);
  for (const [key, label] of CONTACTS) {
    const before = text(wasContacts[key]);
    const after = text(nowContacts[key]);
    if (!sameContact(key, before, after))
      changes.push({ label, before, after });
  }
  changes.push(
    ...entryChanges(
      "Other links",
      entries(wasContacts.others),
      entries(nowContacts.others),
      (entry) => text(entry.label) || text(entry.url),
    ),
  );

  const allWork = entries(now.experience);
  const isInternship = (entry: Fields) =>
    INTERNSHIP.test(text(entry.job_title)) ||
    INTERNSHIP.test(text(entry.employment_type));
  for (const [label, internships] of [
    ["Experience", false],
    ["Internships", true],
  ] as const) {
    const ofKind = (entry: Fields) => isInternship(entry) === internships;
    changes.push(
      ...entryChanges(
        label,
        entries(was.experience).filter(ofKind),
        allWork.filter(ofKind),
        joined("job_title", "company"),
        allWork,
      ),
    );
  }
  changes.push(
    ...entryChanges(
      "Education",
      entries(was.education),
      entries(now.education),
      joined("qualification", "institution"),
    ),
  );
  changes.push(...listed("Skills", strings(was.skills), strings(now.skills)));
  changes.push(
    ...entryChanges(
      "Projects",
      entries(was.projects),
      entries(now.projects),
      single("name"),
      originalProjects,
    ),
  );
  changes.push(
    ...entryChanges(
      "Certifications",
      entries(was.certifications),
      entries(now.certifications),
      single("name"),
    ),
  );
  changes.push(
    ...entryChanges(
      "Languages",
      entries(was.languages),
      entries(now.languages),
      single("name"),
    ),
  );
  changes.push(
    ...listed(
      "Achievements",
      strings(was.achievements),
      strings(now.achievements),
    ),
  );
  changes.push(
    ...listed("Interests", strings(was.interests), strings(now.interests)),
  );
  changes.push(
    ...entryChanges(
      "Other sections",
      entries(was.other_sections),
      entries(now.other_sections),
      single("heading"),
    ),
  );

  const nameOf = (key: string) =>
    templates.find((template) => template.key === key)?.name ?? key;
  const template = templates.find((item) => item.key === draft.templateKey);
  const style = draft.style ?? {};
  const printsPhoto = Boolean(
    style.show_photo &&
      template?.supports_photo &&
      draft.photoAvailable !== false,
  );

  if (current.source !== "BUILDER") {
    const typed = current.source === "PASTE" || current.source === "MANUAL";
    changes.push({
      label: "Layout",
      before: typed ? "your typed details" : "your uploaded file",
      after: style.section_order?.length
        ? nameOf(draft.templateKey) +
          (style.two_columns
            ? " · Custom, two columns"
            : " · Custom, one column")
        : nameOf(draft.templateKey) + " template",
    });
    if (printsPhoto)
      changes.push({ label: "Photo", before: "", after: "Profile photo" });
    return changes;
  }

  const made = fields(current.extractor);
  const savedOrder = strings(made.section_order);
  const nextOrder = style.section_order ?? [];
  if (!same(savedOrder, nextOrder)) {
    const describe = (order: string[]) =>
      order.length ? order.map(fieldLabel).join(" → ") : "Template layout";
    changes.push({
      label: "Section order",
      before: describe(savedOrder),
      after: describe(nextOrder),
    });
  }
  const describeColumns = (two: unknown, sidebar: string[]) =>
    two
      ? "Two columns · Sidebar: " +
        (sidebar.map(fieldLabel).join(", ") || "Empty")
      : "One column";
  if (
    style.two_columns !== undefined ||
    typeof made.two_columns === "boolean"
  ) {
    const before = savedOrder.length
      ? describeColumns(made.two_columns, strings(made.sidebar_sections))
      : "Template layout";
    const after = nextOrder.length
      ? describeColumns(style.two_columns, style.sidebar_sections ?? [])
      : "Template layout";
    if (before !== after) changes.push({ label: "Columns", before, after });
  }
  const madeWith = text(made.template_key);
  if (madeWith && madeWith !== draft.templateKey) {
    changes.push({
      label: "Template",
      before: nameOf(madeWith),
      after: nameOf(draft.templateKey),
    });
  } else {
    const font = style.font ?? template?.font;
    const accent = style.accent ?? template?.accent;
    if (text(made.font) && font && made.font !== font)
      changes.push({ label: "Font", before: text(made.font), after: font });
    if (text(made.accent) && accent && made.accent !== accent)
      changes.push({
        label: "Colour",
        before: text(made.accent),
        after: accent,
      });
  }
  if (
    typeof made.photo_printed === "boolean" &&
    made.photo_printed !== printsPhoto
  ) {
    changes.push({
      label: "Photo",
      before: printsPhoto ? "" : "Profile photo",
      after: printsPhoto ? "Profile photo" : "",
    });
  }
  return changes;
}
