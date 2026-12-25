/**
 * An employer's AI Interview, for the student who takes it (2026-12-24).
 * `backend/app/modules/ai_interviews`, `/candidate/ai-interviews`.
 */
import { ApiError, apiRequest } from './client';
import { putInterviewAudio } from './interview';
import type { AskedQuestion, Trouble } from '@/utils/interviewRun';
import { whyFailed, type InterviewKind, type InterviewState } from '@/utils/interviewWords';

/** An invitation, as the list shows it. */
export interface MyAiInterviewSummary {
  id: string;
  state: InterviewState;
  offered_kind: InterviewKind;
  /** Set once started: a student may answer a video interview in audio. */
  kind: InterviewKind | null;
  job_id: string;
  job_title: string | null;
  employer_name: string | null;
  employer_logo_url: string | null;
  invited_at: string;
  expires_at: string;
  finish_by: string | null;
  submitted_at: string | null;
}

/** What is agreed to for this company, in the server's words. */
export interface InterviewConsent {
  kind: InterviewKind;
  version: string;
  statements: string[];
  confirmations: string[];
}

export interface MyAiInterview extends MyAiInterviewSummary {
  consents: InterviewConsent[];
  questions_total: number;
  answer_seconds: number;
  read_seconds: number;
  finish_hours: number;
  can_continue: boolean;
  questions: AskedQuestion[];
  resume_at: number | null;
}

const BASE = '/candidate/ai-interviews';
/** A lost connection should be noticed, not waited on. */
const SOON = 20_000;
/** Listening to the last answer and writing a question takes a while. */
const WRITING = 90_000;
/** An iPhone's own video file is read by the server as MP4 too. */
const MIME: Record<InterviewKind, string> = { VIDEO: 'video/mp4', AUDIO: 'audio/mp4' };

const at = (id: string, index: number) => `${BASE}/${id}/questions/${index}`;

export const listMyAiInterviews = async () =>
  (await apiRequest<{ items: MyAiInterviewSummary[] }>(BASE)).items;

export const getMyAiInterview = (id: string) => apiRequest<MyAiInterview>(`${BASE}/${id}`);

export const declineAiInterview = (id: string) =>
  apiRequest<MyAiInterview>(`${BASE}/${id}/decline`, { method: 'POST' });

export const startAiInterview = (id: string, kind: InterviewKind, consentVersion: string) =>
  apiRequest<MyAiInterview>(`${BASE}/${id}/start`, {
    method: 'POST',
    body: { kind, consent_version: consentVersion },
  });

export const nextQuestion = (id: string) =>
  apiRequest<MyAiInterview>(`${BASE}/${id}/next-question`, { method: 'POST', timeoutMs: WRITING });

/** Recording has started, and has finished. */
export const beginAnswer = (id: string, index: number) =>
  apiRequest<MyAiInterview>(`${at(id, index)}/begin`, { method: 'POST', timeoutMs: SOON });

export const endAnswer = (id: string, index: number) =>
  apiRequest<MyAiInterview>(`${at(id, index)}/recorded`, { method: 'POST', timeoutMs: SOON });

/** Uploads one answer, and only then says it is there. */
export async function sendAnswer(
  id: string,
  { index, uri, durationMs, kind }: { index: number; uri: string; durationMs: number; kind: InterviewKind },
) {
  const ticket = await apiRequest<{ url: string; max_bytes: number }>(`${at(id, index)}/upload`, {
    method: 'POST',
    timeoutMs: SOON,
  });
  await putInterviewAudio(ticket, uri, MIME[kind]);
  await apiRequest<MyAiInterview>(at(id, index), {
    method: 'PUT',
    body: { duration_ms: durationMs },
    timeoutMs: SOON,
  });
}

const NO_VOICE = [{ status: 503, code: 'interview_question_audio_unavailable' }] as const;

/** The question read aloud, or null when it can only be shown. */
export async function getQuestionVoice(id: string, index: number): Promise<{ url: string } | null> {
  try {
    return await apiRequest<{ url: string }>(`${at(id, index)}/audio`, { expectedProblems: NO_VOICE });
  } catch (error) {
    if (codeOf(error) === NO_VOICE[0].code) return null;
    throw error;
  }
}

export const codeOf = (error: unknown): string => (error instanceof ApiError ? error.code : '');

export const whyItFailed = (error: unknown): Trouble => whyFailed({ data: { code: codeOf(error) } });

const MESSAGES: Record<string, string> = {
  ai_interview_not_found: 'This interview is no longer available.',
  ai_interview_not_open: 'This interview is no longer open.',
  ai_interview_kind_not_offered: 'This interview is answered in audio.',
};

export const aiInterviewError = (error: unknown, fallback: string): string => MESSAGES[codeOf(error)] ?? fallback;
