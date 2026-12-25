/**
 * Invitations: filtering, sorting and wording (2026-12-15).
 *
 * Pure, so the rules can be tested without a screen. They are the web Invites
 * page's rules (`frontend/features/student/invites/invites-page.tsx`), kept
 * the same on purpose: the same candidate sees the same list and the same
 * counts on both. Search is over the role and the company, the company
 * filter is exact, and the count on each status tab covers the search and
 * company filter but not the status tab itself.
 */
import type { Invitation, InvitationStatus } from '@/services/api/invitations';

export type InviteFilter = 'all' | InvitationStatus;

export const inviteFilters: { value: InviteFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'INVITED', label: 'Awaiting response' },
  { value: 'ACCEPTED', label: 'Accepted' },
  { value: 'DECLINED', label: 'Declined' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export const inviteStatusLabels: Record<InvitationStatus, string> = {
  INVITED: 'Awaiting response',
  ACCEPTED: 'Accepted',
  DECLINED: 'Declined',
  CANCELLED: 'Cancelled',
};

/** Badge colours, the web's orange / emerald / rose / slate tones. */
export const inviteStatusColors: Record<InvitationStatus, { bg: string; color: string }> = {
  INVITED: { bg: '#FFEDD5', color: '#7C2D12' },
  ACCEPTED: { bg: '#D1FAE5', color: '#064E3B' },
  DECLINED: { bg: '#FFF1F2', color: '#881337' },
  CANCELLED: { bg: '#F1F5F9', color: '#334155' },
};

export const inviteSorts = {
  newest: 'Newest first',
  oldest: 'Oldest first',
  company: 'Company A–Z',
} as const;
export type InviteSort = keyof typeof inviteSorts;

/** Companies that have invited this candidate, A to Z. */
export function inviteCompanies(items: Invitation[]): string[] {
  return Array.from(
    new Set(items.map((i) => i.employer_name).filter((name): name is string => !!name)),
  ).sort((a, b) => a.localeCompare(b));
}

/** Search and company filter, before the status tab. */
export function matchInvitations(items: Invitation[], search: string, company: string): Invitation[] {
  const term = search.trim().toLowerCase();
  return items.filter(
    (i) =>
      (!company || i.employer_name === company) &&
      [i.job_title, i.employer_name].some((value) => (value ?? '').toLowerCase().includes(term)),
  );
}

/** How many invitations a status tab holds, given what search and company left. */
export function inviteCount(matches: Invitation[], filter: InviteFilter): number {
  return filter === 'all' ? matches.length : matches.filter((i) => i.status === filter).length;
}

/** The list to draw: the status tab applied to the matches, then ordered. */
export function visibleInvitations(
  matches: Invitation[],
  filter: InviteFilter,
  sort: InviteSort,
): Invitation[] {
  return matches
    .filter((i) => filter === 'all' || i.status === filter)
    .sort((a, b) => {
      const date = Date.parse(b.created_at) - Date.parse(a.created_at);
      if (sort === 'oldest') return -date;
      if (sort === 'company') {
        return (a.employer_name ?? '').localeCompare(b.employer_name ?? '') || date;
      }
      return date;
    });
}

/** An invitation to a job that has left the board cannot be accepted. */
export function canAccept(invitation: Invitation): boolean {
  return invitation.status === 'INVITED' && !!invitation.job_title;
}

export function emptyInviteTitle(
  total: number,
  searching: boolean,
  filter: InviteFilter,
): string {
  if (!total) return 'No invitations yet';
  if (searching) return 'No matching invitations';
  if (filter === 'INVITED') return 'You’re all caught up';
  if (filter === 'all') return 'No invitations';
  return `No ${inviteStatusLabels[filter].toLowerCase()} invitations`;
}

export function emptyInviteBody(total: number, searching: boolean): string {
  if (!total) {
    return 'When an employer invites you to apply, you’ll see the role and can respond here.';
  }
  return searching ? 'Try a different role or company.' : 'Try another invitation status.';
}

/** What the confirmation says: the web dialog's words, with this app's own tab names. */
export function confirmInviteText(invitation: Invitation, accept: boolean): { title: string; message: string } {
  return {
    title: accept ? 'Accept invitation?' : 'Decline invitation?',
    message:
      `${invitation.job_title ?? 'Unavailable role'} · ${invitation.employer_name ?? 'Employer'}. ` +
      (accept
        ? 'Your application will appear as Shortlisted under Track, Applications.'
        : 'This is final. The employer cannot invite you to this job again.'),
  };
}

/** The line shown after an answer: the web banner's words, with this app's own tab names. */
export function answeredInviteText(invitation: Invitation): string {
  return invitation.status === 'ACCEPTED'
    ? 'Invitation accepted. Your application is under Track, Applications.'
    : 'Invitation declined. The employer cannot invite you to this job again.';
}
