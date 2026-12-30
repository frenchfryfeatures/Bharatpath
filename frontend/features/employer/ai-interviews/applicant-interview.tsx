"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { useConfirmDialog } from "@/features/employer/components/use-confirm-dialog";
import { getApiErrorMessage } from "@/lib/api/error-message";
import { useSessionIdentity } from "@/lib/auth/use-session-identity";
import {
  useCancelInterviewInvitationMutation,
  useGetApplicantInterviewQuery,
  useInviteToInterviewMutation,
} from "@/store/employer/ai-interviews";

import { FeedbackDialog } from "./feedback-dialog";
import { HIRING_ROLES } from "./roles";
import { RecordingsDialog } from "./recordings-dialog";
import { feedbackNote, interviewStatus, inviteRefusal, kindWord, packageName, seatLine } from "./rules";
import type { KindSeats } from "./types";

/** One applicant's AI Interview: invite them, wait, then play the answers and
 * read the AI feedback on them. */
export function ApplicantInterview({
  applicationId,
  jobId,
  name,
  onChanged,
}: Readonly<{
  applicationId: string;
  jobId: string;
  name: string;
  /** Inviting moves the application to Interview, so the page reads it again. */
  onChanged: () => void;
}>) {
  const [awaited, setAwaited] = useState(false);
  // Asked again while the feedback is being written, which is often while they
  // sit here playing the answers.
  const { data } = useGetApplicantInterviewQuery(applicationId, {
    refetchOnMountOrArgChange: true,
    pollingInterval: awaited ? 30_000 : 0,
    skipPollingIfUnfocused: true,
  });
  const writing = data?.feedback_status === "PENDING";
  if (awaited !== writing) setAwaited(writing);
  const canManage = HIRING_ROLES.includes(useSessionIdentity().user?.backendRole ?? "");
  const [invite, { isLoading: inviting }] = useInviteToInterviewMutation();
  const [cancel, { isLoading: cancelling }] = useCancelInterviewInvitationMutation();
  const { confirm, dialog } = useConfirmDialog();
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [reading, setReading] = useState(false);

  // No package on this job: nothing here is about this applicant.
  if (!data || (!data.interview && !data.seats)) return null;

  const { interview } = data;
  const status = interview ? interviewStatus(interview) : null;
  const waiting = interview?.state === "INVITED";
  const note = canManage ? feedbackNote(data.feedback_status) : null;
  const over = interview !== null && ["DECLINED", "CANCELLED", "EXPIRED"].includes(interview.state);
  const askable = !interview || over;
  const refusal = askable && !data.can_invite ? inviteRefusal(data.cannot_invite_reason) : null;

  const run = async (act: () => Promise<unknown>, fallback: string) => {
    setError(null);
    try {
      await act();
      onChanged();
    } catch (reason) {
      setError(getApiErrorMessage(reason, fallback));
    }
  };

  const askInvite = ({ kind, remaining }: KindSeats) => {
    const video = kind === "VIDEO";
    confirm({
      title: `Invite ${name} to ${video ? "a" : "an"} ${kindWord(kind)} interview?`,
      description: `This holds one of your ${remaining} ${kindWord(kind)} ${remaining === 1 ? "seat" : "seats"}. ${name} has 7 days to start. If they never start, the seat is free again.${video ? " They may choose to answer in audio instead." : ""}`,
      confirmLabel: "Send invitation",
      onConfirm: () =>
        run(() => invite({ applicationId, kind }).unwrap(), "The invitation could not be sent."),
    });
  };

  const askCancel = () =>
    confirm({
      title: "Cancel this invitation?",
      description: `${name} will be told the interview is no longer open. The seat is free again.`,
      confirmLabel: "Cancel invitation",
      tone: "danger",
      onConfirm: () => run(() => cancel(applicationId).unwrap(), "The invitation could not be cancelled."),
    });

  return (
    <section aria-label="AI Interview" className="rounded-[12px] border border-[#e1e5ea] p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-[#151b2b]">AI Interview</h3>
        {status ? <StatusBadge label={status.label} tone={status.tone} /> : null}
      </div>
      {status ? <p className="mt-1 text-[12px] leading-[18px] text-[#4f5969]">{status.detail}</p> : null}
      {canManage && refusal ? (
        <p className="mt-1 text-[12px] leading-[18px] text-[#7a5a16]">{refusal}</p>
      ) : null}

      {!canManage && askable
        ? data.seats_by_kind.map((seats) => (
            <p key={seats.kind} className="mt-1 text-[12px] leading-[18px] text-[#4f5969]">
              {`${packageName(seats.kind)}: ${seatLine(seats)}`}
            </p>
          ))
        : null}
      {canManage && askable ? (
        <ul className="mt-3 flex flex-col gap-2">
          {data.seats_by_kind.map((seats) => (
            <li key={seats.kind} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <Button
                variant="dark"
                disabled={!data.can_invite || seats.remaining === 0 || inviting}
                onClick={() => askInvite(seats)}
              >
                {`Invite ${over ? "again " : ""}to ${kindWord(seats.kind)} interview`}
              </Button>
              <span className="text-[12px] text-[#4f5969]">{seatLine(seats)}</span>
              {seats.remaining === 0 ? (
                <Link
                  href={`/employer/jobs/${jobId}#ai-interview`}
                  className="text-[12px] font-semibold text-[#315f9b] hover:underline"
                >
                  {`Buy more ${kindWord(seats.kind)} seats`}
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {canManage ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 empty:hidden">
          {waiting ? (
            <Button variant="secondary" isLoading={cancelling} onClick={askCancel}>
              Cancel invitation
            </Button>
          ) : null}
          {interview?.state === "SUBMITTED" ? (
            <Button variant="dark" onClick={() => setPlaying(true)}>
              {interview.kind === "AUDIO" ? "Listen to the answers" : "Watch the answers"}
            </Button>
          ) : null}
          {data.feedback_status === "READY" ? (
            <Button variant="secondary" onClick={() => setReading(true)}>
              Read AI feedback
            </Button>
          ) : null}
        </div>
      ) : null}
      {note ? <p className="mt-2 text-[12px] leading-[18px] text-[#4f5969]">{note}</p> : null}

      {error ? (
        <p role="alert" className="mt-3 rounded-[10px] bg-[#fff0f0] px-3 py-2.5 text-[12px] text-[#9f2f36]">
          {error}
        </p>
      ) : null}
      {dialog}
      {playing ? (
        <RecordingsDialog applicationId={applicationId} name={name} onClose={() => setPlaying(false)} />
      ) : null}
      <FeedbackDialog open={reading} applicationId={applicationId} name={name} onClose={() => setReading(false)} />
    </section>
  );
}
