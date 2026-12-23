/**
 * Answering a course assessment: what counts as answered, what is sent, and how a state,
 * a wait or an answer is said.
 *
 * Nothing here decides whether an answer is right. A number is sent exactly as it was typed:
 * the server reads it, and refuses one it cannot read (`assessment_answer_invalid`).
 *
 * This file exists twice, as `frontend/features/student/courses/assessment-answers.ts` and
 * `mobile-app/utils/assessmentAnswers.ts`, and the copies must stay identical:
 * `mobile-app/tests/assessment-answers.cjs` fails if they differ. It imports nothing, so that
 * test can run it as it is.
 */

export type AssessmentState = 'LOCKED' | 'AVAILABLE' | 'COOLDOWN' | 'PASSED';
export type AnswerValue = string | string[];
export type DraftAnswers = Record<string, AnswerValue>;

export interface QuestionShape {
  key: string;
  type: 'SINGLE' | 'MULTI' | 'NUMBER';
}

export interface AnswerChoices {
  options: { key: string; text: string }[];
  unit: string | null;
}

const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const DAY_HOURS = 24;

export function isAnswered(question: QuestionShape, value: AnswerValue | undefined): boolean {
  if (value === undefined) return false;
  return typeof value === 'string' ? value.trim() !== '' : value.length > 0;
}

/** The answer after an option is pressed: one choice is replaced, one of several is added or taken off. */
export function toggleChoice(
  question: QuestionShape,
  current: AnswerValue | undefined,
  optionKey: string,
): AnswerValue {
  if (question.type !== 'MULTI') return optionKey;
  const chosen = Array.isArray(current) ? current : [];
  return chosen.includes(optionKey)
    ? chosen.filter((key) => key !== optionKey)
    : [...chosen, optionKey];
}

/** What is sent: the answered questions of this attempt and nothing else, each as it was given. */
export function buildSubmission(questions: QuestionShape[], draft: DraftAnswers): DraftAnswers {
  const answers: DraftAnswers = {};
  for (const question of questions) {
    const value = draft[question.key];
    if (value !== undefined && isAnswered(question, value)) answers[question.key] = value;
  }
  return answers;
}

/** The questions with no answer yet, in the order they are asked. */
export function unansweredKeys(questions: QuestionShape[], draft: DraftAnswers): string[] {
  return questions
    .filter((question) => !isAnswered(question, draft[question.key]))
    .map((question) => question.key);
}

/** "now", "in 12m", "in 3h 20m" or "in 1d 4h". Rounded up, so it never says a time that is too early. */
export function cooldownLabel(availableAt: string, now: Date): string {
  const minutes = Math.ceil((Date.parse(availableAt) - now.getTime()) / MINUTE_MS);
  if (!(minutes > 0)) return 'now';
  if (minutes < HOUR_MINUTES) return `in ${minutes}m`;
  if (minutes < DAY_HOURS * HOUR_MINUTES) {
    const rest = minutes % HOUR_MINUTES;
    return `in ${Math.floor(minutes / HOUR_MINUTES)}h${rest ? ` ${rest}m` : ''}`;
  }
  const hours = Math.ceil(minutes / HOUR_MINUTES);
  const rest = hours % DAY_HOURS;
  return `in ${Math.floor(hours / DAY_HOURS)}d${rest ? ` ${rest}h` : ''}`;
}

export function stateLabel(state: AssessmentState): string {
  if (state === 'LOCKED') return 'Locked';
  if (state === 'COOLDOWN') return 'Try again later';
  return state === 'PASSED' ? 'Passed' : 'Ready';
}

export function attemptsLabel(left: number): string {
  if (left <= 0) return 'No attempts left';
  return `${left} ${left === 1 ? 'attempt' : 'attempts'} left`;
}

/** An answer in the question's own words: the options' text in the order they were offered, or the number with its unit. */
export function answerText(question: AnswerChoices, value: AnswerValue | undefined): string {
  const given = (Array.isArray(value) ? value : [value ?? '']).filter((key) => key.trim() !== '');
  if (!given.length) return 'Not answered';
  if (!question.options.length) return question.unit ? `${given[0]} ${question.unit}` : given[0];
  return question.options
    .filter((option) => given.includes(option.key))
    .map((option) => option.text)
    .join(', ');
}
