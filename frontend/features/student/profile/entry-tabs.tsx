"use client";

/**
 * The Work, Education and More tabs of Profile details: the boxes sign-up has.
 * It stays while they move between tabs, so a half-typed salary does too, and
 * is made anew when the lists are saved: their order may have changed.
 */
import { useEffect, useRef, useState, type RefObject } from "react";

import { Hint, TextBox, focusField } from "@/features/student/career/entry-parts";
import { MoreSections, moreErrors, moreRowErrors, type MorePart } from "@/features/student/career/more-sections";
import { StudySection } from "@/features/student/career/study-section";
import { latestJob, studyErrors, studyMistakes, useStudies, useWork, type OpenEntry } from "@/features/student/career/use-entries";
import { WorkSection } from "@/features/student/career/work-section";
import { FilterChip } from "@/features/student/components/filter-panel";
import { jobsBeside, studiesOf, type Study } from "@/lib/career/careerRecords";
import { entryErrors, isBlank, kindOf, type EntryKind, type EntryRow } from "@/lib/career/quickResume";
import type { CareerListsState } from "./use-career-lists";

export type EntryTab = "employment" | "education" | "more";
/** An entry the server refused: which box, and why. */
export interface Refusal { section: string; entry: number; field: string; message: string }
export interface EntryTabsHandle {
  /** Opens what cannot be true and says which tab it is on. */
  wrong: () => EntryTab | null;
  /** Opens the entry the server refused. */
  refuse: (refusal: Refusal) => { tab: EntryTab; name: string };
  /** Opens the entry an answer belongs to, at its box. */
  open: (tab: EntryTab, key: string) => void;
}
const KINDS: EntryKind[] = ["job", "internship", "project"];
const WHAT = { job: "Job", internship: "Internship", project: "Project", study: "Education" };
export const MAX_TEAM = 100_000;
const NUMBER = new Intl.NumberFormat("en-IN");
/** The answers whose box has another name in an entry. */
const BOXES: Record<string, string> = {
  company_name: "company", employment_start: "start_date", employment_end: "end_date", currently_employed: "is_current", starting_year: "start_date", passing_year: "end_date",
};
/** Said of the work or the studies as a whole, so no entry holds them. */
const WHOLE = ["work_status", "experience_years", "experience_months", "team_size_managed", "highest_qualification"];

/** How many answers each tab still needs, as it is being typed. `left`: what the saved profile lacks. */
export function neededOn(career: CareerListsState, never: boolean, left: { employment: number; education: number }) {
  const jobs = ((career.content.experience ?? []) as unknown as EntryRow[]).filter((row) => kindOf(row) === "job" && !isBlank(row));
  const latest = latestJob(jobs);
  const top = studiesOf((career.content.education ?? []) as unknown as EntryRow[], career.records?.education ?? [], []).asked[0];
  return {
    employment: jobs.length ? Object.keys(entryErrors("job", jobs[latest], jobsBeside(jobs, career.records?.jobs ?? [])[latest])).length
      : never ? Number(!career.noJobYet) : Math.min(1, left.employment),
    education: top ? Object.keys(studyErrors(top)).length : Math.min(1, left.education),
  };
}

export function EntryTabs({ career, tab, at, never, handleRef, onUnread }: {
  career: CareerListsState;
  tab: EntryTab | null;
  /** The answer they came to fill, or the part of "More". */
  at?: string | null;
  /** They were never asked whether they have worked. */
  never: boolean;
  handleRef: RefObject<EntryTabsHandle | null>;
  /** Whether a salary is typed that cannot be read: it is not in their answers yet. */
  onUnread: (unread: boolean) => void;
}) {
  const work = useWork(career);
  const studies = useStudies(career);
  const all = [...studies.asked, ...studies.others];
  const jobs = work.rows("job");
  const latest = latestJob(jobs);
  const within = !at || WHOLE.includes(at) ? null : tab;
  const [entry, setEntry] = useState<OpenEntry>(within === "employment" ? { kind: "job", index: latest } : null);
  const [study, setStudy] = useState<number | null>(within === "education" && all.length ? 0 : null);
  const [more, setMore] = useState<{ section: MorePart; index?: number } | null>(within === "more" ? { section: at as MorePart } : null);
  const [box, setBox] = useState<{ key: string } | null>(at && tab !== "more" ? { key: BOXES[at] ?? at } : null);
  /** Said on its box until that entry is changed. */
  const [refused, setRefused] = useState<{ row: unknown; field: string; message: string } | null>(null);
  const place = useRef<HTMLDivElement>(null);
  const unread = jobs.some((_, index) => work.typedPay(index));

  useEffect(() => { onUnread(unread); }, [unread, onUnread]);

  useEffect(() => { if (box && place.current) focusField(box.key, place.current); }, [box]);

  const refusalOf = (row: unknown): Record<string, string> => (refused && refused.row === row ? { [refused.field]: refused.message } : {});
  useEffect(() => {
    const sectionOf = (kind: EntryKind) => (kind === "project" ? "projects" : "experience");
    handleRef.current = {
      wrong: () => {
        for (const kind of KINDS) {
          const index = work.rows(kind).findIndex((row, i) => Object.keys(work.mistakes(kind, i)).length > 0 && ((kind === "job" && work.typedPay(i)) || !career.wasSaid(sectionOf(kind), row)));
          if (index >= 0) { setEntry({ kind, index }); setBox({ key: Object.keys(work.mistakes(kind, index))[0] }); return "employment"; }
        }
        const index = all.findIndex((each) => Object.keys(studyMistakes(each)).length > 0 && !career.wasSaid("education", each.row));
        if (index >= 0) { setStudy(index); setBox({ key: Object.keys(studyMistakes(all[index]))[0] }); return "education"; }
        for (const section of ["certifications", "languages", "other_sections"] as const) {
          const row = ((career.content[section] ?? []) as unknown as EntryRow[]).findIndex((each) => Object.keys(moreRowErrors(section, each)).length > 0 && !career.wasSaid(section, each));
          if (row >= 0) { setMore({ section, index: row }); return "more"; }
        }
        for (const section of ["achievements", "interests"] as const) {
          if (moreErrors({ [section]: career.content[section] }).length) { setMore({ section }); return "more"; }
        }
        return null;
      },
      refuse: ({ section, entry: index, field, message }) => {
        const row = (career.content[section as "experience"] as unknown as EntryRow[] | undefined)?.[index];
        setRefused({ row, field, message });
        if (section === "certifications") {
          setMore({ section, index });
          return { tab: "more", name: String(row?.name || `Certification ${index + 1}`) };
        }
        setBox({ key: field });
        const named = (type: EntryKind | "study", at: number, said: unknown) => [`${WHAT[type]} ${at + 1}`, said].filter(Boolean).join(", ");
        if (section === "education") {
          const at = all.findIndex((each) => each.row === row);
          setStudy(at);
          return { tab: "education", name: named("study", at, row?.institution) };
        }
        const found = section === "projects" ? { kind: "project" as const, index } : work.find(index);
        setEntry(found);
        return { tab: "employment", name: named(found.kind, found.index, found.kind === "project" ? row?.name : row?.company) };
      },
      open: (to, key) => {
        if (!WHOLE.includes(key)) {
          if (to === "employment") setEntry({ kind: "job", index: latest });
          else if (all.length) setStudy(0);
        }
        setBox({ key: BOXES[key] ?? key });
      },
    };
  });

  if (!tab) return null;
  // What their profile says is about the latest job and the highest study: those say what they still need.
  const errorsOf = (kind: EntryKind, index: number) => ({
    ...(kind === "job" && index === latest && jobs[index] && !isBlank(jobs[index]) ? entryErrors(kind, jobs[index], work.jobs[index]) : {}),
    ...refusalOf(work.rows(kind)[index]),
  });
  const studyLacks = (each: Study) => ({ ...(each === all[0] && !isBlank(each.row) ? studyErrors(each) : {}), ...refusalOf(each.row) });
  const certificate = career.content.certifications?.some((row) => row === refused?.row) ? { certifications: refused?.message } : undefined;
  return (
    <div ref={place}>
      {tab === "more" ? <MoreSections content={career.content} patch={(values) => career.patch(values)} openAt={more} errors={certificate} />
        : tab === "education" ? <StudySection title="Education" more studies={studies} open={study} setOpen={setStudy} errorsOf={studyLacks} />
          : KINDS.map((kind) => (
            <div key={kind} className={`space-y-4 ${kind === "job" ? "" : "mt-5 border-t border-[#E7E0D4] pt-4"}`}>
              <WorkSection kind={kind} work={work} open={entry} setOpen={setEntry} errorsOf={errorsOf} lastOne />
              {kind === "job" && never && !jobs.length && (
                <div className="space-y-2">
                  <FilterChip label="I have not had a job yet" chosen={career.noJobYet} onPress={() => career.setNoJobYet(!career.noJobYet)} />
                  {career.noJobYet && <Hint>We will save you as a fresher. You can add a job at any time.</Hint>}
                </div>
              )}
              {kind === "job" && (
                <TextBox label="Largest team managed" name="team_size_managed" optional inputMode="numeric" maxLength={6} placeholder="e.g. 12" value={career.teamSize === null ? "" : String(career.teamSize)}
                  error={(career.teamSize ?? 0) > MAX_TEAM ? `Enter a number up to ${NUMBER.format(MAX_TEAM)}.` : undefined}
                  onChange={(typed) => { const digits = typed.replace(/\D/g, ""); career.setTeamSize(digits ? Number(digits) : null); }} />
              )}
            </div>
          ))}
    </div>
  );
}
