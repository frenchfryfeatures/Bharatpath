/** What a course holds, counted once: the grid's cards and the course's own header show the same numbers. */

import type { AdminAssessmentSummary, AdminCourse } from "@/store/api/admin-api";

/** What an assessment follows. */
export type Anchor = { kind: "LESSON" | "MODULE"; id: string } | { kind: "COURSE" };

export type MarksItem = {
  id: string;
  kind: "lesson" | "assessment";
  title: string;
  weight: number | null;
  /** Counts toward the percentage today: a playable video, a published assessment. */
  live: boolean;
};

/** Switched-off modules, lessons and assessments are not counted, nor a lesson inside a module that is off. */
export function courseCardFacts(course: AdminCourse) {
  const modules = course.modules.filter((item) => item.active);
  const lessons = modules.flatMap((item) => item.lessons).filter((item) => item.active);
  return {
    modules: modules.length,
    lessons: lessons.length,
    ready: lessons.filter((item) => item.media_ready).length,
    assessments: course.assessments.filter((item) => item.active).length,
    seconds: lessons.reduce((sum, item) => sum + item.duration_seconds, 0),
  };
}

export function durationLabel(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${minutes % 60}m` : `${minutes} min`;
}

export function money(minor: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(minor / 100);
}

/** The assessments that follow this lesson, this module, or the whole course; switched-off ones included. */
export function assessmentsFor(course: AdminCourse, anchor: Anchor): AdminAssessmentSummary[] {
  return course.assessments.filter((item) => {
    if (item.anchor_kind !== anchor.kind) return false;
    if (anchor.kind === "LESSON") return item.lesson_id === anchor.id;
    if (anchor.kind === "MODULE") return item.module_id === anchor.id;
    return true;
  });
}

/** Everything that can carry marks: the videos, and the assessments a course needs passed. */
export function marksItems(course: AdminCourse): MarksItem[] {
  const lessons = course.modules
    .filter((item) => item.active)
    .flatMap((item) => item.lessons)
    .filter((item) => item.active)
    .map((item): MarksItem => ({ id: item.id, kind: "lesson", title: item.title, weight: item.weight, live: item.media_ready }));
  const assessments = course.assessments
    .filter((item) => item.active && item.required)
    .map((item): MarksItem => ({ id: item.id, kind: "assessment", title: item.title, weight: item.weight, live: item.status === "PUBLISHED" }));
  return [...lessons, ...assessments];
}
