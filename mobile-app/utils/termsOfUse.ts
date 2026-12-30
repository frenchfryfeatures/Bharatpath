import { CONTACT_EMAIL } from './contact';

/**
 * The terms people agree to at sign-up. The website's page
 * (`frontend/app/(marketing)/terms/page.tsx`) holds the same words, and
 * `tests/legal-links.cjs` fails when one changes without the other.
 */
export const TERMS_UPDATED = '30 December 2026';

export const TERMS: readonly { title: string; text: readonly string[] }[] = [
  { title: 'Using BharatPath', text: ['BharatPath is a hiring platform for candidates, employers and colleges in India. One person holds one account, and you are responsible for what is done from it.'] },
  { title: 'Candidates', text: [
    'Your CV must be your own and true. Hidden text, invented experience or instructions written into a CV to game the score are flagged and can remove you from search until a person reviews them.',
    'Plans and add-ons are described in the app before you pay.',
  ] },
  { title: 'Employers', text: [
    'Post only real vacancies, at real pay, for your own organisation.',
    'Never charge a candidate a fee, and never filter or reject anyone on age, gender, religion, caste or any other ground the law protects.',
    'Use candidate contact details only to discuss a role. Copying, exporting or reselling them ends your account.',
  ] },
  { title: 'Colleges', text: ['Invite only your own students, and respect each student’s choice about sharing.'] },
  { title: 'Safety and reporting', text: ['Harassment, threats, hate speech, sexual exploitation, scams, impersonation and requests for passwords or payment codes are prohibited. You can report a job, employer, message or AI reply in the app. Block an employer from a job, invitation or application. Manage blocks in Support. We review reports and may remove content or suspend accounts.'] },
  { title: 'AI features and your permission', text: [
    'BharatPath uses AI companies to run parts of the service: OpenAI, outside India, and Sarvam AI, in India.',
    'When you sign up, you tick a box giving your permission for this. You cannot sign up without it.',
    'For students, what is sent includes the words of your resume and profile (to fill in your details, work out your Bharatpath Score, comment on your resume and match you with jobs), what you type to BharatPath Saathi, and your interview answers: Sarvam AI turns the sound into text, and OpenAI uses that text to write questions. For a mock interview OpenAI also writes feedback, and in a video mock interview it receives what the camera recorded. In an employer’s interview, OpenAI also receives your resume without your contact details and the job description, and writes feedback on your answers for that employer; the video picture is not sent.',
    'For employers, it includes job posts and what is typed into AI search.',
    'AI can get things wrong, so check what it writes before you rely on it.',
    'To take your permission back, delete your account or write to us.',
  ] },
  { title: 'Contact', text: [CONTACT_EMAIL] },
];
