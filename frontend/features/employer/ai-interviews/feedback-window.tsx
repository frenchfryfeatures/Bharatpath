"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status-badge";

import { deletionDay, feedbackNote, feedbackRefusal, LEVELS } from "./rules";
import type { FeedbackAnswer, FeedbackPoint, InterviewFeedback } from "./types";

/** What AI wrote about an applicant's answers. It gives no mark and no verdict. */
export function FeedbackWindow({
  open,
  name,
  data,
  error,
  onRetry,
  onClose,
}: Readonly<{
  open: boolean;
  name: string;
  data: InterviewFeedback | undefined;
  error: unknown;
  onRetry: () => void;
  onClose: () => void;
}>) {
  return (
    <Modal
      open={open}
      title={`${name}: AI feedback`}
      description={
        data?.kept_until ? `This feedback is deleted with the recordings by ${deletionDay(data.kept_until)}.` : undefined
      }
      onClose={onClose}
      panelClassName="max-w-[960px]"
    >
      {error ? (
        <div role="alert" className="text-[13px] leading-[19px] text-[#4f5969]">
          <p>{feedbackRefusal(error)}</p>
          <Button className="mt-3" variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        </div>
      ) : null}
      {!data && !error ? (
        <p role="status" className="text-[13px] text-[#4f5969]">
          Loading the feedback…
        </p>
      ) : null}
      {data && data.status !== "READY" ? (
        <p className="text-[13px] leading-[19px] text-[#4f5969]">
          {feedbackNote(data.status) ?? "There is no AI feedback for this interview."}
        </p>
      ) : null}
      {data?.status === "READY" ? <Feedback data={data} /> : null}
    </Modal>
  );
}

function Feedback({ data }: Readonly<{ data: InterviewFeedback }>) {
  return (
    <div className="space-y-6 text-[13px] leading-[20px] text-[#4f5969] [overflow-wrap:anywhere]">
      <div>
        <p className="text-[14px] leading-[22px] text-[#151b2b]">{data.summary}</p>
        <p className="mt-2 text-[12px] leading-[18px]">
          AI wrote this from what the applicant said, and it can be wrong. Play the answers before you decide.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Points title="What was strong" points={data.strengths} none="Nothing stood out as a clear strength." />
        <Points title="What to explore further" points={data.to_explore} none="Nothing in particular." />
      </div>

      <section>
        <Heading>Across the answers</Heading>
        <ul className="mt-2 divide-y divide-[#e7e9ee] rounded-[12px] border border-[#e7e9ee] px-4">
          {data.areas.map((area) => (
            <li key={area.code} className="py-3">
              <div className="flex items-center justify-between gap-3">
                <h4 className="font-semibold text-[#151b2b]">{area.label}</h4>
                <StatusBadge label={LEVELS[area.level].label} tone={LEVELS[area.level].tone} />
              </div>
              <p className="mt-1">
                {area.observation} <Questions numbers={area.questions} />
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <Heading>Answer by answer</Heading>
        <ol className="mt-2 space-y-3">
          {data.answers.map((answer) => (
            <Answer key={answer.index} answer={answer} />
          ))}
        </ol>
      </section>
    </div>
  );
}

const anchor = (index: number) => `ai-feedback-answer-${index}`;

function Answer({ answer }: Readonly<{ answer: FeedbackAnswer }>) {
  const assessed = answer.comment !== null;
  return (
    <li id={anchor(answer.index)} tabIndex={-1} className="flex gap-3 rounded-[12px] border border-[#e7e9ee] p-4">
      <span className="font-semibold text-[#687386]">{answer.index + 1}</span>
      <div className="min-w-0 flex-1">
        <h4 className="text-[14px] font-semibold text-[#151b2b]">{answer.prompt}</h4>
        {answer.priority ? <p className="text-[12px] text-[#687386]">Your Priority question</p> : null}
        <p className="mt-1.5">
          {assessed
            ? answer.comment
            : answer.answered
              ? "We could not hear anything in this answer, so there is no feedback on it. Play the recording to check."
              : "This question was not answered."}
        </p>
        {assessed ? (
          <details className="mt-2">
            <summary className="cursor-pointer font-semibold text-[#315f9b]">Detailed feedback</summary>
            <div className="mt-3 space-y-3">
              {answer.evidence ? (
                <blockquote className="border-l-2 border-[#c9d3e2] pl-3 text-[#151b2b]">“{answer.evidence}”</blockquote>
              ) : null}
              <Detail title="What was strong">{answer.strength}</Detail>
              <Detail title="What was missing">{answer.gap}</Detail>
              <Detail title="What it shows for this job">{answer.what_it_shows}</Detail>
              <ul className="flex flex-wrap gap-x-4 gap-y-1.5">
                {answer.levels.map((level) => (
                  <li key={level.code} className="flex items-center gap-2">
                    {level.label}
                    <StatusBadge label={LEVELS[level.level].label} tone={LEVELS[level.level].tone} />
                  </li>
                ))}
              </ul>
              {answer.role_skills.map((skill) => (
                <Detail key={skill.name} title={`${skill.name}: ${LEVELS[skill.level].label.toLowerCase()}`}>
                  {skill.reasoning}
                </Detail>
              ))}
              {answer.star.length ? (
                <Detail title="How they told the example">
                  {answer.star.map((part) => (
                    <span key={part.name} className="block">
                      {`${part.name}, ${part.status.toLowerCase()}. ${part.observation}`}
                    </span>
                  ))}
                </Detail>
              ) : null}
              <Detail title="What you could ask next">{answer.follow_up}</Detail>
              <Detail title="What they said, as heard">{answer.transcript}</Detail>
            </div>
          </details>
        ) : null}
      </div>
    </li>
  );
}

function Heading({ children }: Readonly<{ children: ReactNode }>) {
  return <h3 className="text-[14px] font-semibold text-[#151b2b]">{children}</h3>;
}

function Detail({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  if (!children) return null;
  return (
    <div>
      <p className="font-semibold text-[#151b2b]">{title}</p>
      <div className="whitespace-pre-line">{children}</div>
    </div>
  );
}

function Points({ title, points, none }: Readonly<{ title: string; points: FeedbackPoint[]; none: string }>) {
  return (
    <section>
      <Heading>{title}</Heading>
      {points.length ? (
        <ul className="mt-2 space-y-2">
          {points.map((point) => (
            <li key={point.observation}>
              {point.observation} <Questions numbers={point.questions} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2">{none}</p>
      )}
    </section>
  );
}

/** Where a point comes from, and the way to that answer. */
function Questions({ numbers }: Readonly<{ numbers: number[] }>) {
  return numbers.map((index) => (
    <button
      key={index}
      type="button"
      aria-label={`Go to answer ${index + 1}`}
      onClick={() => {
        const answer = document.getElementById(anchor(index));
        // Focus too, so a keyboard or a screen reader carries on from there.
        answer?.focus({ preventScroll: true });
        answer?.scrollIntoView({ block: "start", behavior: "smooth" });
      }}
      className="mr-1.5 cursor-pointer font-semibold text-[#315f9b] hover:underline"
    >
      {`Q${index + 1}`}
    </button>
  ));
}
