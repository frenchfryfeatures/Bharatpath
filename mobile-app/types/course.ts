/**
 * BharatPath - Course Types
 * Types matching the backend /api/v1/candidate/courses contracts.
 */
import type { AnswerValue, AssessmentState } from '@/utils/assessmentAnswers';

export interface CourseSummary {
  id: string;
  code: string;
  title: string;
  price_minor: number; // In paise (e.g. 49900 = ₹499)
  currency: string;
  purchased: boolean;
  completed: boolean;
  locked: boolean; // True until candidate buys the course
  lessons_total: number;
  lessons_completed: number;
  assessments_total: number; // Required assessments published now
  assessments_passed: number;
  percent_complete: number; // 0 - 100, and 100 only when the course is complete
  contribution_points?: number;
}

export type MediaKind = 'YOUTUBE' | 'UPLOAD';

export interface CourseLesson {
  id: string;
  title: string;
  description: string | null;
  duration_seconds: number;
  media_kind: MediaKind;
  media_url: string | null; // Null while locked; YouTube embed or presigned S3 URL once bought
  position_seconds: number; // Where candidate left off
  completed: boolean;
}

export interface CourseModule {
  id: string;
  title: string;
  lessons: CourseLesson[];
  assessments: AssessmentSummary[]; // After one of its lessons, or at its end. Empty until bought
}

export interface CourseDetail extends CourseSummary {
  modules: CourseModule[];
  course_assessments: AssessmentSummary[]; // After the last module
}

export interface AssessmentSummary {
  id: string;
  title: string;
  anchor_kind: 'LESSON' | 'MODULE' | 'COURSE';
  lesson_id: string | null; // The lesson it follows, when LESSON
  required: boolean;
  state: AssessmentState;
  pass_percent: number;
  attempts_left: number;
  available_at: string | null; // When the next round opens, in COOLDOWN
  best_percent: number | null;
  question_count: number;
}

/** A question as it is asked. It never says which answer is right. */
export interface AssessmentQuestion {
  key: string;
  type: 'SINGLE' | 'MULTI' | 'NUMBER';
  prompt: string;
  options: { key: string; text: string }[];
  unit: string | null;
  marks: number;
}

export interface AttemptQuestions {
  attempt_id: string;
  number: number;
  questions: AssessmentQuestion[];
}

export interface QuestionReview {
  question_key: string;
  correct: boolean;
  correct_answer: AnswerValue;
  reason: string | null;
}

export interface AttemptResult {
  percent: number;
  passed: boolean;
  attempts_left: number;
  available_at: string | null;
  course_completed: boolean;
  review: QuestionReview[] | null; // Null when this assessment does not show its answers yet
}

export interface LessonProgressPayload {
  position_seconds: number;
}

export interface LessonProgressResult {
  lesson_id: string;
  position_seconds: number;
  completed: boolean;
  lessons_total: number;
  lessons_completed: number;
  percent_complete: number;
  course_completed: boolean;
}

export interface CourseCheckoutResult {
  payment_id: string;
  status: string;
  amount_minor: number;
  list_amount_minor: number | null;
  currency: string;
  redirect_url: string | null;
}
