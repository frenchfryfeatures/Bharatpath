"use client";

import { useState } from "react";

import { StatusBadge } from "@/components/ui/status-badge";
import { RecordingsWindow } from "@/features/employer/ai-interviews/recordings-window";
import { interviewStatus, shortDate } from "@/features/employer/ai-interviews/rules";
import { useGetAdminAiInterviewRecordingsQuery, type AiInterviewRow } from "@/store/api/admin-api";

function Recordings({
  candidateId,
  interview,
  onClose,
}: Readonly<{ candidateId: string; interview: AiInterviewRow; onClose: () => void }>) {
  // Each answer from the server is written down as an opening, so coming back
  // to the tab does not ask again.
  const { data, isError, error, refetch } = useGetAdminAiInterviewRecordingsQuery(
    { id: candidateId, interviewId: interview.id },
    { refetchOnFocus: false, refetchOnReconnect: false, refetchOnMountOrArgChange: true },
  );
  return (
    <RecordingsWindow
      name={interview.job_title}
      data={data}
      error={isError && !data ? error : null}
      onRefresh={() => void refetch()}
      onClose={onClose}
    />
  );
}

/** The AI Interviews employers invited a candidate to, for staff. */
export function EmployerInterviews({
  candidateId,
  interviews,
  canWatch,
}: Readonly<{ candidateId: string; interviews: AiInterviewRow[]; canWatch: boolean }>) {
  const [watching, setWatching] = useState<string | null>(null);
  const open = interviews.find((interview) => interview.id === watching);

  return (
    <>
      <ul className="divide-y divide-[#edf0f3] rounded-lg border border-[#e5e8ee]">
        {interviews.map((interview) => {
          const status = interviewStatus({ ...interview, ended_at: null });
          const deleted = interview.recordings_deleted_at !== null;
          const playable = interview.state === "SUBMITTED" && !deleted;
          return (
            <li key={interview.id} className="flex flex-wrap items-center gap-3 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-[#172033]">{interview.job_title}</p>
                <p className="mt-0.5 text-[12px] leading-[17px] text-[#687182]">
                  {`${interview.employer_name ?? "Employer"}, invited ${shortDate(interview.invited_at)}`}
                </p>
                {interview.state === "SUBMITTED" ? (
                  <p className="mt-0.5 text-[12px] leading-[17px] text-[#687182]">
                    {`${interview.answered} of 6 questions answered.`}
                    {deleted ? " Recordings deleted." : ""}
                  </p>
                ) : null}
              </div>
              <StatusBadge label={status.label} tone={status.tone} />
              {playable && canWatch ? (
                <button
                  type="button"
                  onClick={() => setWatching(interview.id)}
                  className="cursor-pointer text-[12px] font-semibold text-[#315c9f] hover:underline"
                >
                  {interview.kind === "AUDIO" ? "Listen to the answers" : "Watch the answers"}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {open ? <Recordings candidateId={candidateId} interview={open} onClose={() => setWatching(null)} /> : null}
    </>
  );
}
