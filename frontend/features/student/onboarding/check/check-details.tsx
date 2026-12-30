"use client";

/**
 * "Check your details": everything a resume says, open to edit, for an upload
 * and a quick build alike. Pressing the button is the student approving it;
 * nothing is scored before that. What is missing is marked and never stops
 * them: only a resume with no name does.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";

import { usePinnedBar } from "@/components/assistant/pinned-bar";
import type { StructuredResume } from "@/components/resume/structured-resume";
import { BadgeListField } from "@/features/student/career/badge-list-field";
import { smooth } from "@/features/student/career/entry-parts";
import { ListSection, WrittenSection } from "@/features/student/career/more-sections";
import { StudySection } from "@/features/student/career/study-section";
import { useStudies, useWork, type OpenEntry } from "@/features/student/career/use-entries";
import { WorkSection } from "@/features/student/career/work-section";
import { ResumeNameNotice } from "@/features/student/components/resume-name-notice";
import { useGetCareerFieldsQuery, type CareerDetails } from "@/features/student/profile/career-api";
import { getApiErrorCode } from "@/lib/api/error-message";
import type { CareerRecords } from "@/lib/career/careerRecords";
import type { EntryKind, EntryRow } from "@/lib/career/quickResume";
import { showErrorFeedback } from "@/lib/feedback/success-feedback";
import { focusFormError } from "@/lib/ui/focus-form-error";
import { useApproveResumeMutation, useLazyGetOnboardingStateQuery, type OnboardingState } from "@/store/student/onboarding.api";
import { StepTop } from "../components/step-top";
import { PillButton } from "../components/ui";
import { fullNameProblem } from "../quick/about-step";
import { serverSaid } from "../server-said";
import type { ResumeDraft } from "../use-resume-draft";
import { AboutYou } from "./about-you";
import { FewMoreDetails } from "./few-more-details";
import { sortMissing, type Part } from "./still-needed";

/** Where the draft came from, for the line that says what employers will get. */
export type ResumeSource = "file" | "typed" | "unknown";

const PARTS: ReadonlyArray<readonly [Part, string]> = [
  ["about", "About you"], ["jobs", "Jobs"], ["internships", "Internships"], ["projects", "Projects"], ["education", "Education"], ["skills", "Skills"],
  ["certifications", "Certifications"], ["languages", "Languages"], ["more", "Achievements and more"],
];
const idOf = (part: Part) => `check-${part}`;
const HEADING = "text-[18px] font-semibold leading-[25px] text-[#0A1931]";
const HINT = "text-[13px] leading-[19px] text-[#5F6B80]";

const employersGet = (source: ResumeSource, changed: boolean) =>
  source === "typed" ? "Employers get a resume made from these details, in our layout."
    : changed ? "You changed something, so employers get a new resume made from these details, in our layout, and not your file."
      : source === "file" ? "Your file stays your resume, exactly as it is."
        : "What you change here goes into a new resume in our layout. A file you leave unchanged stays as it is.";

function PartOf({ part, children }: { part: Part; children: ReactNode }) {
  return <div id={idOf(part)} className="flex min-w-0 scroll-mt-20 flex-col gap-4 border-t border-[#E7E0D4] pt-5">{children}</div>;
}

export function CheckDetails({ builder, state, source, nameNotice, busy, setBusy, onBack, onApproved }: Readonly<{
  /** Its draft has been read. */
  builder: ResumeDraft;
  state: OnboardingState | null;
  source: ResumeSource;
  nameNotice: string | null;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onBack: () => void;
  onApproved: (state: OnboardingState) => void;
}>) {
  const { draft, getLatest, update, flush } = builder;
  const [approve] = useApproveResumeMutation();
  const [readState] = useLazyGetOnboardingStateQuery();
  const { data: fields } = useGetCareerFieldsQuery();
  const [missing, setMissing] = useState(state?.missing_fields ?? []);
  const [details, setDetails] = useState<CareerDetails>({});
  const [tried, setTried] = useState(false);
  // One entry open on the whole page: a job, or a course.
  const [entry, setEntry] = useState<OpenEntry>(null);
  const [study, setStudy] = useState<number | null>(null);
  const openWork = (next: OpenEntry) => { setStudy(null); setEntry(next); };
  const openStudy = (next: number | null) => { setEntry(null); setStudy(next); };
  const page = useRef<HTMLDivElement>(null);
  const pinnedBar = usePinnedBar();

  const content = (draft?.content ?? {}) as StructuredResume;
  const patch = (values: Partial<StructuredResume>, records?: CareerRecords) => {
    const latest = getLatest();
    if (latest) update({ content: { ...latest.content, ...values }, ...(records ? { records } : {}) });
  };
  const work = useWork({ content, records: draft?.records, patch });
  const studies = useStudies({ content, records: draft?.records, patch });

  // What is still missing changes with every save. A failure leaves the last answer.
  const savedAt = draft?.updated_at;
  useEffect(() => {
    let here = true;
    readState(true).unwrap().then((next) => { if (here) setMissing(next.missing_fields); }, () => undefined);
    return () => { here = false; };
  }, [savedAt, readState]);
  useEffect(() => { window.scrollTo(0, 0); }, []);

  const { inPart, atEnd } = sortMissing(missing);
  // Once asked for, a detail stays on the page while they answer it.
  const asked = (fields ?? []).filter(({ key }) => key in details || atEnd.has(key));
  const problem = fullNameProblem(content.full_name ?? "");

  const onward = async () => {
    // Leaving a box may still add what was typed in it.
    (document.activeElement as HTMLElement | null)?.blur();
    if (problem) { setTried(true); focusFormError(page.current); return; }
    // Typed, and never sent as another number.
    const unread = work.rows("job").findIndex((_, index) => work.typedPay(index));
    if (unread >= 0) { openWork({ kind: "job", index: unread }); focusFormError(page.current); return; }
    const answered = Object.fromEntries(Object.entries(details).filter(([, value]) => value !== "" && value !== null && value !== undefined)) as CareerDetails;
    setBusy(true);
    try {
      await flush();
      onApproved(await approve({
        expected_updated_at: getLatest()?.updated_at,
        ...(Object.keys(answered).length ? { details: answered } : {}),
        __suppressSuccessFeedback: true,
      }).unwrap());
    } catch (error) {
      if (getApiErrorCode(error) === "draft_changed") builder.markChangedElsewhere(error);
      else showErrorFeedback(serverSaid(error, "Your resume could not be sent. Check your connection and try again. Nothing you typed is lost."));
    } finally { setBusy(false); }
  };

  const needed = (part: Part) => {
    const labels = inPart(part);
    return labels ? <p className="rounded-xl bg-[#F7EFD6] px-3 py-2 text-[13px] font-medium leading-[19px] text-[#7A5C0E]">{`Still needed: ${labels}`}</p> : null;
  };
  const workPart = (kind: EntryKind, part: Part) => <PartOf part={part}><WorkSection kind={kind} work={work} open={entry} setOpen={openWork} needed={needed(part)} /></PartOf>;
  const list = (section: "certifications" | "languages" | "other_sections") => (
    <ListSection section={section} items={(content[section] ?? []) as unknown as EntryRow[]} onChange={(next) => patch({ [section]: next } as unknown as Partial<StructuredResume>)} />
  );

  return (
    // By the room this page has, not the screen: beside "Your path" there is none for a second list.
    <div className="@container"><div className="mx-auto w-full max-w-[1000px] @4xl:grid @4xl:grid-cols-[180px_minmax(0,760px)] @4xl:gap-10">
      <nav aria-label="On this page" className="sticky top-20 hidden self-start @4xl:block">
        <ul className="flex list-none flex-col gap-0.5 p-0">
          {PARTS.map(([part, title]) => (
            <li key={part}>
              <button type="button" onClick={() => document.getElementById(idOf(part))?.scrollIntoView({ block: "start", behavior: smooth() })}
                className="min-h-9 w-full cursor-pointer rounded-lg px-3 py-1.5 text-left text-[14px] font-medium leading-5 text-[#3A4761] transition-colors hover:bg-[#F1EAF7] hover:text-[#5F4DB2] focus-visible:outline-2 focus-visible:outline-[#5F4DB2] motion-reduce:transition-none">
                {title}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="flex min-w-0 flex-col gap-5">
        <StepTop title="Check your details" onBack={onBack} busy={busy} />
        <div>
          <p className="text-[15px] leading-[22px] text-[#3A4761]">This is what your resume says. Change anything that is not right.</p>
          <ResumeNameNotice message={nameNotice} />
        </div>
        {/* Nothing can be typed while it is being sent: it would not be in what they approve. */}
        <div ref={page} inert={busy} className="flex flex-col gap-6">
          <PartOf part="about">
            <h2 className={HEADING}>About you</h2>
            {needed("about")}
            <AboutYou content={content} patch={patch} nameError={tried ? problem : undefined} />
          </PartOf>
          {workPart("job", "jobs")}
          {workPart("internship", "internships")}
          {workPart("project", "projects")}
          <PartOf part="education"><StudySection title="Education" more studies={studies} open={study} setOpen={openStudy} needed={needed("education")} /></PartOf>
          <PartOf part="skills">
            <h2 className={HEADING}>Skills</h2>
            <BadgeListField label="Your skills, separated by commas" singular="skill" plural="skills" value={content.skills ?? []} suggest maxItems={150} maxLength={300} onChange={(skills) => patch({ skills })} />
          </PartOf>
          <PartOf part="certifications">{list("certifications")}</PartOf>
          <PartOf part="languages">{list("languages")}</PartOf>
          <PartOf part="more">
            <WrittenSection what="achievements" content={content} patch={patch} />
            <WrittenSection what="interests" content={content} patch={patch} />
            {list("other_sections")}
          </PartOf>
          {asked.length > 0 && (
            <section aria-labelledby="check-few-more" className="flex flex-col gap-4 border-t border-[#E7E0D4] pt-5">
              <div className="flex flex-col gap-1">
                <h2 id="check-few-more" className={HEADING}>A few more details</h2>
                <p className={HINT}>These are for your profile, not your resume. You can finish these later.</p>
              </div>
              <FewMoreDetails fields={asked} details={details} onChange={(values) => setDetails((before) => ({ ...before, ...values }))} />
            </section>
          )}
        </div>
        <div ref={pinnedBar} data-pinned-bar className="sticky bottom-0 z-20 flex flex-col gap-2.5 border-t border-[#E7E0D4] bg-[#FFFCF7]/95 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))] backdrop-blur sm:flex-row sm:items-center sm:gap-5">
          <div role="status" className="min-w-0 flex-1 flex flex-col gap-1">
            {tried && problem && <p className="text-[13px] font-medium leading-[19px] text-[#993A22]">{problem}</p>}
            {builder.status === "error" && <p className={HINT}>Not saved yet. Your changes are kept in this browser.</p>}
            <p className={HINT}>{employersGet(source, builder.hasChanges())}</p>
          </div>
          <PillButton size="compact" isLoading={busy} onMouseDown={(event) => event.preventDefault()} onClick={() => void onward()} className="shrink-0">This is right, continue</PillButton>
        </div>
      </div>
    </div></div>
  );
}
