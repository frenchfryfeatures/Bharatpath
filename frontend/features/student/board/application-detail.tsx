"use client";

import { useState, useEffect, useRef } from "react";
import {
  boardDate,
  statusFor,
  eventTitle,
  meetingAvailable,
} from "./board-filters";
import { showErrorFeedback } from "@/lib/feedback/success-feedback";
import { useRenderResumeDocumentMutation } from "@/store/student";
import { formatSalary } from "@/features/student/formatters";
import {
  candidateDetailsWithDefaults,
  JobDescriptionView,
} from "@/features/jobs";
import { useGetStudentJobQuery } from "@/store/student";
import { useParams } from "next/navigation";
import { EmployerSafety } from "@/features/student/support/employer-safety";
import { ReportMessage } from "@/features/student/support/report-message";
import { useGetApplicationMessagesQuery } from "@/store/student/learning.api";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import {
  CalendarDays,
  Check,
  CircleCheck,
  CircleAlert,
  ExternalLink,
  Undo2,
} from "lucide-react";

import {
  useConfirmStudentHireMutation,
  useDisputeStudentHireMutation,
  useGetStudentApplicationQuery,
  useWithdrawStudentApplicationMutation,
} from "@/store/student";
import { getApiErrorMessage, givesWay } from "@/lib/api/error-message";
import {
  employerMonogram,
  formatDateTime,
} from "@/features/student/formatters";
import {
  MonogramTile,
  PillButton,
  StudentCard,
  StudentErrorState,
} from "@/features/student/components";
import { StudentApplicationDetailSkeleton } from "@/features/student/loading";
import { ApplicationInterview } from "@/features/student/ai-interviews/ways-in";
import { StudentPage, StudentTopBar } from "@/features/student/shell";

type BoardAction = "confirm" | "dispute" | "withdraw";

export function ApplicationDetail() {
  const [pending, setPending] = useState<{
    action: BoardAction;
    id: string;
  } | null>(null);
  const [failure, setFailure] = useState("");
  const submitting = useRef(false);
  const [download, file] = useRenderResumeDocumentMutation();
  const [now, tick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  const params = useParams<{ id: string }>();
  const application = useGetStudentApplicationQuery(params.id);
  const messages = useGetApplicationMessagesQuery(params.id);
  const [blockedJob, setBlockedJob] = useState("");
  const [withdraw, withdrawState] = useWithdrawStudentApplicationMutation();
  const [confirmHire, confirmState] = useConfirmStudentHireMutation();
  const [disputeHire, disputeState] = useDisputeStudentHireMutation();

  if (application.isLoading) {
    return <StudentApplicationDetailSkeleton />;
  }

  if (!application.data || givesWay(application)) {
    return (
      <StudentPage>
        <StudentTopBar title="Application" />
        <StudentErrorState
          title="Application unavailable"
          error={application.error}
          fallback="This application could not be loaded."
          onRetry={application.refetch}
        />
      </StudentPage>
    );
  }

  const item = application.data;
  const status = statusFor(
    item.stage,
    item.hireConfirmation,
    item.interview?.interviewAt,
    now,
  );
  const timeline = [...(item.history ?? [])].sort(
    (a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt),
  );
  const busy =
    withdrawState.isLoading || confirmState.isLoading || disputeState.isLoading;
  async function saveResume(id: string) {
    try {
      const result = await download(id).unwrap();
      const link = document.createElement("a");
      link.href = result.url;
      link.download = result.filename;
      link.click();
      if (result.url.startsWith("blob:"))
        setTimeout(() => URL.revokeObjectURL(result.url), 60000);
    } catch {
      showErrorFeedback(
        "The resume submitted with this application is unavailable.",
      );
    }
  }
  const closed = ["HIRED", "REJECTED", "WITHDRAWN", "EXPIRED"].includes(
    item.stage,
  );
  const role = item.jobTitle || "this role";
  const employer = item.employerName || "the employer";
  const actions = {
    confirm: {
      title: "Confirm your hire?",
      description: `Confirm that you were hired for ${role} by ${employer}. This will mark the application as hired and close it.`,
      label: "Confirm hire",
      icon: <CircleCheck size={21} />,
      submit: confirmHire,
      allowed: status.key === "PENDING" || status.key === "DISPUTED",
    },
    dispute: {
      title: "Dispute this hire?",
      description: `We’ll notify ${employer} that you dispute the hire for ${role}. The hire will stay unconfirmed. You can still confirm it later.`,
      label: "Dispute hire",
      icon: <CircleAlert size={21} />,
      submit: disputeHire,
      allowed: status.key === "PENDING",
    },
    withdraw: {
      title: "Withdraw application?",
      description: `This will close your application for ${role} and notify ${employer}. You can’t undo this withdrawal.`,
      label: "Withdraw",
      icon: <Undo2 size={20} />,
      submit: withdraw,
      allowed: !closed,
    },
  };
  const action =
    pending?.id === item.id && pending.id === params.id
      ? actions[pending.action]
      : null;
  function ask(next: BoardAction) {
    setFailure("");
    setPending({ action: next, id: item.id });
  }
  async function submitAction() {
    if (!action?.allowed || !pending || submitting.current || busy) return;
    submitting.current = true;
    setFailure("");
    try {
      await action.submit(pending.id).unwrap();
      setPending(null);
    } catch (error) {
      setFailure(
        getApiErrorMessage(
          error,
          "Couldn’t update this application. Please try again.",
        ),
      );
    } finally {
      submitting.current = false;
    }
  }

  return (
    <StudentPage>
      <StudentTopBar title={item.jobTitle ?? "Application"} />
      <div className="grid w-full max-w-6xl gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(280px,0.8fr)] lg:items-start">
        <div className="flex min-w-0 flex-col gap-5">
          <section className="rounded-2xl border border-[#E9E3D9] bg-gradient-to-br from-white to-[#FFFCF7] p-5 shadow-[0_2px_10px_rgba(32,40,56,0.035)] sm:p-6">
            <div className="flex flex-wrap items-center gap-4">
              <MonogramTile
                tint="indigo"
                size={52}
                logoUrl={item.employerLogoUrl}
              >
                {employerMonogram(item.employerName)}
              </MonogramTile>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.09em] text-[#778197]">
                  Employer
                </p>
                <h2 className="mt-1 truncate text-[17px] font-semibold text-[#0A1931]">
                  {item.employerName ?? "Employer"}
                </h2>
                <p className="mt-1 text-[12px] text-[#5F6B80]">
                  Applied {boardDate(item.createdAt)}
                </p>
              </div>
              <span
                className="rounded-full px-3 py-1 text-xs font-semibold"
                style={{ backgroundColor: status.bg, color: status.color }}
              >
                {status.label}
              </span>
            </div>
            <EmployerSafety
              jobId={item.jobId}
              name={employer}
              content={item.jobTitle ?? employer}
              onChange={(blocked) => {
                setBlockedJob(blocked ? item.jobId : "");
                void messages.refetch();
                void application.refetch();
              }}
            />
          </section>

          <div className="flex flex-col gap-3">
            {blockedJob !== item.jobId && <ApplicationInterview jobId={item.jobId} />}
            {!status.join && (
              <p className="text-sm text-slate-700">{status.hint}</p>
            )}
            {blockedJob !== item.jobId && status.join && item.interview ? (
              <StudentCard>
                <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#4A3E8F]">
                  Interview scheduled
                </span>
                <span className="mt-2 block text-[18px] font-bold text-[#0A1931]">
                  {boardDate(item.interview.interviewAt, true)}
                </span>
                <a
                  href={item.interview.meetingUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-2 text-[14px] font-semibold text-[#5F4DB2] underline-offset-2 transition-colors hover:text-[#4A3E8F] hover:underline"
                >
                  Join interview <ExternalLink size={14} />
                </a>
              </StudentCard>
            ) : null}

            {actions.confirm.allowed && (
              <div
                className={
                  actions.dispute.allowed ? "grid grid-cols-2 gap-3" : "grid"
                }
              >
                <PillButton
                  className="min-h-11 min-w-0 !px-2 !py-3 !text-sm"
                  disabled={busy}
                  onClick={() => ask("confirm")}
                >
                  Confirm hire
                </PillButton>
                {actions.dispute.allowed && (
                  <PillButton
                    variant="secondary"
                    className="min-h-11 min-w-0 !px-2 !py-3 !text-sm"
                    disabled={busy}
                    onClick={() => ask("dispute")}
                  >
                    Dispute hire
                  </PillButton>
                )}
              </div>
            )}
          </div>
          {!!timeline.length && (
            <StudentCard>
              <h2 className="text-base font-semibold">Application timeline</h2>
              <ol className="mt-5">
                {timeline.map((event, index) => (
                  <li key={event.occurredAt + index} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <span className="grid size-6 place-items-center rounded-full bg-[#EEE9FB] text-[#5944AC]">
                        <Check size={15} />
                      </span>
                      {index < timeline.length - 1 && (
                        <span className="w-px flex-1 bg-[#DCD4F1]" />
                      )}
                    </div>
                    <div className="pb-5">
                      <p className="text-sm font-semibold">
                        {eventTitle(event.kind, event.toStage)}
                      </p>
                      <time
                        className="text-xs text-slate-600"
                        dateTime={event.occurredAt}
                      >
                        {boardDate(event.occurredAt, true)}
                      </time>
                    </div>
                  </li>
                ))}
              </ol>
            </StudentCard>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-4">
          {item.submittedResumeId && (
            <StudentCard>
              <h2 className="font-semibold">Submitted resume</h2>
              <p className="my-2 text-sm text-slate-600">
                The version used when you applied.
              </p>
              <PillButton
                variant="secondary"
                disabled={file.isLoading}
                onClick={() => saveResume(item.submittedResumeId!)}
              >
                {file.isLoading ? "Preparing…" : "Download submitted resume"}
              </PillButton>
            </StudentCard>
          )}
          {blockedJob === item.jobId ? null : messages.data && messages.data.length > 0 ? (
            <StudentCard>
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-semibold text-[#0A1931]">
                    Employer messages
                  </h2>
                </div>
                <span className="text-[12px] text-[#5F6B80]">
                  {messages.data.length}{" "}
                  {messages.data.length === 1 ? "update" : "updates"}
                </span>
              </div>
              <ol className="mt-3 divide-y divide-[#EEE9F3] border-t border-[#EEE9F3]">
                {messages.data.map((message) => {
                  const isInterview = message.kind === "INTERVIEW";
                  const isAssessment = message.kind === "ASSESSMENT";
                  const label = isInterview
                    ? "Interview"
                    : isAssessment
                      ? "Assessment"
                      : "Message";

                  return (
                    <li key={message.id} className="py-4 last:pb-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold text-[#5F4DB2]">
                          {label}
                        </span>
                        <time
                          dateTime={message.created_at}
                          className="text-[11px] text-[#5F6B80]"
                        >
                          {formatDateTime(message.created_at)}
                        </time>
                      </div>
                      <p className="mt-2 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-[#3A4761]">
                        {message.body}
                      </p>
                      {message.scheduled_at ? (
                        <div className="mt-2 flex items-start gap-2 text-[#5F6B80]">
                          <CalendarDays
                            size={14}
                            className="mt-0.5 shrink-0"
                            aria-hidden="true"
                          />
                          <time
                            dateTime={message.scheduled_at}
                            className="text-[12px] font-medium leading-relaxed text-[#3A4761]"
                          >
                            <span className="font-normal text-[#5F6B80]">
                              Scheduled:{" "}
                            </span>
                            {boardDate(message.scheduled_at, true)}
                          </time>
                        </div>
                      ) : null}
                      {message.link &&
                      (!isInterview ||
                        (item.stage === "INTERVIEW" &&
                          !!message.scheduled_at &&
                          meetingAvailable(message.scheduled_at, now))) ? (
                        <a
                          href={message.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded text-[12px] font-semibold text-[#5F4DB2] underline-offset-4 transition-colors hover:text-[#4A3E8F] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]"
                        >
                          {isInterview
                            ? "Open invitation"
                            : isAssessment
                              ? "Open assessment"
                              : "Open link"}
                          <ExternalLink size={14} aria-hidden="true" />
                          <span className="sr-only"> (opens in a new tab)</span>
                        </a>
                      ) : null}
                      <ReportMessage source={{
                        type: "employer",
                        applicationId: item.id,
                        messageId: message.id,
                        employer: message.employer_name || item.employerName || "Employer",
                        body: message.body,
                      }} />
                    </li>
                  );
                })}
              </ol>
            </StudentCard>
          ) : givesWay(messages) ? (
            <StudentErrorState
              variant="inline"
              message="Messages from the employer could not be loaded."
              onRetry={messages.refetch}
            />
          ) : null}
          {!closed ? (
            <StudentCard className="!border-[#E9E3D9] !bg-[#FFFCF7]">
              <div className="flex items-start gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-[#5F4DB2] ring-1 ring-[#EEE9F3]">
                  <Undo2 size={17} />
                </span>
                <div>
                  <p className="text-[14px] font-semibold text-[#0A1931]">
                    Need to step back?
                  </p>
                  <p className="mt-1 text-[12px] leading-5 text-[#68758A]">
                    You can withdraw this application. The employer will be
                    notified.
                  </p>
                </div>
              </div>
              <PillButton
                variant="secondary"
                className="mt-4 w-full !text-[#3A4761]"
                disabled={busy}
                onClick={() => ask("withdraw")}
              >
                {withdrawState.isLoading
                  ? "Withdrawing…"
                  : "Withdraw application"}
              </PillButton>
            </StudentCard>
          ) : null}
        </div>
      </div>
      {/* The job as posted, under the actions (2026-11-23). */}
      <AppliedJobDescription jobId={item.jobId} />
      {action?.allowed && (
        <ConfirmModal
          open
          variant="student"
          title={action.title}
          description={action.description}
          confirmLabel={action.label}
          icon={action.icon}
          tone={pending?.action === "withdraw" ? "danger" : "default"}
          confirmLoading={busy}
          onClose={() => setPending(null)}
          onConfirm={submitAction}
        >
          {failure && (
            <p
              role="alert"
              className="rounded-xl bg-red-50 p-3 text-sm text-red-800"
            >
              {failure}
            </p>
          )}
        </ConfirmModal>
      )}
    </StudentPage>
  );
}

/** The posting the candidate applied to, exactly as the job page shows it.
 *  A job that has since closed is off the board, so its description can only
 *  be said to be unavailable. */
function AppliedJobDescription({ jobId }: { jobId: string }) {
  const job = useGetStudentJobQuery(jobId);
  if (job.isLoading) {
    return (
      <p className="mt-6 text-[13px] text-[#5F6B80]" role="status">
        Loading the job description…
      </p>
    );
  }
  if (!job.data) {
    const closed =
      typeof job.error === "object" &&
      job.error !== null &&
      "status" in job.error &&
      job.error.status === 404;
    return (
      <section className="mt-6 rounded-[20px] border border-[#E7E0D4] bg-white p-5">
        <h2 className="text-[16px] font-semibold text-[#0A1931]">
          Job description
        </h2>
        {closed ? (
          <p className="mt-2 text-[13px] text-[#5F6B80]">
            This job is no longer published, so its description is not available.
          </p>
        ) : (
          <StudentErrorState
            variant="inline"
            className="mt-2"
            error={job.error}
            message="The job description could not be loaded."
            onRetry={job.refetch}
          />
        )}
      </section>
    );
  }
  const listing = job.data;
  return (
    <section className="mt-6" aria-label="Job description">
      <h2 className="mb-3 text-[18px] font-semibold text-[#0A1931]">
        Job description
      </h2>
      <JobDescriptionView
        tone="student"
        salaryText={formatSalary(listing)}
        job={{
          title: listing.title,
          employerName: listing.employerName,
          employerLogoUrl: listing.employerLogoUrl,
          location: listing.location,
          workMode: listing.workMode,
          experienceMinMonths: listing.experienceMinMonths,
          salaryMinMinor: listing.salaryMinMinor,
          salaryMaxMinor: listing.salaryMaxMinor,
          description: listing.description ?? "",
          skills: listing.skills,
          details: listing.details ?? candidateDetailsWithDefaults({}),
          postedAt: listing.publishedAt,
        }}
      />
    </section>
  );
}
