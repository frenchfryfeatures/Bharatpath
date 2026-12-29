"use client";

/**
 * Everything on a resume beside the jobs, studies and skills. The same boxes,
 * words and Add button in the resume builder, Check your details and Profile
 * details. The app has the same (MoreSections.tsx and its `model.ts`).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

import { languageProficiencyOptions } from "@/components/resume/language-proficiency";
import { PartialDateSelect } from "@/components/resume/partial-date-select";
import type { StructuredResume } from "@/components/resume/structured-resume";
import { AppSelect } from "@/components/ui/app-select";
import { isBlank, type EntryRow } from "@/lib/career/quickResume";
import { parseResumeDate, resumeDatesOutOfOrder } from "@/lib/career/resumeDate";
import editorContract from "@/lib/resume/editor-contract.json";
import { BadgeListField } from "./badge-list-field";
import { EntryCard, Hint, Labelled, LinesBox, ListTitle, PAIR, RemoveRow, SELECT, TextBox, changesOf, selectClass, smooth, type RenderChange } from "./entry-parts";

interface MoreField { key: string; label: string; kind?: "date" | "url" | "lines" | "level" }
interface MoreShape { title: string; singular: string; listed: string; most: number; blank: EntryRow; fields: MoreField[]; }
const entries = editorContract.entries as Record<string, EntryRow>;

/** The first box says what the entry is, and is the only one needed. */
const LISTS = {
  contact_links: {
    title: "Other links", singular: "Link", listed: "Other links", most: 20, blank: entries.others,
    fields: [{ key: "label", label: "Link label" }, { key: "url", label: "URL", kind: "url" }],
  },
  certifications: {
    title: "Certifications", singular: "Certification", listed: "Certifications", most: 40, blank: entries.certifications,
    fields: [
      { key: "name", label: "Certification name" }, { key: "issuer", label: "Issuer" }, { key: "issue_date", label: "Issue date", kind: "date" },
      { key: "expiry_date", label: "Expiry date", kind: "date" }, { key: "credential_id", label: "Credential ID" }, { key: "url", label: "Credential URL", kind: "url" },
    ],
  },
  languages: {
    title: "Languages", singular: "Language", listed: "Languages", most: 20, blank: entries.languages,
    fields: [{ key: "name", label: "Language" }, { key: "proficiency", label: "Proficiency", kind: "level" }],
  },
  other_sections: {
    title: "Additional information", singular: "Section", listed: "Other sections", most: 20, blank: entries.other_sections,
    fields: [{ key: "heading", label: "Section heading" }, { key: "items", label: "Details (one per line)", kind: "lines" }],
  },
} satisfies Record<string, MoreShape>;
const WRITTEN = {
  achievements: { title: "Achievements", label: "One on each line", one: "achievement", many: "achievements", most: 60, length: 5000 },
  interests: { title: "Interests", label: "Separated by commas", one: "interest", many: "interests", most: 40, length: 300 },
} as const;
const ITEMS = { one: "detail", many: "details", most: 60, length: 5000 };

export type MoreListName = keyof typeof LISTS;
export type MorePart = Exclude<MoreListName, "contact_links"> | keyof typeof WRITTEN;
export const MORE_PARTS: readonly MorePart[] = ["certifications", "languages", "achievements", "interests", "other_sections"];
type MoreContent = Partial<Pick<StructuredResume, MorePart>>;
type Patch = (values: Partial<StructuredResume>) => void;

const said = (value: unknown) => String(value ?? "").trim();
const itemsOf = (value: unknown) => (Array.isArray(value) ? (value as string[]) : []);
const listError = (value: unknown, { one, many, most, length }: { one: string; many: string; most: number; length: number }) =>
  itemsOf(value).some((item) => item.length > length) ? `Keep each ${one} under ${length} characters.`
    : itemsOf(value).length > most ? `You can add up to ${most} ${many}.` : undefined;

/** What cannot stay as it is in one entry. One left empty is only left off the resume. */
export function moreRowErrors(section: MoreListName, row: EntryRow): Record<string, string> {
  if (isBlank(row)) return {};
  const errors: Record<string, string> = {};
  const fields: MoreField[] = LISTS[section].fields;
  fields.forEach(({ key, label, kind }, index) => {
    if (kind === "lines") {
      const wrong = itemsOf(row[key]).length ? listError(row[key], ITEMS) : "Add at least one item.";
      if (wrong) errors[key] = wrong;
      return;
    }
    const value = said(row[key]);
    // A link is nothing without its address.
    if (!value && (index === 0 || section === "contact_links")) errors[key] = `Enter ${label.toLowerCase()}.`;
    if (value && kind === "date" && !parseResumeDate(value)) errors[key] = "Select a valid year, month or exact date.";
    if (value.length > (kind === "url" ? 500 : 300)) errors[key] = "Please shorten this answer.";
  });
  if (section === "certifications" && resumeDatesOutOfOrder(said(row.issue_date), said(row.expiry_date))) errors.expiry_date = "The ending date must not be before the starting date.";
  return errors;
}

/** What has to be put right before these can be saved, each as a sentence naming its entry, with the box it is about. */
export function moreIssues(content: MoreContent): { path: (string | number)[]; message: string }[] {
  return MORE_PARTS.flatMap((part) => {
    if (part === "achievements" || part === "interests") {
      const message = listError(content[part], WRITTEN[part]);
      return message ? [{ path: [part], message }] : [];
    }
    return ((content[part] ?? []) as EntryRow[]).flatMap((row, index) => Object.entries(moreRowErrors(part, row))
      .map(([key, error]) => ({ path: [part, index, key], message: `${LISTS[part].singular} ${index + 1}: ${error}` })));
  });
}
export const moreErrors = (content: MoreContent): string[] => moreIssues(content).map(({ message }) => message);

export function ListSection({ section, items, onChange, openAt, error, renderChange }: {
  section: MoreListName;
  items: EntryRow[];
  onChange: (items: EntryRow[]) => void;
  /** Opens this entry each time it is a new one. */
  openAt?: { index?: number } | null;
  /** What the page says is wrong with the whole list. */
  error?: string;
  renderChange?: RenderChange;
}) {
  const { title, singular, listed, most, blank, fields }: MoreShape = LISTS[section];
  const one = singular.toLowerCase();
  const place = useRef<HTMLElement>(null);
  const [open, setOpen] = useState<number | null>(openAt?.index ?? null);
  const [asked, setAsked] = useState(openAt);
  if (asked !== openAt) {
    setAsked(openAt);
    if (openAt?.index !== undefined) setOpen(openAt.index);
  }
  const full = items.length >= most;
  const change = (at: number, values: EntryRow) => onChange(items.map((row, index) => (index === at ? { ...row, ...values } : row)));
  const changes = (index: number | null, ...keys: string[]) => changesOf(renderChange, listed, index, keys);
  return (
    <section ref={place} tabIndex={-1} aria-label={title} data-more={section} className="min-w-0 scroll-mt-24 space-y-3 outline-none">
      <ListTitle label={items.length ? `Add another ${one}` : `Add ${one}`} add={full ? undefined : () => { onChange([...items, { ...blank }]); setOpen(items.length); }}>{title}</ListTitle>
      {error && <Wrong>{error}</Wrong>}
      {changes(null, "", "order")}
      {!items.length && <Hint>{`No ${title.toLowerCase()} added yet.`}</Hint>}
      {items.map((row, index) => {
        const errors = moreRowErrors(section, row);
        const count = itemsOf(row.items).length;
        const detail = [row.issuer, row.proficiency, section === "contact_links" && row.url].map((value) => said(value || "")).filter(Boolean).join(" · ")
          || (count ? `${count} ${count === 1 ? "line" : "lines"}` : "");
        return (
          <EntryCard key={index} title={said(row.name || row.heading || row.label) || `New ${one}`} detail={detail} problem={Object.values(errors)[0]}
            changed={changes(index, "", ...fields.map(({ key }) => key)).length} open={open === index} onToggle={() => setOpen(open === index ? null : index)}>
            {changes(index, "")}
            <div className={PAIR}>
              {fields.map((field, at) => (
                // Still to be written, and not wrong: the closed line says so.
                <MoreBox key={field.key} field={field} optional={at > 0 && field.kind !== "lines" && section !== "contact_links"} value={row[field.key]}
                  error={field.kind === "lines" && !count ? undefined : errors[field.key]} change={changes(index, field.key)} onChange={(value) => change(index, { [field.key]: value })} />
              ))}
            </div>
            <RemoveRow label={`Remove this ${one}`} onPress={() => { onChange(items.filter((_, at) => at !== index)); setOpen(null); place.current?.focus(); }} />
          </EntryCard>
        );
      })}
      {full && <Hint>{`You can add up to ${most}.`}</Hint>}
    </section>
  );
}

const Wrong = ({ children }: { children: string }) => <p role="alert" className="m-0 text-[13px] font-medium text-[#993A22]">{children}</p>;

function MoreBox({ field: { key, label, kind }, value, onChange, ...box }: {
  field: MoreField; value: unknown; onChange: (value: unknown) => void; optional: boolean; error?: string; change: ReactNode;
}) {
  const named = { ...box, label, name: key };
  if (kind === "lines") return <div className="sm:col-span-2"><LinesBox {...named} value={itemsOf(value)} onChange={onChange} most={ITEMS.most} maxLength={ITEMS.most * ITEMS.length} placeholder="One item per line" /></div>;
  if (kind === "date") {
    return (
      <Labelled {...named} group>
        {({ invalid, describedBy }) => <PartialDateSelect label={label} value={said(value)} onChange={onChange} invalid={invalid} describedBy={describedBy} />}
      </Labelled>
    );
  }
  if (kind === "level") {
    return (
      <Labelled {...named}>
        {({ id, invalid, describedBy }) => (
          <AppSelect {...SELECT} id={id} className={selectClass(invalid)} value={said(value)} options={languageProficiencyOptions(said(value))} placeholder="Select proficiency" ariaLabel={label}
            ariaInvalid={invalid} ariaDescribedBy={describedBy} onChange={onChange} />
        )}
      </Labelled>
    );
  }
  return <TextBox {...named} value={String(value ?? "")} onChange={onChange} {...(kind === "url" ? { inputMode: "url" as const, autoCapitalize: "none", spellCheck: false, maxLength: 500 } : {})} />;
}

/** Short lines with nothing else to say about each: one box holds them all. */
export function WrittenSection({ what, content, patch, error, renderChange }: {
  what: keyof typeof WRITTEN; content: MoreContent; patch: Patch; error?: string; renderChange?: RenderChange;
}) {
  const { title, label, one, many, most, length } = WRITTEN[what];
  const value = itemsOf(content[what]);
  const wrong = error ?? listError(value, WRITTEN[what]);
  return (
    <section aria-label={title} data-more={what} className="min-w-0 scroll-mt-24 space-y-3">
      <ListTitle label="">{title}</ListTitle>
      {what === "interests"
        ? <BadgeListField label={label} singular={one} plural={many} value={value} maxItems={most} maxLength={length} error={wrong} onChange={(next) => patch({ interests: next })} />
        : <LinesBox label={label} value={value} most={most} maxLength={most * length} error={wrong} placeholder="One item per line" onChange={(next) => patch({ achievements: next })} />}
      {changesOf(renderChange, title, null, [""])}
    </section>
  );
}

export function MoreSections({ content, patch, openAt, errors = {}, only = MORE_PARTS, renderChange }: {
  content: MoreContent;
  patch: Patch;
  /** Brings one part into view, with this entry open, each time it is a new one. */
  openAt?: { section: MorePart; index?: number } | null;
  /** What the page says is wrong with a part, beside what the part says itself. */
  errors?: Partial<Record<MorePart, string>>;
  /** Only these parts. */
  only?: readonly MorePart[];
  renderChange?: RenderChange;
}) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (openAt) place.current?.querySelector(`[data-more="${openAt.section}"]`)?.scrollIntoView({ block: "start", behavior: smooth() });
  }, [openAt]);
  return (
    <div ref={place} className="space-y-7">
      {MORE_PARTS.filter((part) => only.includes(part)).map((part) => part === "achievements" || part === "interests"
        ? <WrittenSection key={part} what={part} content={content} patch={patch} error={errors[part]} renderChange={renderChange} />
        : <ListSection key={part} section={part} items={(content[part] ?? []) as unknown as EntryRow[]} openAt={openAt?.section === part ? openAt : null} error={errors[part]} renderChange={renderChange}
          onChange={(rows) => patch({ [part]: rows } as unknown as Partial<StructuredResume>)} />)}
    </div>
  );
}
