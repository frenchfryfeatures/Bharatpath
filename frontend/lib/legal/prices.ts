/**
 * The website's copy of `backend/app/modules/subscriptions/catalogue.py`, in
 * paise. `tests/legal-pages.test.mjs` fails when the two differ.
 *
 * Those prices are still placeholders: see `PUBLISH_LEGAL_PAGES` in
 * `company.ts` before this page goes live. AI Interview packages and video
 * practice are left out while they are not on sale.
 */
export const STUDENT_PLANS = [
  { code: "CANDIDATE_MONTHLY", label: "1 month", minor: 14_900 },
  { code: "CANDIDATE_QUARTERLY", label: "3 months", minor: 39_900 },
  { code: "CANDIDATE_SEMESTER", label: "6 months", minor: 69_900 },
  { code: "CANDIDATE_ANNUAL", label: "12 months", minor: 119_900 },
] as const;

export const INTERVIEW_PRACTICE = { code: "INTERVIEW_SESSION", minor: 34_900 } as const;

export const EMPLOYER_PLANS = [
  { code: "EMPLOYER_MONTHLY", label: "1 month", minor: 499_900 },
  { code: "EMPLOYER_QUARTERLY", label: "3 months", minor: 1_349_900 },
  { code: "EMPLOYER_ANNUAL", label: "12 months", minor: 4_799_900 },
] as const;

export const COLLEGE_PLANS = [
  { code: "COLLEGE_SEMESTER_250", label: "6 months, up to 250 students", minor: 6_999_900 },
  { code: "COLLEGE_SEMESTER_1000", label: "6 months, up to 1,000 students", minor: 21_999_900 },
  { code: "COLLEGE_ANNUAL_250", label: "12 months, up to 250 students", minor: 11_999_900 },
  { code: "COLLEGE_ANNUAL_1000", label: "12 months, up to 1,000 students", minor: 37_999_900 },
] as const;

export const rupees = (minor: number) => `₹${(minor / 100).toLocaleString("en-IN")}`;
