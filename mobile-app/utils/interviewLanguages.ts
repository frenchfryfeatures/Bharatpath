/** Kept identical in the student portal and native client. */

/**
 * What a student can be interviewed in (2026-12-25). `hi-Latn` is Hinglish, written
 * in English letters. The codes are the server's (`INTERVIEW_LANGUAGES`).
 */
export type InterviewLanguage = 'en' | 'hi' | 'hi-Latn';

export const LANGUAGES: { code: InterviewLanguage; name: string }[] = [
  { code: 'en', name: 'English' },
  { code: 'hi', name: 'Hindi' },
  { code: 'hi-Latn', name: 'Hinglish' },
];

export const LANGUAGE_HEADING = 'Interview language';
export const LANGUAGE_NOTE = 'You can answer in any of the three. Feedback is mostly in English.';
