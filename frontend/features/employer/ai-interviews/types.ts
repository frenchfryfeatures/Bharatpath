/** The server's own shapes (`ai_interviews/schemas.py`). Money is in paise. */
export type InterviewKind = "AUDIO" | "VIDEO";
export type InterviewState =
  | "INVITED"
  | "STARTED"
  | "SUBMITTED"
  | "DECLINED"
  | "CANCELLED"
  | "EXPIRED";

export interface Seats {
  total: number;
  used: number;
  reserved: number;
  remaining: number;
}

/** Audio and video seats are bought, held and used apart. */
export interface KindSeats extends Seats {
  kind: InterviewKind;
}

export interface PackageOffer {
  kind: InterviewKind;
  seats: number;
  price_minor: number;
  tax_inclusive: boolean;
  /** Shown before payment, word for word: the server keeps them with it. */
  terms: string[];
}

export interface EmployerQuestion {
  text: string;
  priority: boolean;
}

export interface JobInterview {
  job_id: string;
  can_buy: boolean;
  cannot_buy_reason: string | null;
  offers: PackageOffer[];
  language: string | null;
  /** Both kinds together; null until something is bought. */
  seats: Seats | null;
  /** Only the kinds that were bought. */
  seats_by_kind: KindSeats[];
  questions: EmployerQuestion[];
  questions_per_interview: number;
  answer_seconds: number;
  max_priority: number;
  price_is_placeholder: boolean;
}

export interface InterviewSummary {
  id: string;
  state: InterviewState;
  offered_kind: InterviewKind;
  kind: InterviewKind | null;
  invited_at: string;
  expires_at: string;
  started_at: string | null;
  submitted_at: string | null;
  ended_at: string | null;
}

export interface ApplicantInterview {
  interview: InterviewSummary | null;
  can_invite: boolean;
  cannot_invite_reason: string | null;
  seats: Seats | null;
  seats_by_kind: KindSeats[];
  /** Null until the interview is finished. Missing from an older server. */
  feedback_status?: FeedbackStatus | null;
}

/** NOT_AGREED: the applicant started before they were told AI writes feedback. */
export type FeedbackStatus = "READY" | "PENDING" | "FAILED" | "NOT_AGREED" | "OFF";
export type EvidenceLevel = "STRONG" | "DEVELOPING" | "FOCUS_AREA";

export interface FeedbackLevel {
  code: string;
  label: string;
  level: EvidenceLevel;
}

export interface FeedbackPoint {
  observation: string;
  questions: number[];
}

export interface FeedbackAnswer {
  index: number;
  prompt: string;
  priority: boolean;
  answered: boolean;
  transcript: string | null;
  /** Null, with all below it, for an answer that was not assessed. */
  comment: string | null;
  levels: FeedbackLevel[];
  evidence: string | null;
  strength: string | null;
  gap: string | null;
  what_it_shows: string | null;
  follow_up: string | null;
  star: { name: string; status: "Present" | "Partial" | "Missing"; observation: string }[];
  role_skills: { name: string; level: EvidenceLevel; reasoning: string }[];
}

export interface InterviewFeedback {
  status: FeedbackStatus;
  failure_reason: string | null;
  interview: InterviewSummary;
  summary: string | null;
  areas: (FeedbackLevel & FeedbackPoint)[];
  strengths: FeedbackPoint[];
  to_explore: FeedbackPoint[];
  answers: FeedbackAnswer[];
  kept_until: string | null;
}

export interface RecordedQuestion {
  index: number;
  prompt: string;
  priority: boolean;
  restarted: boolean;
  recording: { url: string; mime: string; duration_ms: number } | null;
}

export interface InterviewRecordings {
  interview: InterviewSummary;
  questions_total: number;
  answered: number;
  questions: RecordedQuestion[];
  expires_in_seconds: number;
  kept_until: string | null;
}
