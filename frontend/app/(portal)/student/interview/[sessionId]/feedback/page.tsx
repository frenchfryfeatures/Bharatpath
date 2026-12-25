"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  BriefcaseBusiness,
  Check,
  House,
  Lightbulb,
  LoaderCircle,
} from "lucide-react";

import { StudentErrorState } from "@/features/student/components";
import { Skeleton } from "@/components/common/loading";
import { StudentPage } from "@/features/student/shell";
import { OnCameraReport } from "./on-camera";
import { givesWay } from "@/lib/api/error-message";
import { Practice } from "./practice";
import { useGetInterviewReportQuery, type AnswerCoach, type InterviewReport } from "@/store/student/learning.api";

const LEVEL_LABELS = {
  STRONG: "Strength",
  DEVELOPING: "Developing",
  FOCUS_AREA: "Focus area",
} as const;

const LEVEL_STYLES = {
  STRONG: "bg-[#E6F1EA] text-[#1F6B45]",
  DEVELOPING: "bg-[#F7EFD6] text-[#7A5C0E]",
  FOCUS_AREA: "bg-[#F9E2DA] text-[#8A3E2A]",
} as const;

export default function InterviewFeedbackPage() {
  const id = useParams<{ sessionId: string }>().sessionId;
  const router = useRouter();
  // Poll only while the report is still being written, every 15 seconds; a
  // READY or FAILED report never changes, so it is never asked for again. The
  // camera's part of a video interview has its own status and may come later.
  const [settled, setSettled] = useState(false);
  const report = useGetInterviewReportQuery(id, {
    pollingInterval: settled ? 0 : 15_000,
    skipPollingIfUnfocused: true,
  });
  const reportStatus = report.data?.status;
  const cameraPending = report.data?.on_camera?.status === "PENDING";
  if (!settled && !cameraPending && (reportStatus === "READY" || reportStatus === "FAILED")) {
    setSettled(true);
  }

  const [practice, setPractice] = useState<string | null>(null);
  const data = report.data;
  const coaching = data?.coaching;
  const dimensionsByCode = new Map(
    data?.dimensions.map((dimension) => [dimension.code, dimension]) ?? [],
  );
  const focusLabels =
    data?.focus_areas
      .map((code) => dimensionsByCode.get(code)?.label)
      .filter((label): label is string => Boolean(label)) ?? [];

  return (
    <StudentPage>
      <main className="w-full pb-8">
        <button
          type="button"
          onClick={() => router.push("/student/interview")}
          className="mb-5 inline-flex items-center gap-2 text-[13px] font-semibold text-[#3A4761] transition-colors hover:text-[#5F4DB2]"
        >
          <span className="grid h-9 w-9 place-items-center rounded-full border border-[#E7E0D4] bg-white shadow-sm">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </span>
          Interview feedback
        </button>

        {report.isLoading ? (
          <FeedbackLoading />
        ) : givesWay(report) ? (
          <StudentErrorState
            error={report.error}
            title="Interview feedback could not be loaded"
            fallback="We could not load this report."
            onRetry={() => void report.refetch()}
          />
        ) : data?.status === "PENDING" ? (
          <FeedbackPending />
        ) : data?.status === "FAILED" ? (
          <>
            <FeedbackFailed reason={data.failure_reason} />
            {data.on_camera && <OnCameraReport camera={data.on_camera} />}
          </>
        ) : data?.status === "READY" ? (
          <>
            <section className="overflow-hidden rounded-2xl bg-[#604BB5] px-6 py-7 text-white shadow-[0_12px_35px_rgba(67,49,143,0.18)] sm:px-8 sm:py-8">
              <div className="flex items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-[#604BB5]">
                  <Check className="h-5 w-5 stroke-[3]" aria-hidden="true" />
                </span>
                <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  Your practice feedback
                </h1>
              </div>
              <p className="mt-2 max-w-xl text-[14px] leading-6 text-white/80">
                {data.questions.filter(q => q.spoken).length} of {data.questions.length} answers assessed.{" "}
                Levels describe this interview only. They do not change your Bharatpath Score.
              </p>
              {coaching && <p className="mt-4 max-w-3xl leading-7">{coaching.summary}</p>}
            </section>
            {coaching && (
              <div className="mt-5 grid gap-4 md:grid-cols-2">
                <section className="space-y-3 rounded-2xl border border-[#E7E0D4] bg-white p-5 text-sm leading-6">
                  <SectionTitle>What stood out</SectionTitle>
                  {[...coaching.strengths, ...coaching.priorities].map((item, i) => (
                    <p key={i}>
                      <strong className={i < coaching.strengths.length ? "text-[#1F6B45]" : "text-[#8A3E2A]"}>
                        {i < coaching.strengths.length ? "Keep doing" : "Work on"}{" "}
                      </strong>
                      {item.observation}{" "}
                      {data.questions.filter(q => item.question_codes.includes(q.code)).map(q => (
                        <a key={q.code} href={"#answer-" + q.index} className="mr-2 font-semibold text-[#604BB5] underline">Q{q.index + 1}</a>
                      ))}
                    </p>
                  ))}
                </section>
                <section className="rounded-2xl bg-[#F1EEFB] p-5">
                  <SectionTitle>Your practice plan</SectionTitle>
                  <ol className="mt-3 list-decimal space-y-3 pl-5 text-sm leading-6 marker:font-bold marker:text-[#604BB5]">
                    {coaching.practice_plan.map((step, i) => <li key={i}>{step}</li>)}
                  </ol>
                </section>
              </div>
            )}

            {data.on_camera && <OnCameraReport camera={data.on_camera} />}

            <div className="mt-6 grid items-start gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
              <aside className="space-y-5">
                <section>
                  <SectionTitle>Feedback areas</SectionTitle>
                  <div className="mt-3 divide-y divide-[#EEE8DC] rounded-2xl border border-[#E7E0D4] bg-white px-5 shadow-[0_4px_20px_rgba(10,25,49,0.04)]">
                    {data.dimensions.map((dimension) => (
                      <div key={dimension.code} className="py-4">
                        <div className="flex items-start justify-between gap-3">
                          <h2 className="text-[14px] font-semibold text-[#0A1931]">
                            {dimension.label}
                          </h2>
                          <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${LEVEL_STYLES[dimension.level]}`}>
                            {LEVEL_LABELS[dimension.level]}
                          </span>
                        </div>
                        <p className="mt-2 text-[12px] leading-5 text-[#5F6B80]">
                          {coaching?.dimensions[dimension.code]?.observation ?? dimension.what_good_looks_like}
                          {data.questions.filter(q => coaching?.dimensions[dimension.code]?.question_codes.includes(q.code)).map(q => (
                            <a key={q.code} href={"#answer-" + q.index} className="ml-2 font-semibold text-[#604BB5] underline">Q{q.index + 1}</a>
                          ))}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>

                {!coaching && <section className="rounded-2xl bg-[#F1EEFB] p-5">
                  <div className="flex items-center gap-2 text-[#0A1931]">
                    <Lightbulb className="h-5 w-5 text-[#604BB5]" aria-hidden="true" />
                    <h2 className="text-[15px] font-semibold">Focus next time</h2>
                  </div>
                  <p className="mt-2 text-[12px] leading-5 text-[#3A4761]">
                    {focusLabels.length ? focusLabels.join(" · ") : "Keep building on the strengths shown in this interview."}
                  </p>
                </section>}
              </aside>

              <section>
                <SectionTitle>Answer by answer</SectionTitle>
                <div className="mt-3 space-y-4">
                  {data.questions.map((question) => (
                    <article
                      id={"answer-" + question.index}
                      key={question.code}
                      className="rounded-2xl border border-[#E7E0D4] bg-white p-5 shadow-[0_4px_20px_rgba(10,25,49,0.04)] sm:p-6"
                    >
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 shrink-0 text-[13px] font-bold text-[#604BB5]">
                          Q{question.index + 1}
                        </span>
                        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                          <h2 className="text-[16px] font-semibold leading-6 text-[#0A1931] sm:text-[17px]">
                            {question.prompt}
                          </h2>
                          <p className="mt-3 text-[12px] font-medium text-[#7A8496]">
                            {question.spoken ? "Speech detected" : "No speech detected"}
                          </p>
                          {question.comment && (
                            <p className="mt-3 text-[13px] leading-6 text-[#3A4761]">
                              {question.comment}
                            </p>
                          )}
                          <p className="mt-3 text-[13px] leading-6 text-[#604BB5]">
                            <span className="font-semibold">What we looked for:</span>{" "}
                            {question.looking_for}
                          </p>
                          <blockquote className="mt-3 border-l-2 border-[#DED7F4] pl-3 text-[13px] italic leading-6 text-[#6A7487]">
                            “{question.transcript || "No answer was detected."}”
                          </blockquote>
                          <Review question={question} dimensions={data.dimensions}
                            coach={coaching?.answers.find(a => a.question_code === question.code)} />
                          <button type="button" aria-expanded={practice === question.code}
                            className="mt-4 rounded-lg border border-[#DED7F4] px-4 py-2 text-sm font-semibold text-[#604BB5]"
                            onClick={() => setPractice(practice === question.code ? null : question.code)}>
                            {practice === question.code ? "Close and discard practice" : "Practise this question"}
                          </button>
                          {practice === question.code && <Practice />}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            </div>

            <div className="mt-7 grid gap-3 sm:grid-cols-2 lg:ml-[364px]">
              <Link
                href="/student/jobs"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#604BB5] px-5 py-3.5 text-[13px] font-bold text-white transition-colors hover:bg-[#4A3E8F]"
              >
                <BriefcaseBusiness className="h-4 w-4" aria-hidden="true" />
                Find jobs
              </Link>
              <Link
                href="/student"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#DCD5C8] bg-white px-5 py-3.5 text-[13px] font-bold text-[#0A1931] transition-colors hover:bg-[#FFFCF7]"
              >
                <House className="h-4 w-4" aria-hidden="true" />
                Go home
              </Link>
            </div>
          </>
        ) : null}
      </main>
    </StudentPage>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#5F6B80]">
      {children}
    </h2>
  );
}

function FeedbackLoading() {
  return (
    <div role="status" aria-label="Loading your feedback" className="min-h-[420px] rounded-2xl border border-[#E7E0D4] bg-white p-6 sm:p-8">
      <Skeleton width={54} height={54} circle />
      <Skeleton className="mt-6" width="52%" height={28} radius={8} />
      <Skeleton className="mt-5" width="100%" height={15} radius={7} />
      <Skeleton className="mt-3" width="84%" height={15} radius={7} />
      <div className="mt-8 grid gap-3 sm:grid-cols-2"><Skeleton width="100%" height={104} radius={14} /><Skeleton width="100%" height={104} radius={14} /></div>
    </div>
  );
}

function FeedbackPending() {
  return (
    <div className="grid min-h-[420px] place-items-center rounded-2xl border border-[#E7E0D4] bg-white px-6 text-center">
      <div className="max-w-md">
        <LoaderCircle className="mx-auto h-9 w-9 animate-spin text-[#604BB5]" aria-hidden="true" />
        <h1 className="mt-4 text-xl font-semibold text-[#0A1931]">Your feedback is being prepared</h1>
        <p className="mt-2 text-[13px] leading-6 text-[#5F6B80]">We are reviewing your answers. This page will update automatically.</p>
      </div>
    </div>
  );
}

function FeedbackFailed({ reason }: { reason: string | null }) {
  const message = reason === "no_speech"
    ? "We could not detect speech in your recorded answers."
    : "We could not prepare feedback for this interview.";
  return (
    <div className="rounded-2xl border border-[#E9D9A9] bg-[#FFF9E8] p-6 text-center">
      <h1 className="text-xl font-semibold text-[#0A1931]">Feedback could not be prepared</h1>
      <p className="mt-2 text-[13px] leading-6 text-[#5F6B80]">{message}</p>
      <Link href="/student/interview" className="mt-5 inline-flex rounded-lg bg-[#604BB5] px-5 py-3 text-[12px] font-bold text-white">Back to interviews</Link>
    </div>
  );
}

function Review({ question, coach, dimensions }: {
  question: InterviewReport["questions"][number];
  coach?: AnswerCoach;
  dimensions: InterviewReport["dimensions"];
}) {
  if (!coach) return null;
  return (
    <details className="mt-4 text-sm leading-6">
      <summary className="cursor-pointer font-semibold text-[#604BB5]">Detailed feedback</summary>
      <div className="mt-3 space-y-4">
        {coach.evidence && <blockquote className="rounded-xl bg-[#F6F5FA] p-3 italic">&ldquo;{coach.evidence}&rdquo;</blockquote>}
        {coach.strength && <p><strong className="block text-[#1F6B45]">What worked</strong>{coach.strength}</p>}
        {coach.gap && <p><strong className="block text-[#8A3E2A]">What was missing</strong>{coach.gap}</p>}
        <p><strong className="block">Interviewer perspective</strong>{coach.interviewer_perspective}</p>
        <div className="flex flex-wrap gap-2">
          {dimensions.map(d => {
            const level = question.levels?.[d.code];
            return level && <span key={d.code} className={"rounded-lg px-2 py-1 text-xs " + LEVEL_STYLES[level]}>{d.label} &middot; {LEVEL_LABELS[level]}</span>;
          })}
        </div>
        {coach.role_skills.map((skill, i) => <p key={i}>
          <strong className="block">{skill.name.charAt(0).toUpperCase() + skill.name.slice(1)} &middot; {LEVEL_LABELS[skill.level]}</strong>{skill.reasoning}
        </p>)}
        {coach.star && <div className="space-y-2 border-y border-[#EEE8DC] py-3">
          <strong>STAR analysis</strong>
          {Object.entries(coach.star).map(([name, part]) => <p key={name}>
            <span className="font-medium capitalize">{name} &middot; {part.status}</span><br />{part.observation}
          </p>)}
        </div>}
        <p><strong className="block">Try this change</strong>{coach.next_step}</p>
        <div className="rounded-xl bg-[#EAF5EE] p-4">
          <strong>A stronger answer</strong>
          <p>{coach.improved_answer}</p>
          <p className="mt-2 text-xs">Use only true details and fill in any brackets yourself.</p>
        </div>
        <p><strong className="block">Possible follow-up</strong>{coach.follow_up}</p>
      </div>
    </details>
  );
}
