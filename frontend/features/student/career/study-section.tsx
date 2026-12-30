"use client";

/** The highest qualification and each degree below it, each a line to open. The same boxes wherever a student edits them (`entryFields.ts`). */
import { useRef, useState, type ReactNode } from "react";

import { AppSelect } from "@/components/ui/app-select";
import { Segmented } from "@/components/ui/segmented";
import type { CareerDetails } from "@/features/student/profile/career-api";
import { EducationField, useEducationAutoNA } from "@/features/student/profile/education-field";
import { COURSE_TYPES, NEW_STUDY, levelTitle, withCourse, type EducationRecord, type Study } from "@/lib/career/careerRecords";
import { ENTRY_FIELDS, LIMITS } from "@/lib/career/entryFields";
import { entryView } from "@/lib/career/entryView";
import { readGrade, writeGrade, type EntryRow, type Scale } from "@/lib/career/quickResume";
import {
  EntryCard, Hint, Labelled, ListTitle, MoreDetails, PAIR, PlaceBox, RemoveRow, SELECT, TextBox, changesOf, selectClass, type RenderChange,
} from "./entry-parts";
import { studyMistakes, type StudyList } from "./use-entries";

const said = (value: unknown) => String(value ?? "").trim();
const text = (value: unknown) => String(value ?? "");
const yearOf = (date: unknown) => said(date).slice(0, 4);
const asked = (key: string) => ENTRY_FIELDS.study.find((field) => field.key === key)?.asked ?? "";
/** Everything of a study the resume prints. */
const PRINTED = ["qualification", "field_of_study", "institution", "start_date", "end_date", "grade", "location", "description"];

export function StudySection({ studies, open, setOpen, errorsOf, highestError, more = false, title, needed, renderChange }: {
  studies: StudyList;
  /** The one whose boxes are showing: those asked for first, then the others. */
  open: number | null;
  setOpen: (open: number | null) => void;
  /** What one asked for still needs, once they have tried to go on. */
  errorsOf?: (study: Study) => Record<string, string>;
  highestError?: string;
  /** Lets them add what is not asked for: a 12th, a diploma, a second degree. */
  more?: boolean;
  title?: string;
  needed?: ReactNode;
  renderChange?: RenderChange;
}) {
  const place = useRef<HTMLElement>(null);
  const [top] = studies.asked;
  const list = [...studies.asked, ...studies.others];
  const unsorted = top && !top.record.highest_qualification && said(top.row.qualification);
  const add = top && list.length < LIMITS.studies ? () => { studies.add(); setOpen(list.length); } : undefined;
  return (
    <section ref={place} tabIndex={-1} aria-label={title ?? "Education"} className="min-w-0 space-y-3 outline-none">
      {more ? <ListTitle label="Add another qualification" add={add}>{title ?? "Education"}</ListTitle> : title && <ListTitle label="">{title}</ListTitle>}
      {needed}
      <Labelled label="Highest qualification" name="highest_qualification" error={highestError} hint={unsorted ? `Your resume says “${unsorted}”. Choose the level it belongs to.` : undefined}>
        {({ id, invalid }) => (
          <EducationField id={id} fieldKey="highest_qualification" label="Highest qualification" details={(top?.record ?? NEW_STUDY) as unknown as CareerDetails} invalid={invalid}
            onChange={(next) => {
              const record = next as unknown as EducationRecord;
              studies.choose(record);
              setOpen(record.highest_qualification || Object.hasOwn(record.education_others, "highest_qualification") ? 0 : null);
            }} />
        )}
      </Labelled>
      {changesOf(renderChange, "Education", null, ["", "order"])}
      {list.map((study, index) => {
        const isAsked = index < studies.asked.length;
        const errors = { ...(isAsked && errorsOf ? errorsOf(study) : {}), ...studyMistakes(study) };
        const view = entryView("study", study.row, { record: study.record, level: study.level && isAsked ? levelTitle(study.level) : undefined });
        const changes = (...keys: string[]) => changesOf(renderChange, "Education", studies.placeOf(study), keys);
        return (
          <EntryCard key={isAsked ? study.level ?? "highest" : index} title={view.title || "New qualification"} detail={view.detail}
            problem={Object.keys(errors).length ? "Needs a few answers" : undefined} changed={changes("", ...PRINTED).length}
            open={open === index} onToggle={() => setOpen(open === index ? null : index)}>
            {changes("")}
            <StudyForm study={study} errors={errors} changes={changes} sorted={isAsked} asksPrivate={studies.asksPrivate}
              change={(next) => { const at = studies.change(index, next); if (at >= 0 && at !== index) setOpen(at); }} />
            {/* The ones asked for follow from the highest qualification, so they go when it changes. */}
            {!isAsked && <RemoveRow label="Remove this" onPress={() => { studies.remove(index); setOpen(null); place.current?.focus(); }} />}
          </EntryCard>
        );
      })}
      {more && list.length >= LIMITS.studies && <Hint>{`You can add up to ${LIMITS.studies} qualifications.`}</Hint>}
    </section>
  );
}

const SCALES = [{ value: "CGPA", label: "CGPA" }, { value: "%", label: "Percentage" }, { value: "OTHER", label: "Other" }] as const;
const EXAMPLES: Record<Scale, string> = { CGPA: "e.g. 8.2", "%": "e.g. 78", OTHER: "e.g. First class" };
const yearsDown = (from: number, to: number) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => ({ value: String(to - i), label: String(to - i) }));

function StudyForm({ study, errors, changes, sorted, asksPrivate, change }: {
  study: Study; errors: Record<string, string>;
  changes: (...keys: string[]) => ReactNode[];
  /** Its level is already said, by the highest qualification above. */
  sorted: boolean;
  asksPrivate: boolean;
  change: (study: Study) => void;
}) {
  const { row, record } = study;
  const details = record as unknown as CareerDetails;
  const grade = readGrade(row.grade);
  const [scale, setScale] = useState<Scale>(grade.scale);
  const edit = (values: EntryRow) => change({ ...study, row: { ...(said(row.qualification) ? {} : { qualification: record.highest_qualification }), ...row, ...values } });
  const choose = (next: CareerDetails) => change(withCourse(study, next as unknown as EducationRecord));
  /** A course with nothing to specialize in: not asked, and answered for them. */
  const plain = useEducationAutoNA(details, choose);
  const read = !record.course && said(row.qualification) !== record.highest_qualification && said(row.qualification);
  const from = Number(yearOf(row.start_date)) || undefined;
  const to = Number(yearOf(row.end_date)) || undefined;
  const now = new Date().getFullYear();
  const longest = study.level === "phd" ? LIMITS.phdYears : LIMITS.years;
  const box = (key: string) => ({ label: asked(key), name: key, error: errors[key] });
  const year = (key: "start_date" | "end_date", value: number | undefined, first: number, last: number) => (
    <Labelled {...box(key)} change={changes(key)}>
      {({ id, invalid, describedBy }) => (
        <AppSelect {...SELECT} id={id} className={selectClass(invalid)} value={value ? String(value) : ""} options={yearsDown(first, last)} placeholder="Select year" searchable searchPlaceholder="Search year"
          scrollToSelectedOnOpen ariaLabel={asked(key)} ariaInvalid={invalid} ariaDescribedBy={describedBy} onChange={(next) => edit({ [key]: next })} />
      )}
    </Labelled>
  );
  return <>
    {!sorted && (
      <Labelled {...box("highest_qualification")}>
        {({ id, invalid }) => <EducationField id={id} fieldKey="highest_qualification" label={asked("highest_qualification")} details={details} onChange={choose} invalid={invalid} />}
      </Labelled>
    )}
    <div className={PAIR}>
      <Labelled {...box("course")} hint={read ? `Your resume says “${read}”.` : undefined} change={changes("qualification", ...(plain ? ["field_of_study"] : []))}>
        {({ id, invalid }) => <EducationField id={id} fieldKey="course" label={asked("course")} details={details} onChange={choose} invalid={invalid} />}
      </Labelled>
      {asksPrivate && (
        <Labelled {...box("course_type")}>
          {({ id, invalid, describedBy }) => (
            <AppSelect {...SELECT} id={id} className={selectClass(invalid)} value={record.course_type} options={COURSE_TYPES} placeholder="Choose one" ariaLabel={asked("course_type")}
              ariaInvalid={invalid} ariaDescribedBy={describedBy} onChange={(course_type) => change({ ...study, record: { ...record, course_type } })} />
          )}
        </Labelled>
      )}
      {!plain && (
        <Labelled {...box("specialization")} hint={!record.specialization && said(row.field_of_study) ? `Your resume says “${said(row.field_of_study)}”.` : undefined} change={changes("field_of_study")}>
          {({ id, invalid }) => <EducationField id={id} fieldKey="specialization" label={asked("specialization")} details={details} onChange={choose} invalid={invalid} />}
        </Labelled>
      )}
    </div>
    <TextBox {...box("institution")} value={text(row.institution)} onChange={(institution) => edit({ institution })} change={changes("institution")} placeholder="e.g. Fergusson College" />
    <div className={PAIR}>
      {year("start_date", from, 1950, now)}
      {year("end_date", to, Math.min(from ?? 1950, to ?? now), Math.max(Math.min(now, from ?? now) + longest, to ?? 0))}
    </div>
    <Labelled label={asked("grade")} optional group>
      {() => <Segmented label={asked("grade")} options={SCALES} value={scale} onChange={(next) => {
        setScale(next);
        if (grade.value && grade.scale !== "OTHER" && next !== "OTHER") edit({ grade: writeGrade(grade.value, next) });
      }} />}
    </Labelled>
    {scale === "OTHER"
      ? <TextBox label="Marks" name="grade" error={errors.grade} value={text(row.grade)} placeholder={EXAMPLES[scale]} onChange={(marks) => edit({ grade: marks })} change={changes("grade")} />
      : <TextBox label={scale === "%" ? "Percentage" : "CGPA"} name="grade" error={errors.grade} value={grade.scale === "OTHER" ? "" : grade.value} inputMode="decimal" maxLength={5} placeholder={EXAMPLES[scale]}
        hint={grade.scale === "OTHER" && grade.value ? `Your resume says “${grade.value}”.` : undefined} change={changes("grade")}
        onChange={(marks) => edit({ grade: writeGrade(marks.replace(",", ".").match(/\d+(\.\d*)?/)?.[0] ?? "", scale) })} />}
    <MoreDetails filled={Boolean(changes("location", "description").length || said(row.location) || said(row.description))}>
      <PlaceBox {...box("location")} value={text(row.location)} onChange={(location) => edit({ location })} change={changes("location")} />
      <TextBox {...box("description")} multiline value={text(row.description)} onChange={(description) => edit({ description })} change={changes("description")} placeholder="e.g. A prize, or what you studied most" />
    </MoreDetails>
  </>;
}
