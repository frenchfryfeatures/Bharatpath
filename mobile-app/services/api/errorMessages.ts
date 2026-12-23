type ValidationIssue = { loc?: unknown[]; type?: string; msg?: string };

const labels: Record<string, string> = {
  phone: 'mobile number', current_city: 'current city', full_name: 'full name',
  company_name: 'company', job_title: 'job title', employment_start: 'employment start date',
  employment_end: 'employment end date', annual_salary: 'annual salary',
  preferred_salary: 'preferred salary', annual_salary_currency: 'salary currency',
  preferred_salary_currency: 'preferred salary currency', notice_period: 'notice period',
  email: 'email address', password: 'password', work_status: 'work status',
  experience_years: 'years of experience', experience_months: 'months of experience',
  institution: 'institution', starting_year: 'starting year', passing_year: 'graduation year',
  course: 'course', course_type: 'course type', highest_qualification: 'highest qualification',
};

export function validationErrorMessage(detail: unknown): string {
  const issues = Array.isArray(detail) ? detail as ValidationIssue[] : [];
  if (issues.some((issue) => issue?.type === 'extra_forbidden')) {
    return 'We couldn’t save these details because the service needs an update. Your entries are still here. Please try again later.';
  }
  const messages = issues.flatMap((issue) => {
    if (!issue || typeof issue !== 'object') return [];
    const field = issue.loc?.filter((part) => typeof part === 'string' && !['body', 'details'].includes(part)).pop();
    const label = typeof field === 'string' ? labels[field] : undefined;
    if (!label) return [];
    if (issue.type === 'missing' || issue.type === 'string_too_short') return [`Please enter your ${label}.`];
    if (issue.type === 'literal_error' || issue.type === 'enum') return [`Please choose a valid ${label}.`];
    if (issue.type === 'string_too_long') return [`Please shorten your ${label}.`];
    return [`Please check your ${label} and try again.`];
  });
  return [...new Set(messages)].slice(0, 2).join(' ') || 'Some details need attention. Please check your answers and try again.';
}

const OLD_WORD_FILE = 'Old .doc files cannot be read. Save it as a PDF or .docx and try again.';
const WRONG_FILE_TYPE = 'We can only read PDF and .docx files.';
const RESUME_NOT_DRAWN = 'We could not prepare your resume just now. Your details are saved, so try again in a moment.';

/** What the service refused, in words that say what to do next (as on the website). */
const CODE_MESSAGES: Record<string, string> = {
  resume_document_encrypted: 'This file is password-protected. Save a copy without a password and upload that.',
  resume_legacy_doc_unsupported: OLD_WORD_FILE,
  upload_legacy_doc_unsupported: OLD_WORD_FILE,
  resume_unsupported_document: WRONG_FILE_TYPE,
  upload_unsupported_type: WRONG_FILE_TYPE,
  upload_unrecognised_type: WRONG_FILE_TYPE,
  resume_unreadable_document: 'We could not read any text in this file. If it is a photo or scan, try pasting the text instead.',
  resume_too_long: 'This is too long for a resume. Use a shorter one, up to 10 pages.',
  upload_too_large: 'This file is too large. Upload one under 10 MB.',
  payments_unavailable: 'Payments are unavailable right now. Nothing was charged.',
  // Below, word for word the website's (`frontend/lib/api/error-message.ts`).
  eligibility_below_threshold: 'Your Bharatpath Score does not meet this employer’s requirement.',
  experience_requirement: 'This role asks for more experience than your profile shows.',
  score_pending: 'You need a Bharatpath Score to apply for this job.',
  primary_resume_changed: 'Your resume changed. Review it again before applying.',
  resume_version_superseded: 'You have a newer resume now. Refresh and try again.',
  resume_builder_personal_detail: 'Take out any date of birth, age, gender, marital status or family details. We do not print them on a resume.',
  resume_builder_invalid_date: 'Check your dates. Each one must be a real date, and the end must come after the start.',
  resume_builder_invalid_phone: 'Enter a valid 10-digit Indian mobile number.',
  resume_builder_too_long: 'This resume is too long. Shorten it and try again.',
  resume_builder_incomplete: 'Add your name and at least one job, qualification or skill.',
  resume_builder_draft_missing: 'Save your resume first, then try again.',
  resume_render_failed: RESUME_NOT_DRAWN,
  resume_renderer_unavailable: RESUME_NOT_DRAWN,
  dsr_request_already_open: 'You already have a request open. See it below.',
  dsr_request_not_withdrawable: 'This request can no longer be withdrawn.',
  dsr_export_not_ready: 'Your copy is not ready yet. We will tell you when it is.',
  dsr_export_expired: 'This copy is no longer available. Ask for a new one.',
  interview_not_on_sale: 'New interview sessions are not available right now.',
  upload_empty: 'This file is empty. Choose another file.',
  resume_scan_pending: 'We are still checking this file. Try again in a minute.',
  resume_scan_blocked: 'This file was held by our safety check. Try a different file.',
};

export function codeErrorMessage(code: unknown): string | undefined {
  return typeof code === 'string' ? CODE_MESSAGES[code] : undefined;
}

/** The server's general titles, and its notes to us, are for logs. */
const GENERAL_TITLE = /^(Internal error|Resource not found|Resource state conflict|Request failed validation|Permission denied|Authentication required|Too many requests)$|misconfigured/;

/** What a refusal says: our words for it, the server's when they are about it, else what its status means. */
export function refusalMessage(code: unknown, title: unknown, status: number): string {
  const said = typeof title === 'string' && !GENERAL_TITLE.test(title) ? title.trim() : '';
  return codeErrorMessage(code) || said || httpErrorMessage(status);
}

export function httpErrorMessage(status: number): string {
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'Your account does not have access to this action. Please contact support.';
  if (status === 404) return 'We couldn’t find what you requested. Please refresh and try again.';
  if (status === 409) return 'This has changed since you opened it. Please refresh and try again.';
  if (status === 413) return 'This file is too large. Please choose a smaller file.';
  if (status === 429) return 'You’ve made several attempts. Please wait a moment and try again.';
  if (status >= 500) return 'We couldn’t complete that right now. Please try again in a moment.';
  return 'We couldn’t save your changes. Please check your details and try again.';
}
