/**
 * Screening questions on the candidate's side: the form's rules, mirrored
 * from `applications.domain.check_screening` on the server, which stays the
 * authority (it re-checks everything and answers 422
 * `screening_answers_invalid` with a problem per question).
 *
 * The same file lives at `frontend/features/jobs/screening.ts` and `mobile-app/utils/screening.ts`, and
 * `frontend/tests/screening-and-batch.test.mjs` runs both copies. No imports,
 * so it loads in a plain VM.
 */

export type ScreeningQuestionType =
  | "YES_NO"
  | "SINGLE_CHOICE"
  | "MULTIPLE_CHOICE"
  | "SHORT_ANSWER"
  | "LONG_ANSWER"
  | "NUMERIC";

/** `BoardJobDetail.screening.questions[]`. YES_NO arrives with Yes/No options. */
export interface CandidateScreeningQuestion {
  id: string;
  question: string;
  type: ScreeningQuestionType | string;
  options: string[];
  mandatory: boolean;
}

export interface CandidateScreening {
  version: string;
  questions: CandidateScreeningQuestion[];
}

/** Text for one-answer questions, a list for multiple choice, null skipped. */
export type ScreeningAnswerValue = string | string[] | null;
export type ScreeningAnswers = Record<string, ScreeningAnswerValue>;

export type ScreeningProblem =
  | "required"
  | "unknown_question"
  | "duplicate_answer"
  | "not_an_option"
  | "expects_one"
  | "expects_list"
  | "too_long"
  | "not_a_number";

export const MAX_SHORT_ANSWER_CHARS = 300;
export const MAX_LONG_ANSWER_CHARS = 3000;
export const MAX_NUMBER_CHARS = 20;

export function isChoiceOne(question: CandidateScreeningQuestion): boolean {
  return question.type === "YES_NO" || question.type === "SINGLE_CHOICE";
}

export function isMultiple(question: CandidateScreeningQuestion): boolean {
  return question.type === "MULTIPLE_CHOICE";
}

export function maxLength(question: CandidateScreeningQuestion): number {
  if (question.type === "LONG_ANSWER") return MAX_LONG_ANSWER_CHARS;
  if (question.type === "NUMERIC") return MAX_NUMBER_CHARS;
  return MAX_SHORT_ANSWER_CHARS;
}

/** Blank text and an empty selection are no answer at all. */
export function isAnswered(value: ScreeningAnswerValue | undefined): boolean {
  if (value === null || value === undefined) return false;
  if (Array.isArray(value)) return value.some((item) => item.trim() !== "");
  return value.trim() !== "";
}

/** What is wrong with one answer, or null. */
export function answerProblem(
  question: CandidateScreeningQuestion,
  value: ScreeningAnswerValue | undefined,
): ScreeningProblem | null {
  if (!isAnswered(value)) return question.mandatory ? "required" : null;
  if (isMultiple(question)) {
    if (!Array.isArray(value)) return "expects_list";
    const chosen = value.map((item) => item.trim()).filter(Boolean);
    if (new Set(chosen).size !== chosen.length) return "not_an_option";
    return chosen.every((item) => question.options.includes(item)) ? null : "not_an_option";
  }
  if (Array.isArray(value)) return "expects_one";
  const text = (value as string).trim();
  if (isChoiceOne(question)) return question.options.includes(text) ? null : "not_an_option";
  if (question.type === "NUMERIC") {
    if (text.length > MAX_NUMBER_CHARS) return "too_long";
    return /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(text) ? null : "not_a_number";
  }
  return text.length > maxLength(question) ? "too_long" : null;
}

export function screeningProblems(
  questions: CandidateScreeningQuestion[],
  answers: ScreeningAnswers,
): Record<string, ScreeningProblem> {
  const problems: Record<string, ScreeningProblem> = {};
  for (const question of questions) {
    const problem = answerProblem(question, answers[question.id]);
    if (problem) problems[question.id] = problem;
  }
  return problems;
}

export function problemMessage(problem: ScreeningProblem | string): string {
  switch (problem) {
    case "required":
      return "This question needs an answer.";
    case "not_an_option":
      return "Choose from the options shown.";
    case "too_long":
      return "That answer is too long.";
    case "not_a_number":
      return "Enter a number.";
    case "expects_one":
      return "Choose one option.";
    case "expects_list":
      return "Choose one or more options.";
    default:
      return "Check this answer.";
  }
}

/** The request body's `screening`, in the order the questions are asked. */
export function toSubmission(screening: CandidateScreening, answers: ScreeningAnswers) {
  return {
    version: screening.version,
    answers: screening.questions.map((question) => {
      const value = answers[question.id];
      if (!isAnswered(value)) return { question_id: question.id, value: null };
      return {
        question_id: question.id,
        value: Array.isArray(value)
          ? value.map((item) => item.trim()).filter(Boolean)
          : (value as string).trim(),
      };
    }),
  };
}

/**
 * The answers that still make sense after the employer changed the questions.
 *
 * Kept: an answer whose question id is still asked with the same type, and
 * whose choices are still offered (a multiple-choice answer keeps the
 * choices that survive). Dropped: everything else, so the candidate answers
 * it again. `changed` lists the questions to point out on review: new ones,
 * reworded ones and ones whose answer was dropped.
 */
export function carryOverAnswers(
  before: CandidateScreeningQuestion[],
  after: CandidateScreeningQuestion[],
  answers: ScreeningAnswers,
): { answers: ScreeningAnswers; changed: string[] } {
  const previous = new Map(before.map((question) => [question.id, question]));
  const kept: ScreeningAnswers = {};
  const changed: string[] = [];
  for (const question of after) {
    const old = previous.get(question.id);
    const value = answers[question.id];
    if (!old || old.type !== question.type) {
      changed.push(question.id);
      continue;
    }
    if (old.question !== question.question || old.mandatory !== question.mandatory) {
      changed.push(question.id);
    }
    if (!isAnswered(value)) continue;
    if (Array.isArray(value)) {
      const still = value.filter((item) => question.options.includes(item));
      if (still.length) kept[question.id] = still;
      if (still.length !== value.length && !changed.includes(question.id)) {
        changed.push(question.id);
      }
      continue;
    }
    if (answerProblem(question, value) === null) {
      kept[question.id] = value;
    } else if (!changed.includes(question.id)) {
      changed.push(question.id);
    }
  }
  return { answers: kept, changed };
}

/** The `screening` of `POST /candidate/applications`. */
export type ScreeningSubmission = ReturnType<typeof toSubmission>;

/** A readable answer for a chat bubble or a review list. */
/** An answer as the chat shows it. A required question with no answer has
 * not been skipped (it can't be): it is still to answer. */
export function describeAnswer(value: ScreeningAnswerValue | undefined, mandatory = false): string {
  if (!isAnswered(value)) return mandatory ? "Not answered yet" : "Skipped";
  return Array.isArray(value) ? value.join(", ") : (value as string).trim();
}
