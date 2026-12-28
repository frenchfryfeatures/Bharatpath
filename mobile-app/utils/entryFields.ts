/**
 * Every box of a job, an internship, a project and a qualification, in the order
 * the forms ask (2026-12-29). The server, the app and the website are each tested
 * against `backend/tests/fixtures/entry_fields.json`: change that first.
 */
export type EntryType = 'job' | 'internship' | 'project' | 'study';
/** `latest`: the latest job only. `degree`: PhD, Master’s and Bachelor’s. `others`: only when Others was chosen. */
export type Asked = 'always' | 'latest' | 'degree' | 'others' | 'never';
export interface EntryField {
  key: string;
  /** The label above the box, and beside the answer. An empty one is said by another line. */
  asked: string;
  shown: string;
  needed: Asked;
  /** For the student and our team only. */
  private?: true;
  /** Under "More details (optional)". */
  more?: true;
}

export const ENTRY_FIELDS: Record<EntryType, EntryField[]> = {
  job: [
    { key: 'is_current', asked: 'Are you currently employed here?', shown: '', needed: 'always' },
    { key: 'company', asked: 'Company name', shown: 'Company name', needed: 'always' },
    { key: 'job_title', asked: 'Job title', shown: 'Job title', needed: 'always' },
    { key: 'start_date', asked: 'Employment starting month', shown: 'Starting month', needed: 'always' },
    { key: 'end_date', asked: 'Employment ending month', shown: 'Ending month', needed: 'always' },
    { key: 'annual_salary_currency', asked: 'Salary currency', shown: '', needed: 'latest', private: true },
    { key: 'annual_salary', asked: 'Annual salary', shown: 'Annual salary', needed: 'latest', private: true },
    { key: 'notice_period', asked: 'Notice period', shown: 'Notice period', needed: 'latest', private: true },
    { key: 'industry', asked: 'Industry', shown: 'Industry', needed: 'never', private: true },
    { key: 'department', asked: 'Department', shown: 'Department', needed: 'never', private: true },
    { key: 'role_category', asked: 'Role category', shown: 'Role category', needed: 'never', private: true },
    { key: 'job_role', asked: 'Job role', shown: 'Job role', needed: 'never', private: true },
    { key: 'description', asked: 'Description', shown: 'Description', needed: 'never' },
    { key: 'location', asked: 'Location', shown: 'Location', needed: 'never', more: true },
    { key: 'employment_type', asked: 'Employment type', shown: 'Employment type', needed: 'never', more: true },
    { key: 'skills_used', asked: 'Skills used', shown: 'Skills used', needed: 'never', more: true },
  ],
  internship: [
    { key: 'is_current', asked: 'Are you still interning here?', shown: '', needed: 'always' },
    { key: 'company', asked: 'Company name', shown: 'Company name', needed: 'always' },
    { key: 'job_title', asked: 'Your role', shown: 'Role', needed: 'always' },
    { key: 'start_date', asked: 'Starting month', shown: 'Starting month', needed: 'always' },
    { key: 'end_date', asked: 'Ending month', shown: 'Ending month', needed: 'always' },
    { key: 'description', asked: 'Description', shown: 'Description', needed: 'never' },
    { key: 'location', asked: 'Location', shown: 'Location', needed: 'never', more: true },
    { key: 'skills_used', asked: 'Skills used', shown: 'Skills used', needed: 'never', more: true },
  ],
  project: [
    { key: 'name', asked: 'Project name', shown: 'Project name', needed: 'always' },
    { key: 'role', asked: 'Your role', shown: 'Role', needed: 'never' },
    { key: 'start_date', asked: 'Starting month', shown: 'Starting month', needed: 'never' },
    { key: 'end_date', asked: 'Ending month', shown: 'Ending month', needed: 'never' },
    { key: 'technologies', asked: 'Technologies used', shown: 'Technologies used', needed: 'never' },
    { key: 'url', asked: 'Project link', shown: 'Project link', needed: 'never' },
    { key: 'description', asked: 'Description', shown: 'Description', needed: 'always' },
  ],
  study: [
    { key: 'highest_qualification', asked: 'Qualification', shown: 'Qualification', needed: 'others' },
    { key: 'course', asked: 'Course', shown: 'Course', needed: 'degree' },
    { key: 'course_type', asked: 'Course type', shown: 'Course type', needed: 'degree', private: true },
    { key: 'specialization', asked: 'Specialization', shown: 'Specialization', needed: 'others' },
    { key: 'institution', asked: 'University / Institute', shown: 'University / Institute', needed: 'degree' },
    { key: 'start_date', asked: 'Starting year', shown: 'Starting year', needed: 'degree' },
    { key: 'end_date', asked: 'Passing / expected passing year', shown: 'Passing year', needed: 'degree' },
    { key: 'grade', asked: 'How were you marked?', shown: 'Marks', needed: 'never' },
    { key: 'location', asked: 'City', shown: 'City', needed: 'never', more: true },
    { key: 'description', asked: 'Description', shown: 'Description', needed: 'never', more: true },
  ],
};

/** Jobs and internships together, projects, qualifications; and the years a course and a PhD may take. */
export const LIMITS = { work: 40, projects: 40, studies: 20, years: 7, phdYears: 10 };
