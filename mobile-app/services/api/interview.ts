import { Platform } from 'react-native';
import { uuid } from 'expo-modules-core';
import * as FileSystem from 'expo-file-system/legacy';
import {
  FileSystemUploadType,
  uploadAsync,
} from 'expo-file-system/legacy';
import { apiRequest, ApiError, getBaseUrl } from './client';
import type { CheckoutResponse } from './subscription';
import type { InterviewLanguage } from '@/utils/interviewLanguages';

export type InterviewSessionState =
  | 'CREATED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'EVALUATED'
  | 'ABANDONED'
  | 'FAILED';

export type InterviewUploadState = 'PENDING' | 'UPLOADING' | 'STORED' | 'FAILED';

/** An audio interview, or one with the camera on (2026-12-23). */
export type InterviewMode = 'AUDIO' | 'VIDEO';

export interface InterviewOffer {
  on_sale: boolean;
  price_minor: number | null;
  currency: string;
  will_increase_score: boolean;
  requires_acknowledgement: boolean;
  device_check_passed: boolean;
  device_check_valid_until: string | null;
  /** Audio interviews paid for and not used yet. */
  sessions_available: number;
  open_session_id: string | null;
  open_session_mode?: InterviewMode | null;
  answers_saved?: number;
  questions_total?: number;
  /** null while video interviews are switched off. */
  video?: { price_minor: number | null } | null;
  video_sessions_available?: number;
  /** Boxes already ticked, and the wording each was ticked for. Absent from an older server. */
  agreements?: Partial<Record<InterviewAgreement, string>>;
  /** What to select first when asking for a language. Absent from an older server, which takes none. */
  language?: InterviewLanguage;
}

export type InterviewAgreement = 'AUDIO_PRIVACY' | 'VIDEO_PRIVACY' | 'VIDEO_RECORDING' | 'SCORE_NOTICE';

/** What a student agrees to before the camera is used, in our server's words. */
export interface VideoConsent {
  version: string;
  statements: string[];
  confirmations: string[];
}

/** How this interview's camera is used; null for audio, or once turned off. */
export interface InterviewCamera {
  photo_interval_seconds: number;
  max_photos: number;
  max_photo_bytes: number;
}

export interface DeviceCheckReadings {
  mic_ok: boolean;
  audio_out_ok: boolean;
  probe_id?: string;
  upload_elapsed_ms?: number;
  storage_mb: number | null;
  quiet_env_ok: boolean;
}

export interface DeviceCheckResult {
  id: string;
  passed: boolean;
  failures: string[];
  rule_version: string;
  checked_at: string;
  valid_until: string | null;
}

export interface InterviewQuestion {
  index: number;
  code: string;
  key?: string | null;
  audio_offered?: boolean;
  prompt: string;
  preparation_seconds: number;
  answer_seconds: number;
  looking_for: string | null;
}

export interface InterviewAnswer {
  question_index: number;
  upload_state: InterviewUploadState;
  duration_ms: number | null;
  uploaded_at: string | null;
}

export interface InterviewSession {
  id: string;
  session_number: number;
  mode?: InterviewMode;
  camera?: InterviewCamera | null;
  state: InterviewSessionState;
  question_set_code: string;
  question_set_title: string;
  question_set_version: string;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  questions_total?: number;
  questions: InterviewQuestion[];
  answers: InterviewAnswer[];
}

export interface InterviewSessionSummary {
  id: string;
  session_number: number;
  mode?: InterviewMode;
  state: InterviewSessionState;
  question_set_code: string;
  created_at: string;
  completed_at: string | null;
}

export interface AnswerUploadTicket {
  url: string;
  method: 'PUT';
  expires_in_seconds: number;
  max_bytes: number;
  max_duration_ms: number;
  accepted_types: string[];
}

export type FeedbackLevel = 'STRONG' | 'DEVELOPING' | 'FOCUS_AREA';

type Insight = { observation: string; question_codes: string[] };
type StarPart = { status: "Present" | "Partial" | "Missing"; observation: string };

export type AnswerCoach = {
  question_code: string;
  evidence: string | null;
  strength: string | null;
  gap: string | null;
  interviewer_perspective: string;
  next_step: string;
  improved_answer: string;
  follow_up: string;
  star: Record<"situation" | "task" | "action" | "result", StarPart> | null;
  role_skills: { name: string; level: FeedbackLevel; reasoning: string }[];
};

export type Coaching = {
  dimensions: Record<string, Insight>;
  summary: string;
  strengths: Insight[];
  priorities: Insight[];
  practice_plan: string[];
  answers: AnswerCoach[];
};

/** What the photos showed. Its status is its own: the answers' feedback never
 * waits for it. */
export interface OnCamera {
  status: 'PENDING' | 'READY' | 'NOT_ENOUGH' | 'FAILED' | 'REMOVED';
  photos_reviewed: number;
  simulated?: boolean;
  top_fix: string | null;
  areas: {
    code: string;
    label: string;
    evidence?: string;
    practice?: string;
    level: FeedbackLevel | null;
    issues: {
      frequency?: string;
      code: string;
      seen: string;
      why: string;
      fix: string;
      question_indexes: number[];
      example: string | null;
    }[];
  }[];
  noticed: { code: string; text: string; question_indexes: number[] }[];
}

export interface InterviewReport {
  coaching?: Coaching | null;
  on_camera?: OnCamera | null;
  session_id: string;
  status: 'PENDING' | 'READY' | 'FAILED';
  failure_reason: string | null;
  evaluated_at: string | null;
  report_version: string | null;
  dimensions: {
    code: string;
    key: string;
    label: string;
    level: FeedbackLevel;
    what_good_looks_like: string;
  }[];
  strengths: string[];
  focus_areas: string[];
  questions: {
    index: number;
    code: string;
    prompt: string;
    looking_for: string;
    transcript: string;
    spoken: boolean;
    levels?: Record<string, FeedbackLevel>;
    comment: string | null;
  }[];
}


let deviceScope: string | undefined;
export function resetInterviewDeviceScope() {
  deviceScope = uuid.v4();
}

function deviceHeaders() {
  deviceScope ??= uuid.v4();
  return { 'X-Interview-Device': deviceScope };
}

export const getInterviewOffer = () =>
  apiRequest<InterviewOffer>('/candidate/interview/offer', { headers: deviceHeaders() });

export const getVideoConsent = () =>
  apiRequest<VideoConsent>('/candidate/interview/video-consent');

/**
 * Saves a box the student ticked and went ahead with, so it is not shown again
 * (2026-12-24). The server keeps the time; nothing on screen says so. It throws
 * when it could not be saved.
 *
 * An app older than the server's wording cannot save it. It goes on, and asks
 * again next time. The recording terms are the server's own words, so for those
 * a change means reading them again.
 */
export async function agreeToInterview(kind: InterviewAgreement, version: string): Promise<void> {
  try {
    await apiRequest<void>('/candidate/interview/agreements', {
      method: 'POST',
      body: { kind, version, accepted: true },
    });
  } catch (caught) {
    const older = caught instanceof ApiError && caught.code === 'interview_agreement_changed';
    if (kind === 'VIDEO_RECORDING' || !older) throw caught;
  }
}

/** `video` is the consent version agreed to, and makes it a video interview. */
export const checkoutInterviewSession = (
  acknowledgeNoScoreIncrease: boolean = false,
  video?: { consentVersion: string }
) =>
  apiRequest<CheckoutResponse>('/candidate/interview/checkout', {
    method: 'POST',
    headers: deviceHeaders(),
    body: {
      acknowledge_no_score_increase: acknowledgeNoScoreIncrease,
      ...(video ? { mode: 'VIDEO', consent_version: video.consentVersion } : {}),
    },
  });

export const recordDeviceCheck = (readings: DeviceCheckReadings) =>
  apiRequest<DeviceCheckResult>('/candidate/interview/device-checks', {
    method: 'POST',
    headers: deviceHeaders(),
    body: readings,
  });

/**
 * With nothing given this is an audio interview, as it always was. An
 * unfinished interview is returned whatever was asked for, so read `camera`
 * from the answer.
 */
export const startInterviewSession = (
  choice?: (
    | { mode: 'VIDEO'; consentVersion: string }
    | { mode: 'AUDIO'; useVideoPurchase?: true }
  ) & { language?: InterviewLanguage }
) =>
  apiRequest<InterviewSession>('/candidate/interview/sessions', {
    method: 'POST',
    headers: deviceHeaders(),
    ...(choice && {
      body: {
        mode: choice.mode,
        ...(choice.mode === 'VIDEO' && { consent_version: choice.consentVersion }),
        ...(choice.mode === 'AUDIO' && choice.useVideoPurchase && { use_video_purchase: true }),
        ...(choice.language && { language: choice.language }),
      },
    }),
  });

export const listInterviewSessions = () =>
  apiRequest<InterviewSessionSummary[]>('/candidate/interview/sessions');

export const getInterviewSession = (sessionId: string) =>
  apiRequest<InterviewSession>(`/candidate/interview/sessions/${sessionId}`);

export const issueAnswerUpload = (sessionId: string, questionIndex: number) =>
  apiRequest<AnswerUploadTicket>(
    `/candidate/interview/sessions/${sessionId}/answers/${questionIndex}/upload`,
    { method: 'POST' }
  );

export function reachableStorageUrl(url: string): string {
  try {
    const backendHost = new URL(getBaseUrl()).hostname;
    if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(backendHost)) {
      return url.replace('localhost', backendHost).replace('127.0.0.1', backendHost);
    }
    const tunnelMatch = /^([a-z0-9-]+)-\d+\.exp\.direct$/i.exec(backendHost);
    if (tunnelMatch) {
      const parsed = new URL(url);
      if ((parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') && parsed.port) {
        parsed.protocol = 'https:';
        parsed.hostname = `${tunnelMatch[1]}-${parsed.port}.exp.direct`;
        parsed.port = '';
        return parsed.toString();
      }
    }
  } catch {
    // Fall back to original URL
  }
  return url;
}

export async function testInterviewUpload() {
  const probe = await apiRequest<{ id: string; url: string; size_bytes: number }>(
    '/candidate/interview/device-checks/upload', { method: 'POST', headers: deviceHeaders() }
  );
  const url = reachableStorageUrl(probe.url);
  const timeoutMs = 12_000;
  let elapsed: number;
  if (Platform.OS === 'web') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const started = performance.now();
      const response = await fetch(url, {
        method: 'PUT', body: new Uint8Array(probe.size_bytes), signal: controller.signal,
      });
      elapsed = Math.max(1, Math.ceil(performance.now() - started));
      if (!response.ok) throw new Error('Interview storage refused the test upload.');
    } finally {
      clearTimeout(timer);
    }
  } else {
    const cache = FileSystem.cacheDirectory;
    if (!cache) throw new Error('The app cache is unavailable for the test upload.');
    const uri = cache + 'interview-probe-' + probe.id;
    try {
      await FileSystem.writeAsStringAsync(uri, '0'.repeat(probe.size_bytes));
      const task = FileSystem.createUploadTask(url, uri, {
        httpMethod: 'PUT',
        uploadType: FileSystemUploadType.BINARY_CONTENT,
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const started = performance.now();
        const response = await Promise.race([
          task.uploadAsync(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              void task.cancelAsync().catch(() => {});
              reject(new Error('The test upload timed out.'));
            }, timeoutMs);
          }),
        ]);
        elapsed = Math.max(1, Math.ceil(performance.now() - started));
        if (!response || response.status < 200 || response.status >= 300) {
          throw new Error('Interview storage refused the test upload.');
        }
      } finally {
        clearTimeout(timer);
      }
    } finally {
      await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
    }
  }
  return { probe_id: probe.id, upload_elapsed_ms: elapsed, kbps: Math.floor(probe.size_bytes * 8 / elapsed) };
}

/**
 * Object storage answers a refusal with XML carrying a machine-readable
 * `<Code>`, which is the difference between "retry" and "the bucket is gone".
 */
function storageRefusal(status: number, body: string): Error {
  const code = /<Code>([^<]+)<\/Code>/.exec(body)?.[1] ?? null;
  if (code === 'NoSuchBucket') {
    return new Error(
      'Audio storage is not set up on this backend (NoSuchBucket). Recreate the buckets and try again.'
    );
  }
  return new Error(
    code
      ? `Audio upload was refused (HTTP ${status} ${code}).`
      : `Audio upload was refused (HTTP ${status}).`
  );
}

export async function putInterviewAudio(
  ticket: Pick<AnswerUploadTicket, 'url'>,
  fileUri: string,
  mimeType: string
): Promise<void> {
  const url = reachableStorageUrl(ticket.url);
  if (Platform.OS !== 'web') {
    const result = await uploadAsync(url, fileUri, {
      httpMethod: 'PUT',
      uploadType: FileSystemUploadType.BINARY_CONTENT,
      headers: { 'Content-Type': mimeType },
    });
    if (result.status < 200 || result.status >= 300) {
      throw storageRefusal(result.status, result.body ?? '');
    }
    return;
  }

  const local = await fetch(fileUri);
  const response = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': mimeType },
    body: await local.blob(),
  });
  if (!response.ok) {
    throw storageRefusal(response.status, await response.text());
  }
}

export const completeInterviewAnswer = (
  sessionId: string,
  questionIndex: number,
  durationMs: number
) =>
  apiRequest<InterviewAnswer & { looking_for: string | null }>(
    `/candidate/interview/sessions/${sessionId}/answers/${questionIndex}/complete`,
    { method: 'POST', body: { duration_ms: durationMs } }
  );

/** One link per photo, in order; none when this answer's are already in. */
export const issueAnswerPhotos = (sessionId: string, questionIndex: number, sizes: number[]) =>
  apiRequest<{ urls: string[]; method: 'PUT'; expires_in_seconds: number }>(
    `/candidate/interview/sessions/${sessionId}/answers/${questionIndex}/photos/upload`,
    { method: 'POST', body: { sizes } }
  );

/** The phone has sent what it could. Also called for an answer with no photos. */
export const completeAnswerPhotos = (sessionId: string, questionIndex: number, cameraOffSeconds: number) =>
  apiRequest<void>(
    `/candidate/interview/sessions/${sessionId}/answers/${questionIndex}/photos/complete`,
    { method: 'POST', body: { camera_off_seconds: cameraOffSeconds } }
  );

/** What the review saw in the answers given so far, to say during the next one. */
export const getCameraTips = async (sessionId: string) =>
  (await apiRequest<{ tips: { code: string; text: string }[] }>(`/candidate/interview/sessions/${sessionId}/camera/tips`)).tips;

/** Withdraws the consent: the photos are deleted and the interview goes on as audio. */
export const turnInterviewCameraOff = (sessionId: string) =>
  apiRequest<void>(`/candidate/interview/sessions/${sessionId}/camera`, { method: 'DELETE' });

export const getNextInterviewQuestion = (sessionId: string) =>
  apiRequest<InterviewSession>(`/candidate/interview/sessions/${sessionId}/next-question`, {
    method: 'POST',
    // The server hears the last answer, then writes the question.
    timeoutMs: 60_000,
  });

export interface InterviewQuestionAudio {
  url: string;
  expires_in_seconds: number;
  mime: string;
}

const QUESTION_AUDIO_FALLBACK_PROBLEMS = [
  { status: 409, code: 'interview_question_audio_not_offered' },
  { status: 503, code: 'interview_question_audio_unavailable' },
] as const;

/** The presigned audio link needs no auth header. */
export async function getInterviewQuestionAudio(sessionId: string, questionIndex: number) {
  try {
    return await apiRequest<InterviewQuestionAudio>(
      `/candidate/interview/sessions/${sessionId}/questions/${questionIndex}/audio`,
      { expectedProblems: QUESTION_AUDIO_FALLBACK_PROBLEMS }
    );
  } catch (caught) {
    if (caught instanceof ApiError && QUESTION_AUDIO_FALLBACK_PROBLEMS.some(
      ({ status, code }) => status === caught.status && code === caught.code
    )) {
      return null;
    }
    throw caught;
  }
}

export const finishInterviewEarly = (sessionId: string, saved: number) =>
  apiRequest<void>(`/candidate/interview/sessions/${sessionId}/finish-early`, {
    method: 'POST', body: { expected_saved: saved },
  });

export const completeInterviewSession = (sessionId: string) =>
  apiRequest<InterviewSession>(`/candidate/interview/sessions/${sessionId}/complete`, {
    method: 'POST',
  });

export const getInterviewReport = (sessionId: string) =>
  apiRequest<InterviewReport>(`/candidate/interview/sessions/${sessionId}/report`);

const ERROR_MESSAGES: Record<string, string> = {
  interview_device_check_required: 'Run and pass the device check before paying.',
  interview_purchase_required: 'A confirmed interview purchase is required.',
  interview_no_score_increase_unacknowledged:
    'Confirm that this practice session will not increase your Bharatpath Score.',
  interview_answer_not_uploaded: 'The audio did not reach storage. Try sending it again.',
  answer_too_small: 'That recording is too short to be an answer. Record it again.',
  answer_too_large: 'That recording is too long to send. Record a shorter answer.',
  answer_not_audio: 'The recording did not arrive as audio. Record it again.',
  answer_duration_out_of_range: 'An answer must be between 1 second and 2 minutes long.',
  interview_answer_already_stored: 'This answer is already safely stored.',
  interview_answers_missing: 'Every answer must finish uploading before the session can end.',
  interview_session_not_completed: 'The report is available after all six answers are stored.',
  interview_progress_changed: 'Your saved answers changed. Review your progress and try again.',
  interview_video_not_offered: 'Video interviews are not available right now. You can do an audio interview.',
  interview_video_consent_required: 'Read and agree to the video interview terms first.',
  interview_agreement_changed: 'The terms changed. Read them and agree again.',
  network_error: 'Cannot reach BharatPath. Check your connection and try again.',
};

export function interviewErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    return ERROR_MESSAGES[error.code] || error.problem.title || fallback;
  }
  return error instanceof Error && error.message ? error.message : fallback;
}
