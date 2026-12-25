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

import { HIRING_ROLES } from "./roles";
import { RecordingsDialog } from "./recordings-dialog";
import { interviewStatus, inviteRefusal } from "./rules";

/** One applicant's AI Interview: invite them, wait, then play the answers. */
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
  const { data } = useGetApplicantInterviewQuery(applicationId, { refetchOnMountOrArgChange: true });
  const canManage = HIRING_ROLES.includes(useSessionIdentity().user?.backendRole ?? "");
  const [invite, { isLoading: inviting }] = useInviteToInterviewMutation();
  const [cancel, { isLoading: cancelling }] = useCancelInterviewInvitationMutation();
  const { confirm, dialog } = useConfirmDialog();
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);

  // No package on this job: nothing here is about this applicant.
  if (!data || (!data.interview && !data.seats)) return null;

  const { interview, seats } = data;
  const status = interview ? interviewStatus(interview) : null;
  const waiting = interview?.state === "INVITED";
  const over = interview !== null && ["DECLINED", "CANCELLED", "EXPIRED"].includes(interview.state);
  const askable = !interview || over;
  const refusal = askable && !data.can_invite ? inviteRefusal(data.cannot_invite_reason) : null;
  const left = seats?.remaining ?? 0;

  const run = async (act: () => Promise<unknown>, fallback: string) => {
    setError(null);
    try {
      await act();
      onChanged();
    } catch (reason) {
      setError(getApiErrorMessage(reason, fallback));
    }
  };

  const askInvite = () =>
    confirm({
      title: `Invite ${name} to the AI Interview?`,
      description: `This holds one of your ${left} ${left === 1 ? "seat" : "seats"}. ${name} has 7 days to start. If they never start, the seat is free again.`,
      confirmLabel: "Send invitation",
      onConfirm: () => run(() => invite(applicationId).unwrap(), "The invitation could not be sent."),
    });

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
      <p className="mt-1 text-[12px] leading-[18px] text-[#4f5969]">
        {status
          ? status.detail
          : seats && !refusal
            ? `${left} of ${seats.total} seats left for this job.`
            : null}
      </p>
      {canManage && refusal ? (
        <p className="mt-1 text-[12px] leading-[18px] text-[#7a5a16]">{refusal}</p>
      ) : null}

      {canManage ? (
        <div className="mt-3 flex flex-wrap items-center gap-2 empty:hidden">
          {askable ? (
            <Button variant="dark" disabled={!data.can_invite} isLoading={inviting} onClick={askInvite}>
              {over ? "Invite again" : "Invite to AI Interview"}
            </Button>
          ) : null}
          {askable && data.cannot_invite_reason === "NO_SEATS" ? (
            <Link
              href={`/employer/jobs/${jobId}#ai-interview`}
              className="text-[12px] font-semibold text-[#315f9b] hover:underline"
            >
              Buy more seats
            </Link>
          ) : null}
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
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 rounded-[10px] bg-[#fff0f0] px-3 py-2.5 text-[12px] text-[#9f2f36]">
          {error}
        </p>
      ) : null}
      {dialog}
      {playing ? (
        <RecordingsDialog applicationId={applicationId} name={name} onClose={() => setPlaying(false)} />
      ) : null}
    </section>
  );
}
