/**
 * BharatPath - Support conversations (2026-11-26)
 *
 * A candidate writes to the BharatPath team; a person answers from the admin
 * console. Replies say "BharatPath support", never a staff member's name.
 *
 * - GET  /candidate/support/threads
 * - POST /candidate/support/threads
 * - GET  /candidate/support/threads/:id        (marks it read)
 * - POST /candidate/support/threads/:id/messages
 * - POST /candidate/support/threads/:id/close  (mark solved; writing reopens)
 * - POST /disputes                             (report a message)
 * - GET  /disputes                             (theirs, with our reply)
 *
 * Every conversation is a ticket (2026-11-27): a number to quote
 * (`BP-000042`) and a history of when it was opened, closed and reopened.
 */
import { apiRequest } from './client';

export type SupportTopic = 'PROFILE_REVIEW' | 'APPLICATION' | 'PAYMENT' | 'ACCOUNT' | 'OTHER';
export type SupportThreadState = 'OPEN' | 'ANSWERED' | 'CLOSED';

export interface SupportThreadSummary {
  id: string;
  ticket_number: number;
  /** The printed ticket number, e.g. `BP-000042`. */
  reference: string;
  subject: string;
  topic: SupportTopic;
  state: SupportThreadState;
  created_at: string;
  last_message_at: string;
  /** Support wrote since the candidate last opened it. */
  unread: boolean;
}

export interface SupportMessage {
  id: string;
  author: 'USER' | 'SUPPORT';
  body: string;
  created_at: string;
}

export interface SupportHistoryItem {
  kind: 'CREATED' | 'CLOSED' | 'REOPENED';
  by: 'YOU' | 'SUPPORT';
  at: string;
}

export interface SupportThread extends SupportThreadSummary {
  messages: SupportMessage[];
  history: SupportHistoryItem[];
  closed_at: string | null;
}

/** Something they told us was wrong. HIRE_DISPUTE: they said a hire did not happen. */
export interface Dispute {
  id: string;
  kind: 'HIRE' | 'PAYMENT' | 'ACCOUNT' | 'OTHER';
  source: 'RAISED' | 'HIRE_DISPUTE';
  application_id: string | null;
  description: string;
  state: 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'REJECTED';
  /** Our reply and its day: both are there once it is RESOLVED or REJECTED. */
  resolution: string | null;
  created_at: string;
  resolved_at: string | null;
}

export const DISPUTE_KIND_LABEL: Record<Dispute['kind'], string> = {
  HIRE: 'About a hire',
  PAYMENT: 'About a payment',
  ACCOUNT: 'About your account',
  OTHER: 'Something else',
};

export const SUPPORT_TOPIC_LABEL: Record<SupportTopic, string> = {
  PROFILE_REVIEW: 'My profile is under review',
  APPLICATION: 'Applying to a job',
  PAYMENT: 'Payments and subscription',
  ACCOUNT: 'My account',
  OTHER: 'Something else',
};

/** A subject to start from, so a person who only wants help need not invent one. */
export const SUPPORT_TOPIC_SUBJECT: Record<SupportTopic, string> = {
  PROFILE_REVIEW: "I can't apply to jobs",
  APPLICATION: 'Help with an application',
  PAYMENT: 'Help with a payment',
  ACCOUNT: 'Help with my account',
  OTHER: '',
};

export const SUPPORT_MAX_SUBJECT = 120;
export const SUPPORT_MAX_BODY = 4000;

export function isSupportTopic(value: unknown): value is SupportTopic {
  return typeof value === 'string' && value in SUPPORT_TOPIC_LABEL;
}

export async function listSupportThreads(): Promise<{ items: SupportThreadSummary[]; unread_count: number }> {
  return apiRequest('/candidate/support/threads');
}

export type EmployerBlock = { job_id: string; name: string };
const blocks = '/candidate/applications/employer-blocks';

export function employerBlocks(jobId?: string): Promise<EmployerBlock[]> {
  return apiRequest(jobId ? blocks + '?job_id=' + encodeURIComponent(jobId) : blocks);
}

export function changeEmployerBlock(jobId: string, block: boolean): Promise<void> {
  return apiRequest(blocks + '/' + encodeURIComponent(jobId), { method: block ? 'PUT' : 'DELETE' });
}

export async function reportMessage(description: string): Promise<Dispute> {
  return apiRequest('/disputes', { method: 'POST', body: { kind: 'OTHER', description } });
}

/** Newest first. */
export async function listDisputes(): Promise<Dispute[]> {
  return apiRequest('/disputes');
}

export async function getSupportThread(id: string): Promise<SupportThread> {
  return apiRequest(`/candidate/support/threads/${encodeURIComponent(id)}`);
}

export async function startSupportThread(body: {
  topic: SupportTopic;
  subject: string;
  body: string;
}): Promise<SupportThread> {
  return apiRequest('/candidate/support/threads', { method: 'POST', body });
}

export async function postSupportMessage(id: string, body: string): Promise<SupportThread> {
  return apiRequest(`/candidate/support/threads/${encodeURIComponent(id)}/messages`, {
    method: 'POST',
    body: { body },
  });
}

export async function closeSupportThread(id: string): Promise<SupportThread> {
  return apiRequest(`/candidate/support/threads/${encodeURIComponent(id)}/close`, { method: 'POST' });
}
