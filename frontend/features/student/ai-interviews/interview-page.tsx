"use client";

/** One invitation, from reading it to "your interview was sent". */
import { CalendarClock, CheckCircle2, CircleSlash } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { Skeleton } from "@/components/common/loading";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { MonogramTile, PillButton, StudentCard, StudentErrorState } from "@/features/student/components";
import { employerMonogram } from "@/features/student/formatters";
import { SetupActions, SetupLayout } from "@/features/student/interview/setup-layout";
import { StudentPage } from "@/features/student/shell";
import { getApiErrorCode, getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import {
  useDeclineAiInterviewMutation,
  useGetMyAiInterviewQuery,
  useStartAiInterviewMutation,
  type MyAiInterview,
} from "@/store/student/ai-interviews.api";

import { ConsentStep } from "./consent-step";
import { InterviewRoom } from "./interview-room";
import { company, facts, standing, type InterviewKind } from "./interview-words";

const LIST = "/student/ai-interviews";
const WORDS_CHANGED = "These words have changed since you opened this page. Please read and agree to them again.";

export function AiInterviewPage({ id }: { id: string }) {
  const router = useRouter();
  const mine = useGetMyAiInterviewQuery(id, { refetchOnMountOrArgChange: true });
  const [start] = useStartAiInterviewMutation();
  const [decline, declining] = useDeclineAiInterviewMutation();
  const [step, setStep] = useState<"overview" | "consent" | "room">("overview");
  const [chosen, setChosen] = useState<InterviewKind | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  // An answer being recorded cannot be given again, so the room is never taken away.
  const gone = step !== "room" && givesWay(mine);
  const interview = gone ? undefined : mine.data;

  if (!interview) {
    return (
      <StudentPage>
        {gone ? (
          <StudentErrorState title="This interview could not be opened" error={mine.error}
            fallback="It may no longer be available." onRetry={() => void mine.refetch()} />
        ) : (
          <div role="status" aria-label="Loading your invitation" className="mx-auto w-full max-w-[1000px]">
            <StudentCard className="!p-7">
              <Skeleton width="55%" height={28} radius={8} />
              <Skeleton className="mt-5" width="90%" height={15} radius={6} />
              <Skeleton className="mt-3" width="80%" height={15} radius={6} />
            </StudentCard>
          </div>
        )}
      </StudentPage>
    );
  }

  const who = company(interview);
  const now = standing(interview);
  const resuming = now.next === "continue";
  const kind = interview.kind ?? chosen ?? interview.offered_kind;
  const consent = interview.consents.find((one) => one.kind === kind);

  const open = async (): Promise<MyAiInterview | null> => {
    if (resuming) return interview;
    setError(null);
    try {
      return await start({ id, kind, consent_version: consent?.version ?? "" }).unwrap();
    } catch (cause) {
      const code = getApiErrorCode(cause);
      if (code === "ai_interview_consent_changed") {
        setNotice(WORDS_CHANGED);
        setStep("consent");
        void mine.refetch();
      } else if (code === "ai_interview_not_open") {
        setStep("overview");
        void mine.refetch();
      } else {
        setError(getApiErrorMessage(cause, "The interview could not be started. Check your connection and try again."));
      }
      return null;
    }
  };

  const answerInAudio = () => {
    setChosen("AUDIO");
    setNotice(null);
    setError(null);
    setStep("consent");
  };

  // The room stays until it says it is over, whatever this page reads again.
  if (step === "room") {
    return (
      <InterviewRoom
        interview={interview}
        kind={kind}
        error={error}
        onStart={open}
        onUseAudio={kind === "VIDEO" && !resuming ? answerInAudio : undefined}
        onBack={() => {
          setStep("overview");
          void mine.refetch();
        }}
        onOver={() => {
          setStep("overview");
          void mine.refetch();
        }}
      />
    );
  }

  if (step === "consent" && now.next === "answer" && consent) {
    return (
      <StudentPage>
        <ConsentStep
          key={consent.version}
          consent={consent}
          company={who}
          canChooseAudio={kind === "VIDEO"}
          notice={notice}
          onAgree={() => {
            setNotice(null);
            setStep("room");
          }}
          onChooseAudio={answerInAudio}
          onBack={() => {
            setChosen(null);
            setStep("overview");
          }}
        />
      </StudentPage>
    );
  }

  const answered = interview.questions.filter((question) => question.state === "STORED").length;
  if (!now.next) {
    const sent = now.tone === "success";
    const Icon = sent ? CheckCircle2 : CircleSlash;
    return (
      <StudentPage>
        <StudentCard className="mx-auto flex w-full max-w-[620px] flex-col items-center !px-6 !py-12 text-center sm:!px-12">
          <Icon size={44} aria-hidden="true" className={sent ? "text-[#1F6B45]" : "text-[#5F6B80]"} />
          <h1 className="mt-5 text-balance text-[24px] font-semibold leading-[31px] tracking-tight text-[#0A1931]">{now.title}</h1>
          {interview.job_title && <p className="mt-1.5 text-[15px] leading-[22px] text-[#5F6B80]">{interview.job_title}</p>}
          <p className="mt-4 max-w-[46ch] text-[15px] leading-[23px] text-[#3A4761]">{now.body}</p>
          {sent && answered < interview.questions_total && (
            <p className="mt-3 text-[14px] leading-5 text-[#3A4761]">You answered {answered} of {interview.questions_total} questions.</p>
          )}
          <PillButton className="mt-7 !px-7 !py-3" onClick={() => router.push(sent ? "/student/board" : LIST)}>
            {sent ? "See my applications" : "Back to AI Interviews"}
          </PillButton>
        </StudentCard>
      </StudentPage>
    );
  }

  return (
    <StudentPage>
      <SetupLayout video={kind === "VIDEO"} onBack={() => router.push(LIST)}>
        <div>
          <Heading interview={interview}>
            {resuming ? `Continue your interview with ${who}` : `${who} invites you to an AI Interview`}
          </Heading>
          <ul className="mt-6 max-w-[64ch] space-y-3 text-[15px] leading-[23px] text-[#3A4761]">
            {facts(interview, kind).map((line) => (
              <li key={line} className="flex items-start gap-3">
                <span aria-hidden className="mt-[9px] size-1.5 shrink-0 rounded-full bg-[#5F4DB2]" />
                {line}
              </li>
            ))}
          </ul>
        </div>
        <SetupActions sticky>
          <h2 className="flex items-start gap-2 text-base font-semibold leading-6">
            <CalendarClock size={20} className="mt-0.5 shrink-0 text-[#5F4DB2]" aria-hidden /> {now.body}
          </h2>
          <p className="mt-2 text-sm leading-[21px] text-[#3A4761]">
            {resuming
              ? `${answered} of ${interview.questions_total} questions answered. You go on with the next one.`
              : "It is free for you. You can take it whenever it suits you until then."}
          </p>
          <PillButton className="mt-5 w-full !py-3" onClick={() => setStep(resuming ? "room" : "consent")}>
            {resuming ? "Continue interview" : "Get ready"}
          </PillButton>
          {!resuming && (
            <PillButton variant="tertiary" className="mt-2 w-full" onClick={() => setAsking(true)}>Decline invitation</PillButton>
          )}
        </SetupActions>
      </SetupLayout>
      <ConfirmModal
        open={asking}
        variant="student"
        icon={<CircleSlash size={19} />}
        title="Decline this interview?"
        description={`${who} will be told. Your application stays with them, but they may choose someone who took the interview. You cannot undo this.`}
        confirmLabel="Decline"
        cancelLabel="Keep invitation"
        confirmLoading={declining.isLoading}
        onConfirm={() => {
          void decline(id).unwrap().catch(() => mine.refetch()).then(() => setAsking(false));
        }}
        onClose={() => setAsking(false)}
      />
    </StudentPage>
  );
}

function Heading({ interview, children }: { interview: MyAiInterview; children: ReactNode }) {
  return (
    <div className="flex items-start gap-4">
      <MonogramTile size={52} logoUrl={interview.employer_logo_url}>{employerMonogram(interview.employer_name)}</MonogramTile>
      <div className="min-w-0">
        <h1 id="setup-title" className="text-balance text-2xl font-semibold leading-[31px] tracking-tight">{children}</h1>
        {interview.job_title && <p className="mt-1 text-[15px] leading-[22px] text-[#5F6B80]">For {interview.job_title}</p>}
      </div>
    </div>
  );
}
