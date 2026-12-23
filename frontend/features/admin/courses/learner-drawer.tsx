"use client";

/** One learner in one course: every video, every attempt, and a fresh round of attempts if they need one. */

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, Circle, CircleDot, RotateCcw } from "lucide-react";

import { Skeleton } from "@/components/common/loading";
import { ConfirmModal, ErrorState } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { formatAdminDate, formatAdminDateTime } from "@/features/admin/shared/layout";
import { useMayAct } from "@/features/admin/shared/use-staff";
import { showAdminFeedback } from "@/store/admin";
import { type CourseLearnerDetail, type CourseLearnerRow, useGetAdminCourseLearnerQuery, useResetAdminAssessmentAttemptsMutation } from "@/store/api/admin-api";
import { useAppDispatch } from "@/store/hooks";

import { Progress, StatusChip } from "./course-analytics";
import { durationLabel } from "./course-card";
import { inactivityText } from "./course-learners";
import { CourseDrawer, FormAlert, editorError } from "./course-parts";

type Assessment = CourseLearnerDetail["assessments"][number];

const STATE: Record<Assessment["state"], string> = {
  LOCKED: "Not open yet: videos still to watch",
  AVAILABLE: "Open",
  COOLDOWN: "Out of attempts for now",
  PASSED: "Passed",
  TAKEN_DOWN: "Taken down",
};

export function LearnerDrawer({ code, learner, onClose }: { code: string; learner: CourseLearnerRow; onClose: () => void }) {
  const dispatch = useAppDispatch();
  const { data, error, isLoading, refetch } = useGetAdminCourseLearnerQuery({ code, userId: learner.user_id }, { refetchOnMountOrArgChange: true });
  const [resetting, setResetting] = useState<Assessment | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [reset, resetState] = useResetAdminAssessmentAttemptsMutation();
  const canManage = useMayAct("courses.manage");
  const canOpenCandidate = useMayAct("candidates.view");
  // The page's row is what was clicked; the detail is newer once it arrives.
  const row = data?.learner ?? learner;
  const name = row.full_name ?? "No name given";

  async function confirmReset() {
    if (!resetting) return;
    setResetError(null);
    try {
      await reset({ id: resetting.assessment_id, userId: learner.user_id }).unwrap();
      dispatch(showAdminFeedback("A fresh round of attempts is open."));
    } catch (failure) { setResetError(editorError(failure)); }
    setResetting(null);
  }

  return (
    <CourseDrawer title={name} description={row.email_masked ?? row.phone_masked ?? "No contact on record"} headerExtra={<StatusChip status={row.status} />} onClose={onClose} closeDisabled={resetting !== null} wide>
      <ConfirmModal
        open={resetting !== null}
        title="Give a fresh round of attempts?"
        description={`${name} can take “${resetting?.title ?? ""}” again straight away. Earlier attempts stay on record.`}
        confirmLabel="Reset attempts"
        confirmLoading={resetState.isLoading}
        icon={<RotateCcw size={17} />}
        onClose={() => setResetting(null)}
        onConfirm={() => void confirmReset()}
      />
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-[#f7f8fa] p-4 text-[12px]">
        <div><dt className="text-[#7b8494]">Finished</dt><dd className="mt-1"><Progress percent={row.percent} label={`Finished by ${name}`} /></dd></div>
        <div><dt className="text-[#7b8494]">Activity</dt><dd className="mt-1 font-semibold text-[#344054]">{inactivityText(row.days_inactive, row.status)}</dd></div>
        <div><dt className="text-[#7b8494]">Bought</dt><dd className="mt-1 font-semibold text-[#344054]">{formatAdminDate(row.purchased_at)}</dd></div>
        <div><dt className="text-[#7b8494]">{row.completed_at ? "Completed" : "Last seen in the course"}</dt><dd className="mt-1 font-semibold text-[#344054]">{row.completed_at ? formatAdminDate(row.completed_at) : row.last_activity_at ? formatAdminDateTime(row.last_activity_at) : "Never"}</dd></div>
        <div><dt className="text-[#7b8494]">Last reminder</dt><dd className="mt-1 font-semibold text-[#344054]">{row.last_nudge_at ? formatAdminDate(row.last_nudge_at) : "None sent"}</dd></div>
      </dl>
      {canOpenCandidate ? <Link href={`/admin/users/${learner.user_id}`} className="mt-3 inline-block text-[12px] font-semibold text-[#315c9f] hover:underline">Open candidate page</Link> : null}
      {resetError ? <div className="mt-4"><FormAlert>{resetError}</FormAlert></div> : null}
      {error ? <ErrorState error={error} fallback="This learner's progress could not be loaded." onRetry={() => refetch()} className="mt-4" /> : null}
      {isLoading ? <div className="mt-5 space-y-3"><Skeleton className="h-40 w-full" /><Skeleton className="h-32 w-full" /></div> : null}
      {data ? (
        <>
          <h3 className="mb-2 mt-6 text-[13px] font-semibold text-[#172033]">Assessments</h3>
          {data.assessments.length ? (
            <ul className="space-y-2.5">
              {data.assessments.map((item) => (
                <li key={item.assessment_id} className="rounded-xl border border-[#e5e8ee] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words text-[13px] font-semibold text-[#344054]">{item.title}</p>
                      <p className="mt-0.5 text-[11px] text-[#7b8494]">
                        {STATE[item.state]}{item.state === "COOLDOWN" && item.available_at ? `, open again ${formatAdminDateTime(item.available_at)}` : ""}
                        {item.state === "AVAILABLE" ? ` · ${item.attempts_left} attempt${item.attempts_left === 1 ? "" : "s"} left` : ""}
                        {item.required ? "" : " · Optional"}
                      </p>
                    </div>
                    {canManage && item.state === "COOLDOWN" ? (
                      <Button type="button" size="sm" variant="secondary" icon={<RotateCcw size={13} />} onClick={() => setResetting(item)}>Reset attempts</Button>
                    ) : null}
                  </div>
                  {item.attempts.length ? (
                    <ol className="mt-3 divide-y divide-[#f0f1f3] border-t border-[#f0f1f3] text-[12px]">
                      {item.attempts.map((attempt) => (
                        <li key={attempt.number} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2">
                          <span className="font-medium text-[#344054]">Attempt {attempt.number}</span>
                          <span className="text-[#7b8494]">{formatAdminDateTime(attempt.submitted_at ?? attempt.started_at)}</span>
                          <span className={`ml-auto font-semibold tabular-nums ${attempt.passed ? "text-[#2f7b4b]" : attempt.submitted_at ? "text-[#a23b36]" : "text-[#7b8494]"}`}>
                            {attempt.submitted_at ? `${attempt.percent}% · ${attempt.passed ? "Passed" : "Not passed"}` : "Not submitted"}
                          </span>
                        </li>
                      ))}
                    </ol>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : <p className="text-[12px] text-[#7b8494]">This course has no assessments.</p>}

          <h3 className="mb-2 mt-6 text-[13px] font-semibold text-[#172033]">Videos</h3>
          {data.lessons.length ? (
            <ul className="divide-y divide-[#f0f1f3] rounded-xl border border-[#e5e8ee]">
              {data.lessons.map((lesson) => (
                <li key={lesson.lesson_id} className="flex items-center gap-3 px-4 py-2.5">
                  {lesson.completed_at ? <CheckCircle2 size={16} className="shrink-0 text-[#2f7b4b]" /> : lesson.first_opened_at ? <CircleDot size={16} className="shrink-0 text-[#2a78d6]" /> : <Circle size={16} className="shrink-0 text-[#c4c9d3]" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-semibold text-[#344054]">{lesson.title}</span>
                    <span className="block truncate text-[11px] text-[#7b8494]">{lesson.module_title}</span>
                  </span>
                  <span className="shrink-0 text-right text-[11px] text-[#5f6b80]">
                    {lesson.completed_at ? `Watched ${formatAdminDate(lesson.completed_at)}` : lesson.first_opened_at ? `Reached ${durationLabel(lesson.furthest_seconds)} of ${durationLabel(lesson.duration_seconds)}` : "Not opened"}
                  </span>
                </li>
              ))}
            </ul>
          ) : <p className="text-[12px] text-[#7b8494]">This course has no lessons yet.</p>}
        </>
      ) : null}
    </CourseDrawer>
  );
}
