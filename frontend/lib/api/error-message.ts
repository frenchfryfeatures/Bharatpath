import { fieldLabel } from "@/lib/format/labels";
import type { FetchBaseQueryError } from "@reduxjs/toolkit/query";

import { ApiError } from "./errors";

/**
 * The backend answers with RFC 9457 problem+json: a stable machine-readable
 * `code` plus params, never a user-facing sentence (see backend
 * `app/core/errors.py`). The client owns the copy, so we map `code` - and, as
 * a fallback, the HTTP status - to a friendly English message here.
 */
export interface ProblemDetail {
  type?: string;
  title?: string;
  status?: number;
  code?: string;
  params?: Record<string, unknown>;
  request_id?: string;
}

const GENERIC_MESSAGE =
  "Something went wrong. Please try again.";

const OLD_WORD_FILE = "Old .doc files cannot be read. Save it as a PDF or .docx and try again.";
const WRONG_FILE_TYPE = "We can only read PDF and .docx files.";
const RESUME_NOT_DRAWN = "We could not prepare your resume just now. Your details are saved, so try again in a moment.";

/** Known backend `code`s that benefit from specific copy. */
const CODE_MESSAGES: Record<string, string> = {
  last_super_admin: "This is the last Super Admin, so it cannot be removed or suspended.",
  staff_self_change: "You cannot change your own access. Another Super Admin has to.",
  staff_already_member: "That address is already staff. Open them in the list to change their roles.",
  identity_cannot_add_member: "That address cannot be made staff. It may belong to a candidate account.",
  account_directory_unavailable: "The sign-in service could not be reached, so nothing was changed. Try again shortly.",
  role_already_held: "They already hold that role.",
  role_in_use: "Somebody still holds this role. Remove it from them first.",
  role_archived: "That role has been archived.",
  system_role_fixed: "A built-in role keeps its name and cannot be archived.",
  super_admin_permissions_fixed: "Super Admin always has every permission.",
  role_reason_not_applicable: "A reason can only be asked for a sensitive permission the role has.",
  staff_suspended: "Restore this person before changing their roles.",
  super_admin_is_unscoped: "Super Admin cannot be limited or given an end date.",
  expiry_in_the_past: "The end date must be in the future.",
  role_permissions_empty: "Tick at least one permission.",
  role_permission_super_admin_only: "Only Super Admin can hold one of those permissions.",
  role_permission_requires_another: "One of those permissions needs another one ticked with it.",
  role_name_invalid: "Give the role a name of up to 80 characters.",
  access_reason_required: "A reason is needed for this. Try again and give one.",
  reauthentication_required: "Confirm your password to do this. Nothing was changed.",
  mfa_required: "Set up an authenticator app under Settings, My account, to do this.",
  staff_mfa_check_unavailable: "Your authenticator could not be checked. Try again in a moment.",
  education_years_invalid: "Your graduation year must be within seven years of your starting year.",
  employment_dates_invalid: "The ending month must be after the starting month.",
  education_taxonomy_invalid: "Please check your qualification, course and specialization. Enter a short answer wherever you chose Others.",
  taxonomy_invalid: "Please check your industry, department, role category and job role. Enter a short answer wherever you chose Others.",
  taxonomy_duplicate: "That option already exists under this parent. Choose the existing option or use another name.",
  taxonomy_use_existing: "Your answer already exists in the dropdown. Please select that option instead of Others.",
  taxonomy_changed: "Another administrator changed this entry. Refresh the list before trying again.",
  taxonomy_in_use: "This option is used by saved profiles. Hide or archive it instead.",
  taxonomy_submission_limit: "You have suggested several options today. Please try again tomorrow.",
  shortlist_not_found:
    "This invitation is no longer available. Check your latest invitations.",
  shortlist_not_pending:
    "This invitation has already been answered or cancelled. Check its latest status.",
  already_applied:
    "This candidate has already applied to this job. You can review their application in Applications.",
  shortlist_job_not_open:
    "This job is no longer open, so the invitation cannot be accepted.",
  application_unavailable:
    "Your profile is still being checked. Try again in a minute.",
  profile_under_review:
    "Your profile is being reviewed, so you can't apply to jobs right now. Contact support and we'll help.",
  support_thread_not_found: "That ticket could not be found.",
  support_thread_already_closed: "This ticket is already closed.",
  rate_limited:
    "Too many requests. Please wait a moment and try again.",
  operation_in_progress:
    "An identical request is already being processed.",
  idempotency_key_reuse:
    "This request was already submitted with different details.",
  no_active_membership:
    "Your account is not linked to an organisation yet.",
  kyb_required:
    "Your business needs to be verified before you can do this.",
  subscription_required:
    "An active subscription is required to continue.",
  interview_device_check_required:
    "Complete a passing microphone, audio, network and storage check before checkout.",
  interview_no_score_increase_unacknowledged:
    "Confirm that this interview will not increase your Bharatpath Score before continuing.",
  interview_unavailable:
    "Interview sessions are temporarily unavailable. Please try again later.",
  access_window_expired:
    "Your access window has expired. Renew to continue.",
  account_inactive:
    "This account is no longer active.",
  account_contact_in_use:
    "This email is already in use with a different account.",
  kyb_config_invalid:
    "Verification is temporarily unavailable. Please try again later.",
  kyb_answers_invalid:
    "Some details need attention. Check the highlighted fields.",
  kyb_not_editable:
    "Your verification has already been submitted and can no longer be edited.",
  kyb_already_verified:
    "Your organisation is already verified.",
  kyb_reason_required:
    "Add a remark. The organisation reads it on its verification page.",
  kyb_flag_unknown_field:
    "One of the ticked items is not on the verification form. Reopen the submission and try again.",
  kyb_flag_duplicate:
    "The same field was ticked twice. Reopen the submission and try again.",
  kyb_flags_not_allowed:
    "Ticked fields cannot be sent with an approval. Untick them or choose Send back.",
  kyb_document_rejected:
    "That file could not be accepted. Upload a PDF, JPEG or PNG under 10 MB.",
  profile_image_rejected:
    "That file could not be read as an image. Use a JPEG, PNG or WebP file.",
  profile_image_upload_not_found:
    "The upload did not finish. Please try uploading the image again.",
  kyb_upload_not_found:
    "The upload did not finish. Please try uploading the file again.",
  kyb_unknown_document_type:
    "That document type is not recognised. Refresh the page and try again.",
  business_account_required:
    "This needs a business account. Sign up as an employer to continue.",
  pool_role_mismatch:
    "This email belongs to a candidate account. Use a business email instead.",
  identity_already_in_organisation:
    "Your account already belongs to an organisation.",
  identity_account_exists:
    "An account already exists for this email address.",
  admin_account_invalid:
    "Some invitation details are not valid. Please check the form.",
  payments_unavailable: "Payments are unavailable right now. Nothing was charged.",
  discount_code_invalid: "This discount code is invalid or is not available for this plan.",
  discount_code_expired: "This discount code has expired.",
  discount_code_exhausted: "This discount code has reached its usage limit.",
  discount_code_already_used: "This discount code has already been used for this account.",
  discount_exceeds_price: "This discount cannot be applied to this plan.",
  discount_code_taken: "That discount code already exists. Choose another code.",
  course_title_taken: "Another course already has this title. Choose a different one.",
  assessments_disabled: "Assessments are not switched on for students yet, so this stays a draft. Your work is saved.",
  assessment_not_publishable: "This assessment is not finished yet.",
  assessment_anchor_active: "A published assessment follows this. Take that assessment down first, then switch this off.",
  assessment_not_found: "This assessment no longer exists.",
  assessment_locked: "Watch the lessons before this assessment first.",
  assessment_cooldown: "You have used your attempts for now. You can try again when the wait is over.",
  assessment_already_passed: "You have already passed this assessment.",
  assessment_attempt_not_open: "This attempt was already submitted. The result is shown here.",
  assessment_answer_invalid: "One of the answers could not be read. Check it and submit again.",
  learner_not_found: "This person has not bought this course.",
  course_marks_invalid: "Marks run from 1 to 100 for each video and assessment.",
  course_order_stale: "This list had changed, so nothing moved. It has been refreshed; drag again.",
  discount_code_terms_invalid: "Check the discount value and validity dates.",
  discount_code_not_found: "That discount code could not be found.",
  referral_code_invalid: "This college referral code is invalid, expired, revoked, or has reached its usage limit.",
  consent_version_outdated: "The college consent terms changed. Review them and try again.",
  // A resume we could not use, whichever route refused it.
  resume_document_encrypted: "This file is password-protected. Save a copy without a password and upload that.",
  resume_legacy_doc_unsupported: OLD_WORD_FILE,
  upload_legacy_doc_unsupported: OLD_WORD_FILE,
  resume_unsupported_document: WRONG_FILE_TYPE,
  upload_unsupported_type: WRONG_FILE_TYPE,
  upload_unrecognised_type: WRONG_FILE_TYPE,
  resume_unreadable_document: "We could not read any text in this file. If it is a photo or scan, try pasting the text instead.",
  resume_too_long: "This is too long for a resume. Use a shorter one, up to 10 pages.",
  upload_too_large: "This file is too large. Upload one under 10 MB.",
  // Below, word for word the app's (`mobile-app/services/api/errorMessages.ts`).
  eligibility_below_threshold: "Your Bharatpath Score does not meet this employer’s requirement.",
  experience_requirement: "This role asks for more experience than your profile shows.",
  score_pending: "You need a Bharatpath Score to apply for this job.",
  primary_resume_changed: "Your resume changed. Review it again before applying.",
  resume_version_superseded: "You have a newer resume now. Refresh and try again.",
  resume_builder_personal_detail: "Take out any date of birth, age, gender, marital status or family details. We do not print them on a resume.",
  resume_builder_invalid_date: "Check your dates. Each one must be a real date, and the end must come after the start.",
  resume_builder_invalid_phone: "Enter a valid 10-digit Indian mobile number.",
  resume_builder_too_long: "This resume is too long. Shorten it and try again.",
  resume_builder_incomplete: "Add your name and at least one job, qualification or skill.",
  resume_builder_draft_missing: "Save your resume first, then try again.",
  resume_render_failed: RESUME_NOT_DRAWN,
  resume_renderer_unavailable: RESUME_NOT_DRAWN,
  dsr_request_already_open: "You already have a request open. See it below.",
  dsr_request_not_withdrawable: "This request can no longer be withdrawn.",
  dsr_export_not_ready: "Your copy is not ready yet. We will tell you when it is.",
  dsr_export_expired: "This copy is no longer available. Ask for a new one.",
  interview_not_on_sale: "New interview sessions are not available right now.",
  upload_empty: "This file is empty. Choose another file.",
  resume_scan_pending: "We are still checking this file. Try again in a minute.",
  resume_scan_blocked: "This file was held by our safety check. Try a different file.",
  course_already_purchased: "You already own this course.",
  course_not_purchased: "Please unlock this course to access the lessons.",
  internal_error:
    "Something went wrong on our end. Please try again.",
};

/** An employer's limit on opening new profiles. It lasts an hour or a day, so "wait a moment" is wrong. */
const PROFILE_LIMIT_MESSAGES: Record<string, string> = {
  HOURLY: "Your organisation has opened as many new profiles as it can in an hour. Try again in an hour.",
  DAILY: "Your organisation has opened as many new profiles as it can in a day. Try again tomorrow.",
};

/** The sentence for a code, or undefined when it has none of its own. */
export function messageForCode(code: string | null | undefined): string | undefined {
  return code ? CODE_MESSAGES[code] : undefined;
}

/** Fallback copy keyed on HTTP status when no `code` matches. */
const STATUS_MESSAGES: Record<number, string> = {
  400: "The request could not be processed. Please check your input.",
  401: "Your session has expired. Please sign in again.",
  403: "You do not have permission to do that.",
  404: "We could not find what you were looking for.",
  408: "The request timed out. Please try again.",
  409: "This has changed since you opened it. Please refresh and try again.",
  413: "The file is too large to upload.",
  422: "Some of the details provided are not valid.",
  429: "Too many requests. Please wait a moment and try again.",
  500: "Something went wrong on our end. Please try again.",
  502: "The service is temporarily unavailable. Please try again.",
  503: "The service is temporarily unavailable. Please try again.",
  504: "The service took too long to respond. Please try again.",
};

function isFetchBaseQueryError(
  error: unknown,
): error is FetchBaseQueryError {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error
  );
}

function problemFrom(
  data: unknown,
): ProblemDetail | null {
  if (typeof data === "object" && data !== null) {
    return data as ProblemDetail;
  }
  return null;
}

/** Extract the backend problem `code`, if any. */
export function getApiErrorCode(
  error: unknown,
): string | undefined {
  if (error instanceof ApiError) {
    return error.code;
  }

  if (isFetchBaseQueryError(error)) {
    return problemFrom(error.data)?.code;
  }

  return undefined;
}

/** The problem's `params` (for example `kyb_status`), if the error carries any. */
export function getApiErrorParams(
  error: unknown,
): Record<string, unknown> | undefined {
  if (isFetchBaseQueryError(error)) {
    return problemFrom(error.data)?.params;
  }

  return undefined;
}

/** Extract the HTTP status, if the error carries one. */
export function getApiErrorStatus(
  error: unknown,
): number | undefined {
  if (error instanceof ApiError) {
    return error.status;
  }

  if (isFetchBaseQueryError(error) && typeof error.status === "number") {
    return error.status;
  }

  const problem =
    isFetchBaseQueryError(error) && problemFrom(error.data);

  return problem ? problem.status : undefined;
}

/**
 * Whether an error takes a page's place. It does when there is nothing to show
 * for what was asked, or when the server answered and said no: signed out, not
 * yours any more, gone. A refresh that did not get through is no reason to: it
 * runs on every return to the tab, and replacing a form with an error throws
 * away the typing.
 */
export function givesWay({ currentData, error }: { currentData?: unknown; error?: unknown }): boolean {
  if (error === undefined) return false;
  const status = getApiErrorStatus(error);
  const refused = status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429;
  return refused || currentData === undefined;
}

/**
 * FastAPI's 422 body: `{"detail": [{"loc": [...], "msg": "..."}]}`. Returns the
 * server's reasons as readable sentences, or an empty list when there are none.
 */
export function getApiValidationMessages(error: unknown): string[] {
  const data = isFetchBaseQueryError(error) ? error.data : undefined;
  const detail = (data as { detail?: unknown } | undefined)?.detail;
  if (!Array.isArray(detail)) return [];
  if (detail.some((item) => typeof item === 'object' && item !== null && item.type === 'extra_forbidden')) {
    return ['We couldn’t save these details because the service needs an update. Your entries are still here. Please try again later.'];
  }
  return detail.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return [];
    const { loc, type } = item as { loc?: unknown[]; type?: string };
    const field = Array.isArray(loc) ? loc.filter((part) => typeof part === 'string' && !['body', 'details'].includes(part)).pop() : undefined;
    if (typeof field !== 'string') return [];
    const label = fieldLabel(field).toLowerCase();
    if (type === 'missing') return [`Please enter your ${label}.`];
    if (type === 'literal_error' || type === 'enum') return [`Please choose a valid ${label}.`];
    return [`Please check your ${label} and try again.`];
  });
}

function messageFromFetchError(
  error: FetchBaseQueryError,
  fallback: string,
): string {
  if (error.status === 422) {
    const reasons = getApiValidationMessages(error);
    if (reasons.length) return reasons.slice(0, 2).join(" · ");
  }

  if (typeof error.status === "number") {
    return STATUS_MESSAGES[error.status] ?? fallback;
  }

  if (error.status === "TIMEOUT_ERROR") {
    return "The request timed out. Please try again.";
  }

  if (error.status === "FETCH_ERROR") {
    return "Could not reach the server. Check your connection and try again.";
  }

  return fallback;
}

/**
 * Turn any thrown/returned error - RTK Query's `FetchBaseQueryError`, a
 * `SerializedError`, the legacy `ApiError`, or an unknown value - into a
 * consistent, user-facing message.
 */
export function getApiErrorMessage(
  error: unknown,
  fallback: string = GENERIC_MESSAGE,
): string {
  if (error == null) {
    return fallback;
  }

  const code = getApiErrorCode(error);
  if (code && CODE_MESSAGES[code]) {
    return CODE_MESSAGES[code];
  }

  if (code === "view_cap_reached") {
    const window = getApiErrorParams(error)?.window;
    return PROFILE_LIMIT_MESSAGES[String(window)] ?? PROFILE_LIMIT_MESSAGES.HOURLY;
  }

  if (isFetchBaseQueryError(error)) {
    return messageFromFetchError(error, fallback);
  }

  const status = getApiErrorStatus(error);
  if (status && STATUS_MESSAGES[status]) {
    return STATUS_MESSAGES[status];
  }

  return fallback;
}
