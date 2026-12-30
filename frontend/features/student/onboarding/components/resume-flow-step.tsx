"use client";

/**
 * The five quick screens and "Check your details". One draft is open for all of
 * them: two would race on their last save. Every answer is saved to it as it is
 * typed, with the screen it was typed on, so any device opens where they
 * stopped. The app's `ResumeFlowScreen.tsx` has the same rules.
 */
import { useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";

import type { StructuredResume } from "@/components/resume/structured-resume";
import { useLazyGetCareerProfileQuery, useSaveCareerProfileMutation } from "@/features/student/profile/career-api";
import { getApiErrorCode } from "@/lib/api/error-message";
import type { CareerRecords } from "@/lib/career/careerRecords";
import { showErrorFeedback } from "@/lib/feedback/success-feedback";
import { useLazyGetResumeVersionQuery } from "@/store/student";
import { useApproveResumeMutation, useLazyGetOnboardingStateQuery, type OnboardingState } from "@/store/student/onboarding.api";
import { useKeepBuilderDraftMutation, useOpenResumeInDraftMutation } from "@/store/student/resume-builder.api";
import { CheckDetails, type ResumeSource } from "../check/check-details";
import { AboutStep } from "../quick/about-step";
import { CareerStep, type WorkStatus } from "../quick/career-step";
import { SkillsStep } from "../quick/skills-step";
import { StudyStep } from "../quick/study-step";
import { WorkStep } from "../quick/work-step";
import { serverSaid } from "../server-said";
import { useBrowserBack } from "../use-browser-back";
import { useResumeDraft } from "../use-resume-draft";
import { PillButton } from "./ui";

const ANSWER_NOT_SAVED = "Your answer could not be saved. Check your connection and try again.";

interface Answer { label: string; onPress: () => void; loading?: boolean }
/** A question or a problem that takes the whole page. The first answer is the filled button. */
function Ask({ title, words, answers, busy = false }: { title: string; words: string; answers: Answer[]; busy?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [title]);
  return (
    <section className="mx-auto flex w-full max-w-[560px] flex-col gap-4 py-10 sm:py-16">
      <h1 ref={heading} tabIndex={-1} className="text-[26px] font-semibold leading-8 tracking-[-0.02em] text-[#0A1931] outline-none">{title}</h1>
      <p className="text-[15px] leading-[22px] text-[#5F6B80]">{words}</p>
      <div className="mt-2 flex flex-col gap-3">
        {answers.map(({ label, onPress, loading }, index) => (
          <PillButton key={label} size="compact" variant={index ? "outline" : "primary"} onClick={onPress} disabled={busy} isLoading={loading}>{label}</PillButton>
        ))}
      </div>
    </section>
  );
}
const Opening = () => (
  <div role="status" className="grid min-h-[50vh] place-items-center">
    <Loader2 size={32} aria-hidden="true" className="animate-spin text-[#5F4DB2]" />
    <span className="sr-only">Opening your answers</span>
  </div>
);

export interface ResumeFlowStepProps {
  start: "quick" | "check";
  /** The resume to open on "Check your details", when the draft has yet to use it. */
  versionId?: string;
  /** The server's last answer about this student. */
  state: OnboardingState | null;
  onBack: () => void;
  /** The five questions are on the page, or the check that follows them. */
  onPart: (part: "quick" | "check") => void;
  /** The draft holds that resume now. */
  onOpened: () => void;
  /** The five are finished: it takes the place of any file chosen before. */
  onBuilt: () => void;
  /** They checked their details and said they are right. */
  onChecked: (state: OnboardingState) => void;
  /** A file used as it is: there was nothing to check. */
  onApproved: (state: OnboardingState) => void;
}

/** Opens the draft on the right resume first, and asks when that is theirs to say. */
export function ResumeFlowStep(props: Readonly<ResumeFlowStepProps>) {
  const { versionId, onBack, onOpened, onApproved } = props;
  const [openFile] = useOpenResumeInDraftMutation();
  const [readVersion] = useLazyGetResumeVersionQuery();
  const [keepDraft] = useKeepBuilderDraftMutation();
  const [approve] = useApproveResumeMutation();
  const [at, setAt] = useState<"opening" | "which" | "unreadable" | "lost" | "draft">(props.start === "check" && versionId ? "opening" : "draft");
  const [start, setStart] = useState(props.start);
  const [source, setSource] = useState<ResumeSource>("unknown");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const open = useCallback(async (replace = false) => {
    if (!versionId) return;
    setAt("opening");
    try {
      const [{ readable }, details] = await Promise.all([
        openFile({ resume_version_id: versionId, ...(replace ? { replace } : {}), __suppressSuccessFeedback: true }).unwrap(),
        // The name on the file is not theirs: they are told here, and the third time staff look.
        readVersion(versionId).unwrap().catch(() => null),
      ]);
      setNotice(details?.resumeNameNotice ?? null);
      // Pasted text has no file of its own, so it is always drawn in our layout.
      setSource(!details ? "unknown" : details.source === "UPLOAD" ? "file" : "typed");
      setAt(readable ? "draft" : "unreadable");
      if (readable) onOpened();
    } catch (error) {
      setAt(getApiErrorCode(error) === "draft_has_answers" ? "which" : "lost");
    }
  }, [versionId, onOpened, openFile, readVersion]);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || at !== "opening") return;
    opened.current = true;
    void Promise.resolve().then(() => open());
  }, [at, open]);

  /** Runs one press, and says what went wrong with it. */
  const run = async (action: () => Promise<void>, notReached: string) => {
    setBusy(true);
    try { await action(); } catch (error) { showErrorFeedback(serverSaid(error, notReached)); } finally { setBusy(false); }
  };

  if (at === "opening") return <Opening />;
  if (at === "lost") return (
    <Ask title="Your resume could not be opened" words="Check your connection and try again. Your file is saved."
      answers={[{ label: "Try again", onPress: () => void open() }, { label: "Back", onPress: onBack }]} />
  );
  if (at === "which") return (
    <Ask title="Which one should we use?" words="You started typing your resume, and you also uploaded a file. We keep one of them." busy={busy}
      answers={[
        { label: "Use my file", onPress: () => void open(true) },
        { label: "Keep what I typed", loading: busy, onPress: () => void run(async () => {
          await keepDraft().unwrap();
          onOpened();
          setAt("draft");
        }, ANSWER_NOT_SAVED) },
      ]} />
  );
  if (at === "unreadable") return (
    <Ask title="Your file is saved" busy={busy}
      words="We could read it, but could not sort it into sections to show you here. You can use it exactly as it is, or build one with us instead."
      answers={[
        { label: "Use my file as it is", loading: busy, onPress: () => void run(async () => {
          onApproved(await approve({ resume_version_id: versionId, __suppressSuccessFeedback: true }).unwrap());
        }, "Your resume could not be sent. Check your connection and try again.") },
        { label: "Build one instead", onPress: () => { setSource("typed"); setStart("quick"); setAt("draft"); } },
        { label: "Choose another file", onPress: onBack },
      ]} />
  );
  return <DraftFlow {...props} start={start} source={source} notice={notice} />;
}

const isEmpty = (content: StructuredResume) =>
  !content.experience?.length && !content.projects?.length && !content.education?.length && !content.skills?.length;

function DraftFlow({ start, source, notice, state, onBack, onPart, onBuilt, onChecked, onApproved }: Readonly<ResumeFlowStepProps & { source: ResumeSource; notice: string | null }>): ReactNode {
  const builder = useResumeDraft();
  const { draft, round, getLatest, update, flush } = builder;
  const [readProfile] = useLazyGetCareerProfileQuery();
  const [saveProfile] = useSaveCareerProfileMutation();
  const [readState] = useLazyGetOnboardingStateQuery();
  const [keepDraft] = useKeepBuilderDraftMutation();
  /** Undefined until the profile has answered. */
  const [status, setStatus] = useState<WorkStatus | null>();
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<"quick" | "check" | null>(start === "quick" ? "quick" : null);
  const [from, setFrom] = useState(source);

  const readStatus = useCallback(async () => {
    setLost(false);
    try {
      const said = (await readProfile().unwrap()).details.work_status;
      setStatus(said === "FRESHER" || said === "EXPERIENCED" ? said : null);
    } catch { setLost(true); }
  }, [readProfile]);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void Promise.resolve().then(readStatus);
  }, [readStatus]);

  // What the draft was when it was opened decides the page, and typing never changes it.
  const [first, setFirst] = useState<{ round: number; view: "quick" | "check" | "as-it-is" } | null>(null);
  const ready = Boolean(draft) && !builder.recovery && !builder.loading;
  if (ready && draft && !chosen && first?.round !== round) {
    // Still in the five; or a file used as it is, which has no sections to check.
    setFirst({ round, view: draft.quick_step ? "quick" : !isEmpty(draft.content) ? "check" : state?.resume_state === "SAVED" ? "as-it-is" : "quick" });
  }
  const view = chosen ?? first?.view ?? null;
  const sayPart = useEffectEvent(onPart);
  useEffect(() => { if (view) sayPart(view === "quick" ? "quick" : "check"); }, [view]);

  // The last of the five stays on the page while the finished draft is being saved.
  const [last, setLast] = useState(1);
  if (draft?.quick_step && draft.quick_step !== last) setLast(draft.quick_step);
  const step = draft?.quick_step ?? last;
  const save = (values: Partial<StructuredResume>, records?: CareerRecords) => {
    const latest = getLatest();
    if (latest) update({ content: { ...latest.content, ...values }, quick_step: step, ...(records ? { records } : {}) });
  };
  // Started, from the first save on: a draft with no screen counts as finished.
  const entered = useRef(false);
  const outOfDate = Boolean(draft?.out_of_date);
  useEffect(() => {
    if (!ready || view !== "quick" || entered.current) return;
    entered.current = true;
    // They chose to type it, so a file uploaded since the last save is not what opens next time.
    if (outOfDate) void keepDraft().unwrap().catch(() => undefined);
    if (!getLatest()?.quick_step) update({ quick_step: 1 });
  }, [ready, view, outOfDate, keepDraft, getLatest, update]);

  const leave = () => {
    void flush().catch(() => undefined);
    onBack();
  };
  const go = (next: number) => {
    update({ quick_step: next });
    // A failure is said on the page, and what they typed is kept in this browser.
    void flush().catch(() => undefined);
  };
  const back = () => (step > 1 ? go(step - 1) : leave());
  useBrowserBack(() => {
    if (busy) return;
    if (view === "quick" && ready) back();
    else leave();
  });

  const saveStatus = async (next: WorkStatus) => {
    try {
      // The answers travel as one block, so the newest are read first.
      await flush();
      const { details } = await readProfile().unwrap();
      await saveProfile({ details: { ...details, work_status: next }, resume_version_id: null, complete: false }).unwrap();
      // The profile's change moved the draft on with it.
      await builder.reread();
      setStatus(next);
      return true;
    } catch (error) {
      showErrorFeedback(serverSaid(error, ANSWER_NOT_SAVED));
      return false;
    }
  };
  const finish = async () => {
    setBusy(true);
    update({ quick_step: null });
    try {
      await flush();
      onBuilt();
      setFrom("typed");
      setChosen("check");
    } catch (error) {
      // They are still on the last of the five.
      update({ quick_step: step });
      showErrorFeedback(serverSaid(error, "Your resume could not be saved. Check your connection and try again."));
    } finally { setBusy(false); }
  };

  if (builder.changedElsewhere) return (
    <Ask title="Your answers changed somewhere else" words={builder.failed ? builder.notLoaded : "Open the newer ones to go on. What you typed here since then is not kept."}
      busy={builder.loading} answers={[{ label: "Open the newer one", loading: builder.loading, onPress: () => void builder.openNewer() }]} />
  );
  if ((!builder.loading && !draft) || lost) return (
    <Ask title="Your answers could not be loaded" words="Check your connection and try again."
      answers={[
        { label: "Try again", onPress: () => { if (!draft) void builder.load(); if (status === undefined) void readStatus(); } },
        { label: "Back", onPress: onBack },
      ]} />
  );
  if (builder.loading || !draft || status === undefined) return <Opening />;
  if (builder.recovery) return (
    <Ask title="Some answers were not saved" words="You typed them in this browser, and they never reached your account."
      answers={[
        { label: "Use them", onPress: () => { builder.restore(); void flush().catch(() => undefined); } },
        { label: "Leave them out", onPress: builder.dismissRecovery },
      ]} />
  );
  if (view === null) return <Opening />;
  if (view === "as-it-is") return (
    <Ask title="Your file is your resume, as it is" words="We could not sort it into sections, so there is nothing to check here." busy={busy}
      answers={[
        { label: "Go on", loading: busy, onPress: () => {
          setBusy(true);
          void readState().unwrap().then(onApproved).catch((error: unknown) => {
            showErrorFeedback(serverSaid(error, "We could not go on. Check your connection and try again."));
          }).finally(() => setBusy(false));
        } },
        { label: "Build one instead", onPress: () => { setFrom("typed"); setChosen("quick"); } },
        { label: "Choose another file", onPress: onBack },
      ]} />
  );
  // Another draft in its place starts the page again, with what that one says.
  if (view === "check") return <CheckDetails key={round} builder={builder} state={state} source={from} nameNotice={notice} busy={busy} setBusy={setBusy} onBack={leave} onApproved={onChecked} />;

  const shared = { content: draft.content, records: draft.records, patch: save, onBack: back, notSaved: builder.status === "error" };
  const key = `${round}-${step}`;
  if (step === 1) return <AboutStep key={key} {...shared} onNext={() => go(2)} />;
  if (step === 2) return <CareerStep key={key} saved={status} onSave={saveStatus} onBack={back} notSaved={shared.notSaved} onNext={() => go(3)} />;
  if (step === 3) return <WorkStep key={key} {...shared} status={status} onStatus={saveStatus} onNext={() => go(4)} />;
  if (step === 4) return <StudyStep key={key} {...shared} onNext={() => go(5)} />;
  return <SkillsStep key={key} {...shared} busy={busy} onNext={() => void finish()} />;
}
