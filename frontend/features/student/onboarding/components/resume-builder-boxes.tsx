"use client";

/** The boxes of the resume builder's five steps. Those of jobs, studies and "More" are the shared ones. */
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { ChevronDown } from "lucide-react";

import { PhoneNumberInput } from "@/components/ui/phone-number-input";
import { SlidingTabs } from "@/components/ui/sliding-tabs";
import { BadgeListField } from "@/features/student/career/badge-list-field";
import { Hint, Labelled, ListTitle, PlaceBox, TextBox, type RenderChange } from "@/features/student/career/entry-parts";
import { ListSection } from "@/features/student/career/more-sections";
import { StudySection } from "@/features/student/career/study-section";
import { studyMistakes, useStudies, useWork, type EntriesInput, type OpenEntry } from "@/features/student/career/use-entries";
import { WORDS, WorkSection } from "@/features/student/career/work-section";
import type { StructuredResume } from "@/components/resume/structured-resume";
import type { EntryKind, EntryRow } from "@/lib/career/quickResume";
import type { ResumeChange } from "@/lib/resume/draft-changes";
import { changesTo } from "./resume-draft-changes";
import { fieldClass } from "./ui";

type Contacts = StructuredResume["contacts"];
type Patch = EntriesInput["patch"];
export interface BoxesProps {
  content: StructuredResume;
  patch: Patch;
  changes: ResumeChange[];
}

/** Each with the name the draft's changes give it, where that is another. */
const LINKS = [
  ["linkedin", "LinkedIn"], ["github", "GitHub"], ["website", "Portfolio / website", "Website"], ["behance", "Behance"], ["instagram", "Instagram"], ["tiktok", "TikTok"],
  ["pinterest", "Pinterest"], ["x_twitter", "X / Twitter"], ["medium", "Medium"], ["dev_to", "DEV Community"], ["stack_overflow", "Stack Overflow"],
] as const satisfies readonly (readonly [keyof Contacts, string, string?])[];

export function BasicsBoxes({ content, patch, changes, errors, links, setLinks, linkAt, renderChange }: BoxesProps & {
  /** What is wrong, by the box it is about. */
  errors: Record<string, string>;
  /** Whether they opened or closed the links. Null: they did neither, and a changed one opens them. */
  links: boolean | null;
  setLinks: (open: boolean) => void;
  /** Opens this one of the other links. */
  linkAt: { index?: number } | null;
  renderChange?: RenderChange;
}) {
  const { contacts } = content;
  const contact = (values: Partial<Contacts>) => patch({ contacts: { ...contacts, ...values } });
  const changed = (label: string) => changesTo(changes, [label]);
  const names = ["Other links", ...LINKS.map(([, label, name]) => name ?? label)];
  const shown = links ?? changes.some(({ label }) => names.includes(label.split(" · ")[0]));
  return (
    <div className="space-y-7">
      <section aria-label="Basics" className="space-y-4">
        <ListTitle label="">Basics</ListTitle>
        <TextBox label="Full name *" name="full_name" value={content.full_name} aria-required error={errors.full_name} change={changed("Name")} onChange={(full_name) => patch({ full_name })} />
        <TextBox label="Professional headline" name="headline" value={content.headline} change={changed("Headline")} onChange={(headline) => patch({ headline })} />
        <TextBox label="Email" name="email" value={contacts.email} inputMode="email" autoCapitalize="none" spellCheck={false} error={errors.email} change={changed("Email")} onChange={(email) => contact({ email })} />
        <Labelled label="Phone number" name="phone" error={errors.phone} change={changed("Phone")}>
          {({ id, invalid, describedBy }) => (
            <PhoneNumberInput indianMobile variant="student" id={id} value={contacts.phone} onChange={(phone) => contact({ phone })} ariaLabel="Phone number" ariaInvalid={invalid} ariaDescribedBy={describedBy} inputClassName={fieldClass} />
          )}
        </Labelled>
        <PlaceBox label="City" name="location" value={content.location} change={changed("City")} onChange={(location) => patch({ location })} />
      </section>
      <section aria-label="Summary" className="space-y-4">
        <ListTitle label="">Summary</ListTitle>
        <TextBox multiline label="About you in a few lines" name="summary" value={content.summary} change={changed("Summary")} onChange={(summary) => patch({ summary })} />
      </section>
      <section aria-label="Links" className="space-y-4">
        <ListTitle label="">Links</ListTitle>
        <button type="button" aria-expanded={shown} onClick={() => setLinks(!shown)}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] border border-[#DDD6C7] bg-white px-4 text-left text-[14px] font-semibold text-[#5F4DB2] transition-colors hover:border-[#5F4DB2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] motion-reduce:transition-none">
          {shown ? "Hide" : "Show"} professional &amp; social links
          <ChevronDown size={18} aria-hidden="true" className={`shrink-0 transition-transform motion-reduce:transition-none ${shown ? "rotate-180" : ""}`} />
        </button>
        {shown && <>
          {LINKS.map(([key, label, name]) => (
            <TextBox key={key} label={label} name={key} value={contacts[key]} inputMode="url" autoCapitalize="none" spellCheck={false} maxLength={500} change={changed(name ?? label)} onChange={(value) => contact({ [key]: value })} />
          ))}
          <ListSection section="contact_links" items={contacts.others as unknown as EntryRow[]} openAt={linkAt} renderChange={renderChange}
            onChange={(others) => contact({ others: others as unknown as Contacts["others"] })} />
        </>}
      </section>
    </div>
  );
}

export function SkillsBoxes({ content, patch, changes, error }: BoxesProps & { error?: string }) {
  return (
    <section aria-label="Skills" data-career-field="skills" className="space-y-3">
      <ListTitle label="">Skills</ListTitle>
      <Hint>Add skills that reflect your experience. Separate several skills with commas.</Hint>
      {changesTo(changes, ["Skills"])}
      <BadgeListField suggest addButton label="Add skills" singular="skill" plural="skills" value={content.skills} maxItems={150} maxLength={300} error={error} onChange={(skills) => patch({ skills })} />
    </section>
  );
}

export type EntryStep = "work" | "education";
/** Opens the first entry of a step that cannot be true. Answers the box to correct. */
export type OpenWrong = (step: EntryStep) => string | undefined;
const KINDS: EntryKind[] = ["job", "internship", "project"];

/** Work and Education. Both stay while they move between steps, so a half-typed salary does too. */
export function EntryBoxes({ content, records, patch, step, firstKind, wrongRef, disabled, renderChange }: EntriesInput & {
  content: StructuredResume;
  step: EntryStep | null;
  /** The part of Work they asked for. */
  firstKind?: EntryKind;
  wrongRef: RefObject<OpenWrong | null>;
  disabled?: boolean;
  renderChange?: RenderChange;
}) {
  const work = useWork({ content, records, patch });
  const studies = useStudies({ content, records, patch });
  const [kind, setKind] = useState<EntryKind>(() => firstKind ?? KINDS.find(work.added) ?? "job");
  const [open, setOpen] = useState<OpenEntry>(null);
  const [study, setStudy] = useState<number | null>(null);
  const show = (next: OpenEntry) => { if (next) setKind(next.kind); setOpen(next); };

  useEffect(() => {
    wrongRef.current = (at) => {
      if (at === "education") {
        const all = [...studies.asked, ...studies.others].map((each) => Object.keys(studyMistakes(each))[0]);
        const index = all.findIndex(Boolean);
        if (index >= 0) setStudy(index);
        return all[index];
      }
      for (const each of KINDS) {
        const all = work.rows(each).map((_, i) => Object.keys(work.mistakes(each, i))[0]);
        const index = all.findIndex(Boolean);
        if (index >= 0) { show({ kind: each, index }); return all[index]; }
      }
    };
  });

  return <>
    <Panel tab="work" label="Work" shown={step === "work"}>
      <div className="space-y-5">
        <SlidingTabs label="What to add" selected={kind} onChange={setKind} disabled={disabled} options={KINDS.map((key) => ({ key, label: WORDS[key].tab, count: work.added(key) }))} />
        <WorkSection key={kind} kind={kind} work={work} open={open} setOpen={show} lastOne renderChange={renderChange} />
      </div>
    </Panel>
    <Panel tab="education" label="Education" shown={step === "education"}>
      <StudySection more studies={studies} open={study} setOpen={setStudy} renderChange={renderChange} />
    </Panel>
  </>;
}

/** One step's boxes. Hidden and not taken away, so what is half typed there stays. */
export function Panel({ tab, label, shown, children }: { tab: string; label: string; shown: boolean; children: ReactNode }) {
  return <div id={`builder-${tab}`} role="tabpanel" aria-label={label} hidden={!shown}>{children}</div>;
}
