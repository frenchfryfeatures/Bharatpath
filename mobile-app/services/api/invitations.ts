/**
 * BharatPath - Employer invitations (the shortlist inbox)
 *
 * `GET  /candidate/shortlist-invitations`                  the candidate's invitations
 * `POST /candidate/shortlist-invitations/{id}/accept`      answer yes: files the application
 * `POST /candidate/shortlist-invitations/{id}/decline`     answer no: final for that job
 *
 * The same endpoints and the same rules as the web portal's Invites page
 * (2026-12-15). An invitation never names the person at the employer who sent
 * it; accepting files an application at SHORTLISTED, so a success is also an
 * application change and the board is told.
 */
import { apiRequest, ApiError } from './client';
import { publishApplicationChange } from '@/services/applicationEvents';

export type InvitationStatus = 'INVITED' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED';

export interface Invitation {
  id: string;
  job_id: string;
  /** Null once the job has left the board; it can then not be accepted. */
  job_title: string | null;
  employer_name: string | null;
  employer_logo_url?: string | null;
  status: InvitationStatus;
  /** The application accepting filed, at SHORTLISTED. */
  application_id: string | null;
  created_at: string;
  answered_at: string | null;
}

interface InvitationPage {
  items: Invitation[];
  next_cursor: string | null;
}

/** The API's own ceiling for a page. */
const PAGE_SIZE = 100;
/** Hard cap so a misbehaving cursor cannot loop forever. */
const MAX_PAGES = 50;

/**
 * Every invitation, every status, newest first. Search and the per-status
 * counts need the whole set, so this walks the cursor pages (as the web does).
 */
export async function listInvitations(): Promise<Invitation[]> {
  const items = new Map<string, Invitation>();
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
    if (cursor) query.set('cursor', cursor);
    const result: InvitationPage = await apiRequest<InvitationPage>(
      `/candidate/shortlist-invitations?${query.toString()}`,
    );
    for (const item of result.items) items.set(item.id, item);
    if (!result.next_cursor) break;
    cursor = result.next_cursor;
  }
  return [...items.values()];
}

/** A refusal in the candidate's words; anything unexpected gets `fallback`. */
export function inviteErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.status === 404) return 'This invitation is no longer available.';
    if (error.status === 409) return 'This invitation has already been answered or withdrawn.';
    if (error.status === 429) return 'Too many attempts. Please try again in a moment.';
  }
  return fallback;
}

/** Accept or decline one invitation; returns the invitation as answered. */
export async function answerInvitation(
  id: string,
  action: 'accept' | 'decline',
): Promise<Invitation> {
  const answered = await apiRequest<Invitation>(
    `/candidate/shortlist-invitations/${encodeURIComponent(id)}/${action}`,
    { method: 'POST' },
  );
  if (answered.application_id) {
    // Accepting files an application: tell every screen showing applications.
    publishApplicationChange({
      id: answered.application_id,
      job_id: answered.job_id,
      stage: 'SHORTLISTED',
    });
  }
  return answered;
}
