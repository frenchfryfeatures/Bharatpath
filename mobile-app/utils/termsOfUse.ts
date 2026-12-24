import { CONTACT_EMAIL } from './contact';

/**
 * The terms people agree to at sign-up. The website's page
 * (`frontend/app/(marketing)/terms/page.tsx`) holds the same words, and
 * `tests/legal-links.cjs` fails when one changes without the other.
 */
export const TERMS_UPDATED = '3 November 2026';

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
  { title: 'Contact', text: [CONTACT_EMAIL] },
];
