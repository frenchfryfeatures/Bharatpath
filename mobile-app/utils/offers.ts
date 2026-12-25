/**
 * The one yes for messages a student did not ask for (client, 2026-12-23).
 *
 * The server keeps it as consent version `jobs-v2`, which means a yes to these
 * words: a change to what they cover is a new version, not an edit. The
 * website's copy is in `frontend/features/student/privacy/policy-content.ts`.
 */
export const OFFERS_LABEL = 'Job suggestions, reminders and offers';
export const OFFERS_CONSENT = 'Optional. At most two a day on your phone, career tips included, and now and then a reminder about your profile or streak.';

/** Beside the empty box. Apple's rule 4.5.4 asks for a yes in words, and a way to take it back. */
export const OFFERS_ASK = 'Also send me job suggestions, reminders and offers';
export const OFFERS_STOP = 'You can turn this off any time in the You tab, under Privacy Policy.';
