import type { Course } from "@/features/student/types";

/** The course list's search, filter and sort. The same rules as the app's CoursesListScreen.tsx. */

export type CourseStatus = "all" | "in_progress" | "not_started" | "completed" | "locked";
export type CourseSort = "default" | "progress" | "price_asc";
export interface CourseFilters {
  status: CourseStatus;
  sort: CourseSort;
}

export const NO_COURSE_FILTERS: CourseFilters = { status: "all", sort: "default" };

export const STATUS_OPTIONS: { value: CourseStatus; label: string }[] = [
  { value: "all", label: "All courses" },
  { value: "in_progress", label: "In progress" },
  { value: "not_started", label: "Not started" },
  { value: "completed", label: "Completed" },
  { value: "locked", label: "Not purchased" },
];

export const SORT_OPTIONS: { value: CourseSort; label: string }[] = [
  { value: "default", label: "Recommended" },
  { value: "progress", label: "Most progress" },
  { value: "price_asc", label: "Price: Low to high" },
];

export const isInProgress = (course: Course) =>
  course.purchased && !course.completed && (course.percentComplete > 0 || course.lessonsCompleted > 0);

const matches: Record<CourseStatus, (course: Course) => boolean> = {
  all: () => true,
  in_progress: isInProgress,
  not_started: (course) => course.purchased && !course.completed && !isInProgress(course),
  completed: (course) => course.completed,
  locked: (course) => !course.purchased,
};

/** Every word typed has to be in the title or the code. "Recommended" is the server's own order. */
export function listCourses(courses: readonly Course[], search: string, { status, sort }: CourseFilters): Course[] {
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = courses.filter((course) => {
    const text = `${course.title} ${course.code ?? ""}`.toLowerCase();
    return matches[status](course) && words.every((word) => text.includes(word));
  });
  if (sort === "progress") return list.sort((a, b) => b.percentComplete - a.percentComplete);
  if (sort === "price_asc") return list.sort((a, b) => a.priceMinor - b.priceMinor);
  return list;
}

export const courseProgress = (courses: readonly Course[]) => ([
  { label: "Completed", value: courses.filter((course) => course.completed).length },
  { label: "In progress", value: courses.filter(isInProgress).length },
  { label: "Lessons done", value: courses.reduce((total, course) => total + course.lessonsCompleted, 0) },
] as const);
