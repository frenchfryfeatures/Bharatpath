/**
 * Where a notification leads (2026-11-23).
 *
 * The server decides it (`InboxItem.destination`, and `data.destination` on a
 * push) from the template and the event behind the message -- never from the
 * text, which is translated. `routeForDestination` turns that into a route.
 * Messages from an older server carry no destination; `routeForTemplate`
 * keeps them working by their template code alone.
 */
export type DestinationKind =
  | 'JOBS'
  | 'COLLEGE_INVITATIONS'
  | 'INVITES'
  | 'COURSES'
  | 'INTERVIEWS'
  | 'DISPUTES'
  | 'PRIVACY'
  | 'APPLICATION'
  | 'APPLICATIONS'
  | 'JOB'
  | 'INTERVIEW_REPORT'
  | 'SUBSCRIPTION'
  | 'PROFILE'
  | 'STREAK'
  | 'SUPPORT'
  | 'COURSE'
  | 'AI_INTERVIEW'
  | 'INBOX';

export interface NotificationDestination {
  kind: DestinationKind;
  id?: string | null;
}

export type AppRoute = string | { pathname: string; params?: Record<string, string> };

/** The Board tab's applications view; the tab itself opens on Invites (2026-12-15). */
const APPLICATIONS_ROUTE: AppRoute = { pathname: '/board', params: { view: 'applications' } };

const PROFILE_REVIEW_ROUTE: AppRoute = { pathname: '/support', params: { new: 'PROFILE_REVIEW' } };

const KINDS: ReadonlySet<string> = new Set<DestinationKind>([
  'JOBS',
  'COLLEGE_INVITATIONS',
  'INVITES',
  'COURSES',
  'COURSE',
  'INTERVIEWS',
  'DISPUTES',
  'PRIVACY',
  'APPLICATION',
  'APPLICATIONS',
  'JOB',
  'AI_INTERVIEW',
  'INTERVIEW_REPORT',
  'SUBSCRIPTION',
  'PROFILE',
  'STREAK',
  'SUPPORT',
  'INBOX',
]);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validates a destination from a push payload, which is untrusted input. */
export function parseDestination(value: unknown): NotificationDestination | null {
  if (!value || typeof value !== 'object') return null;
  const { kind, id } = value as { kind?: unknown; id?: unknown };
  if (typeof kind !== 'string' || !KINDS.has(kind)) return null;
  const safeId = typeof id === 'string' && UUID.test(id) ? id : null;
  return { kind: kind as DestinationKind, id: safeId };
}

export function routeForDestination(destination: NotificationDestination): AppRoute {
  const id = destination.id ?? undefined;
  switch (destination.kind) {
    case 'JOBS':
      return '/jobs';
    case 'COLLEGE_INVITATIONS':
      return '/college';
    case 'INVITES':
      return '/board';
    case 'COURSES':
      return id ? { pathname: '/course-detail', params: { courseId: id } } : '/courses';
    case 'INTERVIEWS':
      return id
        ? { pathname: '/interview-session', params: { sessionId: id } }
        : '/interview-sessions';
    case 'DISPUTES':
      return '/support';
    case 'PRIVACY':
      return { pathname: '/privacy-policy', params: { section: 'your-data' } };
    case 'APPLICATION':
      return id ? { pathname: '/application-detail', params: { id } } : APPLICATIONS_ROUTE;
    case 'APPLICATIONS':
      return APPLICATIONS_ROUTE;
    case 'JOB':
      return id ? { pathname: '/job-detail', params: { id } } : '/jobs';
    case 'INTERVIEW_REPORT':
      return id
        ? { pathname: '/interview-report', params: { sessionId: id } }
        : '/interview-sessions';
    case 'SUBSCRIPTION':
      return '/subscription';
    case 'PROFILE':
      return '/profile-details';
    case 'STREAK':
      return '/streak';
    case 'SUPPORT':
      return id ? { pathname: '/support', params: { thread: id } } : '/support';
    case 'COURSE':
      return id ? { pathname: '/course-detail', params: { courseId: id } } : '/courses';
    case 'AI_INTERVIEW':
      return id ? { pathname: '/ai-interview', params: { id } } : '/ai-interviews';
    case 'INBOX':
    default:
      return '/notifications';
  }
}

/** Fallback for messages written before destinations existed. */
export function routeForTemplate(code: string): AppRoute {
  switch (code) {
    case 'IN_APP_APPLICATION_SENT':
    case 'IN_APP_APPLICATION_UPDATE':
    case 'IN_APP_EMPLOYER_MESSAGE':
    case 'IN_APP_INTERVIEW_INVITATION':
    case 'IN_APP_ASSESSMENT_INVITATION':
      return APPLICATIONS_ROUTE;
    case 'IN_APP_SHORTLIST_INVITED':
      // An employer's invitation to apply waits on the Invites view, the tab's default.
      return '/board';
    case 'IN_APP_PAYMENT_RECEIVED':
    case 'IN_APP_PAYMENT_FAILED':
    case 'IN_APP_ACCESS_ENDED':
    case 'IN_APP_PRE_DEBIT':
      return '/subscription';
    case 'IN_APP_INTERVIEW_FEEDBACK_READY':
      return '/interview-sessions';
    case 'IN_APP_PROFILE_INCOMPLETE':
      return '/profile-details';
    case 'IN_APP_DAILY_REMINDER':
      return '/streak';
    case 'IN_APP_SUPPORT_REPLIED':
      return '/support';
    case 'IN_APP_PROFILE_UNDER_REVIEW':
      return PROFILE_REVIEW_ROUTE;
    default:
      if (code.includes('AI_INTERVIEW')) return '/ai-interviews';
      if (code.includes('COURSE') || code.includes('LESSON')) return '/courses';
      return '/notifications';
  }
}

export function routeForInboxItem(item: {
  template_code: string;
  destination?: NotificationDestination | null;
}): AppRoute {
  // "Your profile is being reviewed" opens a message to support on that topic.
  if (item.template_code === 'IN_APP_PROFILE_UNDER_REVIEW') return PROFILE_REVIEW_ROUTE;
  const destination = parseDestination(item.destination);
  if (destination && destination.kind !== 'INBOX') return routeForDestination(destination);
  const fallback = routeForTemplate(item.template_code);
  // Tapping inside the inbox should not "navigate" to the inbox again.
  return fallback;
}
