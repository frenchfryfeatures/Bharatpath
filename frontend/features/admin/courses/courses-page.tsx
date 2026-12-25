"use client";

/** Every course, as cards. Opening one is where it is built and where its learners are followed. */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BookOpen, ChevronRight, ClipboardCheck, Clock3, Layers, Plus, Video } from "lucide-react";

import { ErrorState } from "@/components/ui";
import { Button } from "@/components/ui/button";
import { CoursesStrip } from "@/features/admin/analytics/strips";
import { useAdminHeader } from "@/features/admin/shared/layout";
import { useMayAct } from "@/features/admin/shared/use-staff";
import { givesWay } from "@/lib/api/error-message";
import { type AdminCourse, useGetAdminCoursesQuery } from "@/store/api/admin-api";

import { courseCardFacts, durationLabel, money } from "./course-card";
import { CourseEditor } from "./course-editors";
import { StatusPill } from "./course-parts";
import { GridSkeleton } from "./course-skeletons";

export function courseHref(code: string) {
  return `/admin/courses/${encodeURIComponent(code)}`;
}

export function CoursesPage() {
  useAdminHeader("courses", "Every course. Open one to build its content and see how its learners are doing");
  const router = useRouter();
  const query = useGetAdminCoursesQuery();
  const { data: courses = [], error, isLoading, refetch } = query;
  const [creating, setCreating] = useState(false);
  const canManage = useMayAct("courses.manage");

  if (isLoading) return <GridSkeleton />;
  if (givesWay(query)) return <ErrorState error={error} fallback="Courses could not be loaded." onRetry={() => refetch()} className="mt-4" />;

  const newCourse = canManage ? (
    <Button type="button" icon={<Plus size={15} />} onClick={() => setCreating(true)}>New course</Button>
  ) : null;

  return (
    <div className="min-w-0 space-y-4">
      {courses.length ? (
        <>
          <CoursesStrip />
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[14px] font-semibold text-[#172033]">{courses.length} course{courses.length === 1 ? "" : "s"}</h2>
            {newCourse}
          </div>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {courses.map((course) => <li key={course.code} className="min-w-0"><CourseCard course={course} /></li>)}
          </ul>
        </>
      ) : (
        <div className="mt-4 rounded-xl border border-dashed border-[#dfe2e8] bg-white px-6 py-14 text-center">
          <BookOpen className="mx-auto h-8 w-8 text-[#98a0ae]" />
          <h2 className="mt-3 text-[14px] font-semibold text-[#172033]">No courses yet</h2>
          <p className="mx-auto mt-1 max-w-md text-[12px] leading-5 text-[#7b8494]">
            Create a course, then add its modules, lessons and assessments.
          </p>
          {newCourse ? <div className="mt-4 flex justify-center">{newCourse}</div> : null}
        </div>
      )}
      {creating ? <CourseEditor onClose={() => setCreating(false)} onCreated={(code) => router.push(courseHref(code))} /> : null}
    </div>
  );
}

function CourseCard({ course }: { course: AdminCourse }) {
  const facts = courseCardFacts(course);
  const rows = [
    { icon: Layers, label: "Modules", value: facts.modules },
    { icon: Video, label: "Lessons", value: facts.lessons },
    { icon: ClipboardCheck, label: "Assessments", value: facts.assessments },
    { icon: Clock3, label: "Length", value: durationLabel(facts.seconds) },
  ];
  const waiting = facts.lessons - facts.ready;
  return (
    <Link
      href={courseHref(course.code)}
      className="group flex h-full flex-col rounded-xl border border-[#e5e8ee] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.03)] transition-colors hover:border-[#c8d8f0] hover:bg-[#fcfdff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315c9f]"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="line-clamp-2 min-w-0 break-words text-[15px] font-semibold leading-5 text-[#151b2b]">{course.title}</h3>
        <StatusPill active={course.published} activeText="Published" inactiveText="Draft" />
      </div>
      <p className="mt-1 text-[12px] text-[#5f6b80]">{money(course.price_minor)} · Version {course.version}</p>
      <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2.5">
        {rows.map(({ icon: Icon, label, value }) => (
          <div key={label} className="flex min-w-0 items-center gap-2 text-[12px]">
            <Icon size={14} className="shrink-0 text-[#98a0ae]" aria-hidden="true" />
            <dt className="text-[#7b8494]">{label}</dt>
            <dd className="ml-auto truncate font-semibold text-[#344054]">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-auto flex items-center justify-between gap-2 pt-4 text-[12px]">
        <span className={waiting ? "font-medium text-[#9a6b18]" : "text-[#7b8494]"}>
          {!facts.lessons ? "No lessons yet" : waiting ? `${waiting} video${waiting === 1 ? "" : "s"} to upload` : "All videos ready"}
        </span>
        <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-[#315c9f]">Open <ChevronRight size={14} className="transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" /></span>
      </div>
    </Link>
  );
}
