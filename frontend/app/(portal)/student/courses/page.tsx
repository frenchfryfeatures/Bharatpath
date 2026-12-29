"use client";

import Link from "next/link";
import { useState } from "react";
import { BookOpen, ChevronRight, CircleCheck, Clock3, LockKeyhole, RefreshCw, Search, SlidersHorizontal, Sparkles, X } from "lucide-react";

import { useGetStudentCoursesQuery } from "@/store/student";
import { EmptyState, MeterBar, StudentErrorState, StatusChip, interactiveCardClass } from "@/features/student/components";
import { CourseFilterPanel } from "@/features/student/courses/course-filter-panel";
import { courseProgress, isInProgress, listCourses, NO_COURSE_FILTERS, SORT_OPTIONS, STATUS_OPTIONS } from "@/features/student/courses/course-filters";
import { CourseListSkeleton } from "@/features/student/courses/course-skeletons";
import { StudentPage } from "@/features/student/shell";
import { givesWay } from "@/lib/api/error-message";
import { formatMinor } from "@/lib/format/money";

const CHIP = "inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#F0EBFC] px-3 py-1.5 text-[12px] font-semibold leading-[18px] text-[#5F4DB2] transition-colors hover:bg-[#E2D6F2] focus-visible:outline-2 focus-visible:outline-[#5F4DB2]";

export default function CoursesPage() {
  const courses = useGetStudentCoursesQuery();
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(NO_COURSE_FILTERS);
  const [filtering, setFiltering] = useState(false);

  if (courses.isLoading) return <CourseListSkeleton />;

  const gone = givesWay(courses);
  const all = gone ? [] : courses.data ?? [];
  const listed = listCourses(all, search, filters);
  const typed = search.trim();
  const filtered = filters.status !== "all" || filters.sort !== "default";

  return <StudentPage>
    <div className="flex flex-col gap-5">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-[22px] font-semibold text-[#0A1931]">Skill Courses</h1>
        <button type="button" aria-label="Refresh courses" disabled={courses.isFetching} onClick={() => void courses.refetch()} className="grid h-10 w-10 place-items-center rounded-full border border-[#E7E0D4] bg-white text-[#5F4DB2] disabled:opacity-60"><RefreshCw size={18} className={courses.isFetching ? "animate-spin" : ""} /></button>
      </header>
      {courses.error && !gone ? <StudentErrorState variant="inline" error={courses.error} message="Could not refresh courses. Your last results are shown." onRetry={() => void courses.refetch()} /> : null}
      {!gone && courses.data && !courses.data.some((course) => course.purchased) && <section className="rounded-[22px] border border-[#DED0F4] bg-[#FAF5FF] p-5 sm:p-6">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF3C7] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.1em] text-[#9A4C17]"><Sparkles size={13} /> Self-paced videos</span>
        <h2 className="mt-3 text-[22px] font-semibold tracking-[-0.03em] text-[#0A1931]">Learn a new skill</h2>
        <p className="mt-2 max-w-2xl text-[14px] leading-6 text-[#3A4761]">Short video courses you can watch at your own pace. Your place is saved. A course does not change your Bharatpath Score.</p>
      </section>}

      {all.length > 0 && <>
        <section aria-labelledby="course-progress">
          <h2 id="course-progress" className="text-[16px] font-semibold leading-6 tracking-[-0.02em] text-[#0A1931]">Your progress</h2>
          <dl className="mt-2.5 grid grid-cols-3 gap-2.5 sm:gap-3">
            {courseProgress(all).map(({ label, value }) => <div key={label} className="flex min-w-0 flex-col-reverse justify-end gap-0.5 rounded-[16px] border border-[#E7E0D4] bg-white px-3 py-3 sm:px-4">
              <dt className="text-[12px] leading-4 text-[#5F6B80]">{label}</dt>
              <dd className="text-[20px] font-semibold leading-7 text-[#0A1931]">{value}</dd>
            </div>)}
          </dl>
        </section>
        <div className="flex flex-col gap-3">
          <div className="flex gap-2">
            <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-2xl border border-[#E7E0D4] bg-white px-4 transition focus-within:border-[#0A1931]">
              <Search size={16} aria-hidden="true" className="shrink-0 text-[#5F6B80]" />
              <input value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search skill courses" placeholder="Search skill courses…" autoComplete="off" className="min-w-0 flex-1 bg-transparent text-[16px] leading-6 text-[#0A1931] outline-none placeholder:text-[#8891a0] sm:text-[15px]" />
              {search && <button type="button" onClick={() => setSearch("")} aria-label="Clear search" className="-mr-2 grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-[#5F6B80] transition-colors hover:text-[#0A1931] focus-visible:outline-2 focus-visible:outline-[#5F4DB2]"><X size={16} aria-hidden="true" /></button>}
            </label>
            <button type="button" onClick={() => setFiltering(true)} aria-label="Filter skill courses" aria-haspopup="dialog" className={`relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border bg-white transition hover:border-[#C9BEEB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2] ${filtered ? "border-[#C9BEEB] text-[#5F4DB2]" : "border-[#E7E0D4] text-[#0A1931]"}`}>
              <SlidersHorizontal size={18} aria-hidden="true" />
              {filtered && <span className="absolute right-0 top-0 size-2.5 rounded-full border-2 border-white bg-[#5F4DB2]" />}
            </button>
          </div>
          {filtered && <div className="flex flex-wrap gap-2">
            {filters.status !== "all" && <button type="button" aria-label="Remove status filter" onClick={() => setFilters({ ...filters, status: "all" })} className={CHIP}>{STATUS_OPTIONS.find(({ value }) => value === filters.status)?.label}<X size={13} aria-hidden="true" /></button>}
            {filters.sort !== "default" && <button type="button" aria-label="Remove sort order" onClick={() => setFilters({ ...filters, sort: "default" })} className={CHIP}>{SORT_OPTIONS.find(({ value }) => value === filters.sort)?.label}<X size={13} aria-hidden="true" /></button>}
          </div>}
          <p aria-live="polite" className="text-[13px] leading-[18px] text-[#5F6B80] empty:hidden">{typed ? `${listed.length} ${listed.length === 1 ? "course" : "courses"} matching "${typed}"` : ""}</p>
        </div>
      </>}

      {gone ? <StudentErrorState icon={<BookOpen size={22} />} title="Courses unavailable" error={courses.error} fallback="Could not load courses right now." onRetry={() => void courses.refetch()} />
        : listed.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{listed.map((course) => {
          const inProgress = isInProgress(course);
          return <Link
            key={course.id}
            href={`/student/courses/${course.id}`}
            className={`flex flex-col gap-3 rounded-[22px] border border-[#E7E0D4] bg-white p-5 text-[#0A1931] ${interactiveCardClass}`}
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="min-w-0 flex-1 text-[18px] font-semibold leading-6 tracking-[-0.02em] text-[#0A1931]">{course.title}</h2>
              <StatusChip
                tone={course.completed ? "paid" : course.locked ? "waiting" : inProgress ? "progress" : "neutral"}
                icon={course.completed ? <CircleCheck size={12} /> : course.locked ? <LockKeyhole size={12} /> : undefined}
              >
                {course.completed ? "Completed" : course.locked ? formatMinor(course.priceMinor, course.currency) : inProgress ? "In progress" : "Not started"}
              </StatusChip>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-[#5F6B80]"><span className="inline-flex items-center gap-1.5"><BookOpen size={15} /> {course.lessonsTotal} {course.lessonsTotal === 1 ? "lesson" : "lessons"}</span><span className="inline-flex items-center gap-1.5"><Clock3 size={15} /> Self-paced video</span></div>
            {course.purchased ? <div className="pt-1"><div className="mb-2 flex items-center justify-between text-[12px] text-[#5F6B80]"><span className="font-semibold text-[#5F4DB2]">{course.percentComplete}% done</span><span className="text-right">{course.lessonsCompleted} of {course.lessonsTotal} {course.lessonsTotal === 1 ? "lesson" : "lessons"}{course.assessmentsTotal ? ` · ${course.assessmentsPassed} of ${course.assessmentsTotal} ${course.assessmentsTotal === 1 ? "assessment" : "assessments"}` : ""}</span></div><MeterBar value={course.percentComplete} /></div> : null}
            <div className="mt-auto flex items-center justify-between border-t border-[#F0EBDF] pt-3.5 text-[13px] font-semibold text-[#5F4DB2]"><span>{course.completed ? "Review course" : inProgress ? "Continue learning" : course.purchased ? "Start learning" : "View syllabus"}</span><ChevronRight size={17} /></div>
          </Link>;
        })}</div>
        : all.length ? <EmptyState icon={<Search size={22} />} title="No matching courses" message="Try a different search keyword or reset your filters." action={<button type="button" onClick={() => { setSearch(""); setFilters(NO_COURSE_FILTERS); }} className="cursor-pointer rounded-full bg-[#5F4DB2] px-5 py-2.5 text-[13px] font-semibold text-white transition hover:bg-[#4A3E8F] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5F4DB2]">Clear search &amp; filters</button>} />
        : <EmptyState icon={<BookOpen size={22} />} title="No courses available" message="Courses will appear here when they are published." />}
    </div>
    <CourseFilterPanel open={filtering} current={filters} onClose={() => setFiltering(false)} onApply={setFilters} />
  </StudentPage>;
}
