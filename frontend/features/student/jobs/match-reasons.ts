/** Words for the job engine's reason codes (2026-11-23). Never a number. */
export const MATCH_REASON_LABELS: Record<string, string> = {
  STRONG_SKILLS_MATCH: 'Strong skills match',
  SOME_SKILLS_MATCH: 'Some of your skills',
  ROLE_MATCH: 'Matches your preferred role',
  EXPERIENCE_FITS: 'Experience requirements align',
  PREFERRED_LOCATION: 'In your preferred location',
  REMOTE: 'Remote',
  SALARY_FITS: 'Salary fits your expectation',
  EDUCATION_FITS: 'Meets the education requirement',
  INDUSTRY_MATCH: 'In your industry',
  WORK_MODE_MATCH: 'Preferred work mode',
  JOB_TYPE_MATCH: 'Preferred job type',
  DEGREE_MATCH:'Matches your degree', NEARBY:'Within the preferred commute area',
  SHIFT_MATCH: 'Matches your shift preference',
  TRAVEL_MATCH: 'Fits your travel preference',
  AVAILABILITY_MATCH: 'Fits your start date',
  ENTRY_LEVEL: 'Open to freshers',
};

export function matchReasonText(reasons: string[] | undefined, max = 2): string | null {
  // Keep the strongest reason visible alongside a specific work preference.
  const codes = [...(reasons ?? [])];
  const condition = codes.findIndex(code =>
    ['SHIFT_MATCH', 'TRAVEL_MATCH', 'AVAILABILITY_MATCH'].includes(code),
  );
  if (condition > 1) codes.splice(1, 0, ...codes.splice(condition, 1));
  const words = codes.map((code) => MATCH_REASON_LABELS[code]).filter(Boolean);
  return words.length ? words.slice(0, max).join(' · ') : null;
}
