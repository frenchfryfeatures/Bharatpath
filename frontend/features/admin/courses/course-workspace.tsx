"use client";

/** One course: its content to build, and how its learners are doing. */

import { useParams } from "next/navigation";
import { useState } from "react";

import { BackLink } from "@/components/common/back-link";
import { ErrorState } from "@/components/ui";
import { AdminTabs, useAdminHeader, useTabParam } from "@/features/admin/shared/layout";
import { useMayAct } from "@/features/admin/shared/use-staff";
import { givesWay } from "@/lib/api/error-message";
import { useGetAdminCoursesQuery } from "@/store/api/admin-api";

import { CourseAnalyticsTab } from "./course-analytics";
import { courseCardFacts, durationLabel, money } from "./course-card";
import { CourseContent } from "./course-content";
import { PublishDialog } from "./course-editors";
import { Metric, StatusPill, editorError } from "./course-parts";
import { WorkspaceSkeleton } from "./course-skeletons";

const TABS = ["content", "analytics"] as const;

/** The address carries the code URL-encoded; a stray % is nobody's course. */
function decoded(code: string) {
  try {
    return decodeURIComponent(code);
  } catch {
    return code;
  }
}

export function CourseWorkspace() {
  const code = decoded(useParams<{ code: string }>().code);
  const query = useGetAdminCoursesQuery();
  const { data: courses, error, isLoading, refetch } = query;
  const course = courses?.find((item) => item.code === code);
  useAdminHeader("courses", "Build the content, set its assessments, and follow its learners", { title: course?.title });
  const [tab, setTab] = useTabParam(TABS, "content");
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<unknown>(null);
  const canPublish = useMayAct("courses.publish");

  if (isLoading) return <WorkspaceSkeleton />;
  const back = <BackLink href="/admin/courses">Back to courses</BackLink>;
  // The editors open over this page: a refresh that fails must not close them.
  if (givesWay(query)) return <div className="space-y-4">{back}<ErrorState error={error} fallback="The course could not be loaded." onRetry={() => refetch()} /></div>;
  if (!course) {
    return (
      <div className="space-y-4">
        {back}
        <div className="rounded-xl border border-dashed border-[#dfe2e8] bg-white px-6 py-14 text-center">
          <h2 className="text-[14px] font-semibold text-[#172033]">Course not found</h2>
          <p className="mt-1 break-words text-[12px] text-[#7b8494]">There is no course with the code “{code}”.</p>
        </div>
      </div>
    );
  }

  const facts = courseCardFacts(course);
  return (
    <div className="min-w-0 space-y-4">
      {back}
      <section className="rounded-xl border border-[#e5e8ee] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.03)]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="break-words text-[18px] font-semibold text-[#151b2b]">{course.title}</h2>
              <StatusPill active={course.published} activeText="Published" inactiveText="Draft" />
            </div>
            <p className="mt-1 break-words text-[11px] text-[#7b8494]">{course.code} · Version {course.version} · {money(course.price_minor)}</p>
          </div>
          {canPublish ? (
            <button
              type="button"
              onClick={() => { setPublishError(null); setPublishing(true); }}
              className={`inline-flex h-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border px-4 text-[12px] font-semibold ${course.published ? "border-[#f1c8c8] text-[#a83d44] hover:bg-[#fff6f6]" : "border-[#c8d8f0] text-[#315c9f] hover:bg-[#f4f7fb]"}`}
            >
              {course.published ? "Unpublish course" : "Publish course"}
            </button>
          ) : null}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Metric label="Modules" value={facts.modules} />
          <Metric label="Lessons" value={facts.lessons} />
          <Metric label="Videos ready" value={`${facts.ready}/${facts.lessons}`} />
          <Metric label="Assessments" value={facts.assessments} />
          <Metric label="Total length" value={durationLabel(facts.seconds)} />
        </div>
      </section>
      {publishError ? <ErrorState error={publishError} fallback={editorError(publishError)} /> : null}

      <AdminTabs
        label="Course sections"
        active={tab}
        onChange={setTab}
        tabs={[{ key: "content", label: "Content" }, { key: "analytics", label: "Analytics" }]}
      />
      {tab === "content" ? <CourseContent course={course} /> : <CourseAnalyticsTab course={course} />}

      {publishing ? <PublishDialog course={course} onClose={() => setPublishing(false)} onError={setPublishError} /> : null}
    </div>
  );
}
