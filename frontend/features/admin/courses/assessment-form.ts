/**
 * The assessment editor's state, without React.
 *
 * The reasons an assessment cannot be published are the server's codes
 * (`assessment_domain.publish_issues`), so what the editor warns about and what
 * the server refuses are said in the same words. The server stays the authority.
 */

import type { AssessmentDefinition, AssessmentQuestion, MarksMode } from "@/store/api/admin-api";

export type QuestionType = "SINGLE" | "MULTI" | "NUMBER";
export type EditorQuestion = {
  key: string;
  type: QuestionType;
  prompt: string;
  marks: number | null;
  reason: string;
  options: Array<{ key: string; text: string }>;
  /** Option keys. SINGLE holds at most one. */
  correct: string[];
  /** Typed text, never a JavaScript number: 12.50 must stay 12.50. */
  value: string;
  tolerance: string;
  toleranceKind: "ABSOLUTE" | "PERCENT";
  unit: string;
};

export const MAX_QUESTIONS = 50;
export const MAX_OPTIONS = 10;

/** One past the highest number in use, so a key never moves to another question. */
export function nextKey(existing: string[], prefix: "q" | "o"): string {
  const numbers = existing.map((key) => Number(key.startsWith(prefix) ? key.slice(1) : NaN)).filter(Number.isInteger);
  return `${prefix}${Math.max(0, ...numbers) + 1}`;
}

const blankOptions = () => [{ key: "o1", text: "" }, { key: "o2", text: "" }];
const noNumber = { value: "", tolerance: "", toleranceKind: "ABSOLUTE", unit: "" } as const;

export function addQuestion(questions: EditorQuestion[], type: QuestionType): EditorQuestion[] {
  return [
    ...questions,
    {
      key: nextKey(questions.map((item) => item.key), "q"),
      type,
      prompt: "",
      marks: null,
      reason: "",
      options: type === "NUMBER" ? [] : blankOptions(),
      correct: [],
      ...noNumber,
    },
  ];
}

export function moveQuestion(questions: EditorQuestion[], from: number, to: number): EditorQuestion[] {
  if (from === to || !questions[from] || !questions[to]) return questions;
  const next = [...questions];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function changeType(question: EditorQuestion, type: QuestionType): EditorQuestion {
  if (question.type === type) return question;
  const options = type === "NUMBER" ? [] : question.options.length ? question.options : blankOptions();
  return { ...question, type, options, correct: [], ...noNumber };
}

export function addOption(question: EditorQuestion): EditorQuestion {
  if (question.options.length >= MAX_OPTIONS) return question;
  const key = nextKey(question.options.map((item) => item.key), "o");
  return { ...question, options: [...question.options, { key, text: "" }] };
}

/** Also clears it as the answer: a key pointing at nothing would mark everyone wrong. */
export function removeOption(question: EditorQuestion, optionKey: string): EditorQuestion {
  return {
    ...question,
    options: question.options.filter((item) => item.key !== optionKey),
    correct: question.correct.filter((key) => key !== optionKey),
  };
}

export function setCorrect(question: EditorQuestion, optionKey: string, on: boolean): EditorQuestion {
  if (question.type === "SINGLE") return { ...question, correct: on ? [optionKey] : [] };
  const others = question.correct.filter((key) => key !== optionKey);
  return { ...question, correct: on ? [...others, optionKey] : others };
}

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;

function questionIssues(question: EditorQuestion, mode: MarksMode): string[] {
  const found: string[] = [];
  if (!question.prompt.trim()) found.push("text_missing");
  if (mode === "MANUAL") {
    if (question.marks === null) found.push("manual_marks_missing");
    else if (question.marks < 1 || question.marks > 100) found.push("marks_out_of_range");
  }
  if (question.type === "NUMBER") {
    if (question.tolerance.trim().startsWith("-")) found.push("number_tolerance_negative");
    return found;
  }
  const keys = new Set(question.options.map((item) => item.key));
  if (question.options.some((item) => !item.text.trim())) found.push("text_missing");
  if (question.options.length < 2) found.push("question_needs_two_options");
  if (keys.size !== question.options.length) found.push("duplicate_option_key");
  if (!question.correct.length) found.push("no_correct_answer");
  else if (question.correct.some((key) => !keys.has(key))) found.push("correct_not_an_option");
  return found;
}

/** Why this cannot be published, each reason once. Empty means it can. */
export function issues(questions: EditorQuestion[], mode: MarksMode): string[] {
  const found: string[] = [];
  if (!questions.length) found.push("no_questions");
  if (questions.length > MAX_QUESTIONS) found.push("too_many_questions");
  if (new Set(questions.map((item) => item.key)).size !== questions.length) found.push("duplicate_question_key");
  for (const question of questions) found.push(...questionIssues(question, mode));
  return [...new Set(found)];
}

const ISSUE_TEXT: Record<string, string> = {
  no_questions: "Add at least one question.",
  too_many_questions: `Use ${MAX_QUESTIONS} questions or fewer.`,
  duplicate_question_key: "Two questions share an internal key. Remove one and add it again.",
  text_missing: "A question or an option has no text.",
  manual_marks_missing: "Marks are set by hand, and a question has none.",
  marks_out_of_range: "Marks for a question run from 1 to 100.",
  question_needs_two_options: "A choice question needs at least two options.",
  duplicate_option_key: "Two options share an internal key. Remove one and add it again.",
  no_correct_answer: "A question has no correct answer ticked.",
  correct_not_an_option: "The correct answer is not one of the options.",
  number_tolerance_negative: "The allowed difference cannot be negative.",
  anchor_inactive: "The lesson or module it follows is switched off, or has no playable video yet.",
};

export function issueText(code: string): string {
  return ISSUE_TEXT[code] ?? code;
}

/** Why even a draft cannot be saved, or null. A draft may be unfinished; a number has to be one. */
export function unsavable(questions: EditorQuestion[]): string | null {
  for (const [index, question] of questions.entries()) {
    if (question.type !== "NUMBER") continue;
    if (!NUMBER.test(question.value.trim())) return `Question ${index + 1}: enter the correct number, using digits only.`;
    if (question.tolerance.trim() && !NUMBER.test(question.tolerance.trim())) return `Question ${index + 1}: the allowed difference must be a number.`;
  }
  return null;
}

export function toDefinition(mode: MarksMode, questions: EditorQuestion[]): AssessmentDefinition {
  return {
    marks_mode: mode,
    questions: questions.map((question): AssessmentQuestion => {
      const shared = { key: question.key, prompt: question.prompt, marks: question.marks, reason: question.reason.trim() || null };
      if (question.type === "NUMBER") {
        return {
          ...shared,
          type: "NUMBER",
          value: question.value.trim(),
          tolerance: question.tolerance.trim() || "0",
          tolerance_kind: question.toleranceKind,
          unit: question.unit.trim() || null,
        };
      }
      return question.type === "SINGLE"
        ? { ...shared, type: "SINGLE", options: question.options, correct: question.correct[0] ?? "" }
        : { ...shared, type: "MULTI", options: question.options, correct: question.correct };
    }),
  };
}

export function fromDefinition(definition: AssessmentDefinition): { mode: MarksMode; questions: EditorQuestion[] } {
  return {
    mode: definition.marks_mode,
    questions: definition.questions.map((question): EditorQuestion => {
      const shared = { key: question.key, type: question.type, prompt: question.prompt, marks: question.marks, reason: question.reason ?? "" };
      if (question.type === "NUMBER") {
        return {
          ...shared,
          options: [],
          correct: [],
          value: question.value,
          tolerance: question.tolerance,
          toleranceKind: question.tolerance_kind,
          unit: question.unit ?? "",
        };
      }
      const correct = question.type === "SINGLE" ? [question.correct].filter(Boolean) : question.correct;
      return { ...shared, options: question.options, correct, ...noNumber };
    }),
  };
}

/** Each weight as a percentage of them all, to one decimal. */
export function shares(weights: number[]): number[] {
  const sum = weights.reduce((total, weight) => total + weight, 0);
  return weights.map((weight) => (sum ? Math.round((1000 * weight) / sum) / 10 : 0));
}

/** What the server gives an item nobody has weighted (`course_progress_for`): half rounds up, never below 1. */
export function averageWeight(weights: number[]): number {
  if (!weights.length) return 1;
  return Math.max(1, Math.round(weights.reduce((total, weight) => total + weight, 0) / weights.length));
}
