/**
 * BharatPath - Courses Service
 * Integrates with Backend /api/v1/candidate/courses endpoints.
 *
 * The catalogue lists courses on sale and which the candidate owns and has
 * completed. A course does not change the Bharatpath Score: since 2026-12-04
 * the score is read from the resume alone (backend scoring `ADDON_FORMULA`).
 *
 * Pay-first (R13): the catalogue, lesson playback, and checkout need an active
 * subscription. A lapsed subscriber gets 402 ("subscription_required").
 */
import { ApiError, apiRequest } from './client';
import type { DraftAnswers } from '@/utils/assessmentAnswers';
import {
  AttemptQuestions,
  AttemptResult,
  CourseCheckoutResult,
  CourseDetail,
  CourseSummary,
  LessonProgressPayload,
  LessonProgressResult,
} from '@/types/course';

// Backward compatibility alias
export type CourseResponse = CourseSummary;

/**
 * List courses on sale, including purchase state and progress for the current candidate.
 * Behind subscription gate: returns 402 if subscription is missing/lapsed.
 */
export async function listCourses(): Promise<CourseSummary[]> {
  return apiRequest<CourseSummary[]>('/candidate/courses');
}

/**
 * Get full course details including syllabus, modules, and lessons.
 * Media URLs are null if the course is locked.
 */
export async function getCourseDetail(courseId: string): Promise<CourseDetail> {
  const course = await apiRequest<CourseDetail>(`/candidate/courses/${courseId}`);
  // The app can reach a phone before the server that knows assessments is out.
  return {
    ...course,
    assessments_total: course.assessments_total ?? 0,
    assessments_passed: course.assessments_passed ?? 0,
    course_assessments: course.course_assessments ?? [],
    modules: course.modules.map((module) => ({ ...module, assessments: module.assessments ?? [] })),
  };
}

/** Open an attempt. While one is open this returns that one, so leaving and coming back loses nothing. */
export async function startAssessmentAttempt(courseId: string, assessmentId: string): Promise<AttemptQuestions> {
  return apiRequest<AttemptQuestions>(`/candidate/courses/${courseId}/assessments/${assessmentId}/attempts`, {
    method: 'POST',
  });
}

/** Send the answers, each exactly as it was given. The server marks them. */
export async function submitAssessmentAttempt(
  courseId: string,
  assessmentId: string,
  attemptId: string,
  answers: DraftAnswers,
): Promise<AttemptResult> {
  return apiRequest<AttemptResult>(
    `/candidate/courses/${courseId}/assessments/${assessmentId}/attempts/${attemptId}/submit`,
    { method: 'POST', body: { answers } },
  );
}

/** The stable `code` of a refusal, or null when there was no answer to read one from. */
export function assessmentErrorCode(caught: unknown): string | null {
  return caught instanceof ApiError ? caught.code ?? null : null;
}

const ASSESSMENT_MESSAGES: Record<string, string> = {
  assessment_locked: 'Watch the lessons before this assessment first.',
  assessment_cooldown: 'You have used your attempts for now. You can try again when the wait is over.',
  assessment_already_passed: 'You have already passed this assessment.',
  assessment_attempt_not_open: 'This attempt was already submitted. The result is shown with the course.',
  assessment_not_found: 'This assessment no longer exists.',
};

/** Refusals that mean this attempt is over, so the questions close and the course is read again. */
export function attemptIsOver(caught: unknown): boolean {
  return (assessmentErrorCode(caught) ?? '') in ASSESSMENT_MESSAGES;
}

/** What went wrong with a start or a submit, and the question to fix when the server named one. */
export function assessmentProblem(caught: unknown): { questionKey: string | null; message: string } {
  const code = assessmentErrorCode(caught);
  if (code === 'assessment_answer_invalid') {
    const params = (caught as ApiError).problem.params ?? {};
    return {
      questionKey: typeof params.question_key === 'string' ? params.question_key : null,
      message: params.reason === 'not_a_number'
        ? 'Enter a number, for example 12.5'
        : 'One of the answers could not be read. Check it and submit again.',
    };
  }
  return {
    questionKey: null,
    message: ASSESSMENT_MESSAGES[code ?? '']
      ?? coursesErrorMessage(caught, 'Could not reach the server. Your answers are still here, so please try again.'),
  };
}

/**
 * Report watching progress for a lesson.
 * Send every ~15 seconds while playing, and on pause/close.
 * The server decides when a lesson counts as watched (10 seconds after it was first opened).
 */
export async function recordLessonProgress(
  courseId: string,
  lessonId: string,
  positionSeconds: number
): Promise<LessonProgressResult> {
  return apiRequest<LessonProgressResult>(
    `/candidate/courses/${courseId}/lessons/${lessonId}/progress`,
    {
      method: 'POST',
      body: { position_seconds: Math.floor(positionSeconds) } as LessonProgressPayload,
    }
  );
}

/**
 * Initiate checkout to buy a course.
 * Returns a payment intent with a redirect_url or stub payment id.
 */
export async function checkoutCourse(courseId: string): Promise<CourseCheckoutResult> {
  return apiRequest<CourseCheckoutResult>(`/candidate/courses/${courseId}/checkout`, {
    method: 'POST',
  });
}

/** What the profile shows about courses: how many exist and how many are done. */
export interface CourseCounts {
  available: number;
  completed: number;
}

/**
 * Count the courses on offer and the candidate's completed ones.
 * The same two numbers as the web portal's Profile ("4 available · 1
 * completed"). Returns zeros on error (including 402) so callers don't fail.
 */
export async function courseCounts(): Promise<CourseCounts> {
  try {
    const courses = await listCourses();
    return { available: courses.length, completed: courses.filter((c) => c.completed).length };
  } catch {
    return { available: 0, completed: 0 };
  }
}

/** Format seconds into a friendly string (e.g. 600s -> "10 mins", 3660s -> "1h 1m"). */
export function formatCourseDuration(totalSeconds: number): string {
  if (totalSeconds <= 0) return '0 min';
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);

  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h`;
  return `${minutes} mins`;
}

/** Format seconds into mm:ss timer format (e.g. 125s -> "02:05"). */
export function formatTimerSeconds(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

/** Format paise to INR currency string (e.g. 49900 -> "₹499"). */
export function formatPriceINR(paise: number): string {
  const digits = paise % 100 ? 2 : 0;
  return `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

/** Check if an error is 402 Subscription Required */
export function isSubscriptionRequiredError(error: unknown): boolean {
  if (error instanceof ApiError) {
    return error.status === 402 || error.code === 'subscription_required';
  }
  return false;
}

/** Human-friendly error translation for Courses API failures */
export function coursesErrorMessage(caught: unknown, fallback: string): string {
  if (caught instanceof ApiError) {
    if (caught.status === 402 || caught.code === 'subscription_required') {
      return 'Your membership is not active.';
    }
    if (caught.code === 'course_not_purchased') {
      return 'Please unlock this course to access the lessons.';
    }
    if (caught.code === 'course_already_purchased') {
      return 'You already own this course.';
    }
    if (caught.problem?.title) {
      return caught.problem.title;
    }
  }
  return fallback;
}
