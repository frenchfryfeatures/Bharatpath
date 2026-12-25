"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

import { AnswerPlayer } from "./answer-player";
import { recordingsRefusal } from "./rules";
import type { InterviewRecordings } from "./types";

const length = (ms: number) => {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/** An applicant's answers, one question at a time. */
export function RecordingsWindow({
  name,
  data,
  error,
  onRefresh,
  onClose,
}: Readonly<{
  name: string;
  data: InterviewRecordings | undefined;
  error: unknown;
  onRefresh: () => void;
  onClose: () => void;
}>) {
  const [open, setOpen] = useState(0);
  const question = data?.questions[open];

  return (
    <Modal
      open
      title={`${name}: AI Interview`}
      description={
        data
          ? `${data.answered} of ${data.questions_total} questions answered.${
              data.kept_until ? ` These recordings are deleted by ${deletionDay(data.kept_until)}.` : ""
            }`
          : undefined
      }
      onClose={onClose}
      panelClassName="max-w-[960px]"
    >
      {error ? (
        <div role="alert" className="text-[13px] leading-[19px] text-[#4f5969]">
          <p>{recordingsRefusal(error)}</p>
          <Button className="mt-3" variant="secondary" onClick={onRefresh}>
            Try again
          </Button>
        </div>
      ) : null}
      {!data && !error ? (
        <p role="status" className="text-[13px] text-[#4f5969]">
          Loading the answers…
        </p>
      ) : null}

      {data && question ? (
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0">
            {question.recording ? (
              <AnswerPlayer
                key={question.index}
                recording={question.recording}
                label={`Answer to question ${question.index + 1}`}
                onStale={onRefresh}
              />
            ) : (
              <p className="grid aspect-video place-items-center rounded-[12px] bg-[#f3f4f7] p-6 text-center text-[13px] text-[#4f5969]">
                This question was not answered.
              </p>
            )}
            <p className="mt-3 text-[15px] font-semibold leading-[22px] text-[#151b2b]">{question.prompt}</p>
            <p className="mt-1 text-[12px] leading-[17px] text-[#687386]">
              {question.priority ? "Your Priority question. " : ""}
              {question.restarted
                ? "The applicant left the page during this answer and recorded it again."
                : ""}
            </p>
          </div>

          <ol className="flex flex-col gap-1.5">
            {data.questions.map((item, index) => (
              <li key={item.index}>
                <button
                  type="button"
                  aria-current={index === open ? "true" : "false"}
                  onClick={() => setOpen(index)}
                  className={`flex w-full cursor-pointer gap-2.5 rounded-[10px] border px-3 py-2.5 text-left transition-colors ${
                    index === open
                      ? "border-[#3566b8] bg-[#f3f7fd]"
                      : "border-[#e7e9ee] bg-white hover:border-[#b9c2cf]"
                  }`}
                >
                  <span className="text-[13px] font-semibold text-[#687386]">{item.index + 1}</span>
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-[13px] leading-[18px] text-[#151b2b]">{item.prompt}</span>
                    <span className="mt-0.5 block text-[12px] text-[#687386]">
                      {item.recording ? length(item.recording.duration_ms) : "Not answered"}
                      {item.priority ? ", Priority" : ""}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </Modal>
  );
}

function deletionDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
