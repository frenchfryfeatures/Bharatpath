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

// Sentences said in more than one place.
const OLD_WORD_FILE = 'Old .doc files cannot be read. Save it as a PDF or .docx and try again.';
const WRONG_FILE_TYPE = 'We can only read PDF and .docx files. Save yours as one of these, then upload it again.';
const RESUME_NOT_DRAWN = 'We could not prepare your resume just now. Your details are saved, so try again in a moment.';
const LONG_RESUME = 'This resume is too long. Shorten it and try again.';
const ANSWER_NOT_USED = 'This recording could not be used. Record your answer again.';
const NOT_RAISED_HERE = 'This kind of problem cannot be raised here. Contact Support and tell us what happened.';
const NEEDS_A_PLAN = 'You need an active subscription for this. Choose a plan to continue.';
const TOO_LARGE_TO_SEND = 'That is too large to send. Use a smaller file or a shorter text, then try again.';
const TOO_MANY_TRIES = 'Too many tries in a short time.';

/**
 * What the service refused, in words that say what happened and what to do
 * next. Word for word the website's table for students
 * (`frontend/lib/api/error-message.ts`): a test fails when they differ.
 */
const CODE_MESSAGES: Record<string, string> = {
  // Signing in, and anything on any page.
  account_email_unverified: 'This email address was never confirmed, so we could not sign you in. Contact Support and we will help you confirm it.',
  sign_in_unavailable: 'Your password is right, but we could not finish signing you in just now. Wait a minute, then try again.',
  account_inactive: 'This account is no longer active. If you think that is a mistake, contact Support.',
  account_contact_in_use: 'This email address already has a different kind of account with us. Sign in to that one, or use another email address here.',
  pool_role_mismatch: 'This sign-in belongs to a different kind of account, so it does not work here. Sign out, then sign in with the email address you registered here.',
  rate_limited: TOO_MANY_TRIES + ' Please wait a minute, then try again.',
  rate_limit_unavailable: 'We could not do this just now, and nothing was changed. Please try again in a minute.',
  request_too_large: TOO_LARGE_TO_SEND,
  invalid_cursor: 'We could not load more of this list. Refresh it to start from the top.',
  invalid_date_range: 'These dates do not go together. The last day must be on or after the first day.',
  invalid_timezone: 'We could not read your time zone, so nothing was saved. Check the date and time settings of your device, then try again.',
  explicit_marketing_consent_required: 'We could not switch this on. Refresh the page or update the app, then try again.',
  // Plans, payments and discount codes.
  subscription_required: NEEDS_A_PLAN,
  plan_not_found: 'This plan is no longer offered. Refresh the plans and choose another one.',
  subscription_not_active: 'There is no active subscription to change. Choose a plan first.',
  subscription_cancelling: 'Your subscription is set to end, so auto-renew cannot be switched on. You keep access until the end date.',
  mandate_exists: 'Auto-renew was already started. If you have not approved it in your UPI app yet, approve it there.',
  mandate_amount_over_limit: 'This plan costs more than automatic payments allow, so it cannot renew by itself. You can renew it yourself when it ends.',
  payment_not_found: 'We could not find this payment. Refresh to see your latest payments. If money left your account, contact Support.',
  payments_unavailable: 'Payments are unavailable right now. Nothing was charged.',
  discount_code_invalid: 'This discount code cannot be used here. Check the spelling, or continue without it.',
  discount_code_expired: 'This discount code has expired. Try another one, or continue without it.',
  discount_code_exhausted: 'This discount code has been used as many times as it allows. Try another one, or continue without it.',
  discount_code_already_used: 'You have already used this discount code. Try another one, or continue without it.',
  discount_exceeds_price: 'This discount cannot be used with this plan. Try another code, or continue without it.',
  // Jobs, applications and invitations.
  job_not_found: 'This job is no longer available. Go back to Jobs and refresh the list.',
  eligibility_below_threshold: 'Your Bharatpath Score does not meet this employer’s requirement.',
  experience_requirement: 'This role asks for more experience than your profile shows. If your profile is out of date, update it and try again.',
  score_pending: 'You need a Bharatpath Score to apply for this job.',
  primary_resume_changed: 'Your resume changed. Review it again before applying.',
  application_unavailable: 'Your profile is still being checked. Try again in a minute.',
  profile_under_review: "Your profile is being reviewed, so you can't apply to jobs right now. Contact support and we'll help.",
  screening_questions_changed: 'The employer changed the questions for this job, so nothing was sent. Read the new questions and answer them again.',
  screening_answers_invalid: 'Some answers need attention, so nothing was sent. Check the marked questions, then send again.',
  application_not_found: 'We could not find this application. Go back and refresh the list.',
  application_invalid_transition: 'This application has moved on since you opened it. Refresh to see where it is now.',
  hire_confirmation_not_pending: 'There is no hire waiting for your answer here. Refresh to see where this application is now.',
  shortlist_not_found: 'This invitation is no longer available. Check your latest invitations.',
  shortlist_not_pending: 'This invitation has already been answered or cancelled. Check its latest status.',
  shortlist_job_not_open: 'This job is no longer open, so the invitation cannot be accepted.',
  // Support, and problems raised with us.
  support_thread_not_found: 'That ticket could not be found. Go back and refresh the list.',
  support_thread_already_closed: 'This ticket is already closed.',
  dispute_kind_not_allowed: NOT_RAISED_HERE,
  dispute_refused: NOT_RAISED_HERE,
  dispute_application_not_found: 'We could not find that application. Refresh the list and choose it again.',
  dispute_application_required: 'Choose the application this is about, then send it again.',
  dispute_application_unexpected: 'Only a problem about a hire names an application. Take the application out, then send it again.',
  // Courses and their assessments.
  course_already_purchased: 'You already own this course.',
  course_not_purchased: 'Please unlock this course to access the lessons.',
  course_not_found: 'This course is not available any more. Go back to Courses and refresh the list.',
  course_lesson_not_found: 'This lesson is not part of the course any more. Refresh the course to see its lessons.',
  assessment_not_found: 'This assessment no longer exists. Go back to the course and refresh it.',
  assessment_locked: 'Watch the lessons before this assessment first.',
  assessment_cooldown: 'You have used your attempts for now. You can try again when the wait is over.',
  assessment_already_passed: 'You have already passed this assessment.',
  assessment_attempt_not_open: 'This attempt was already submitted. Go back to the course to see the result.',
  assessment_answer_invalid: 'One of the answers could not be read. Check it and submit again.',
  // The mock interview.
  interview_not_on_sale: 'New interview sessions are not available right now.',
  interview_device_check_required: 'Finish the device check first. It tests your microphone, sound and connection, and then you can continue.',
  interview_storage_unavailable: 'We could not check your connection just now. Try the device check again in a minute.',
  interview_no_score_increase_unacknowledged: 'Confirm that this interview will not increase your Bharatpath Score before continuing.',
  interview_purchase_required: 'You have no interview ready to start. Buy one first, then start it.',
  interview_session_not_found: 'We could not find this interview. Go back and open it again.',
  interview_session_not_open: 'This interview is already finished, so no more answers can be recorded. Go back to see where it stands.',
  interview_question_not_found: 'We could not find this question. Go back and open the interview again.',
  interview_question_not_ready: 'This question is not ready yet. Wait a few seconds, then try again.',
  interview_question_unavailable: 'We could not prepare your question just now. Nothing was lost, so please try again in a minute.',
  interview_question_audio_unavailable: 'This question cannot be read aloud right now. Read it on the screen and answer as usual.',
  interview_question_audio_not_offered: 'This question is not read aloud. Read it on the screen and answer as usual.',
  interview_answer_not_uploaded: 'Your answer did not reach us. Check your connection, then send it again.',
  interview_answer_already_stored: 'This answer is already saved. Go on to the next question.',
  interview_answer_rejected: ANSWER_NOT_USED,
  answer_not_audio: ANSWER_NOT_USED,
  answer_too_large: 'This recording is too long to send. Record a shorter answer.',
  answer_too_small: 'This recording is too short to hear an answer. Check your microphone, then record it again.',
  answer_duration_out_of_range: 'An answer must be between 1 second and 2 minutes long. Record it again.',
  interview_previous_answer_not_stored: 'Your last answer is not saved yet. Send it again, then go on.',
  interview_answers_missing: 'Some answers are not saved yet. Send them again, then finish the interview.',
  interview_session_not_completed: 'Feedback comes after you finish the interview. Answer every question first.',
  interview_progress_changed: 'Your saved answers have changed since this page opened. Check your progress, then try again.',
  interview_agreement_changed: 'The terms have changed, so nothing was started. Read them and agree again.',
  interview_video_not_offered: 'Video interviews are not available right now. You can do an audio interview instead.',
  interview_video_consent_required: 'Read the video interview terms and agree to them first.',
  interview_camera_not_in_use: 'This interview is not using the camera. Carry on with your voice.',
  interview_photos_refused: 'Part of the camera recording could not be used. Your answer is safe, so carry on.',
  // An interview an employer invited them to.
  ai_interview_not_found: 'We could not find this interview. Go back and refresh the list.',
  ai_interview_not_open: 'This interview is no longer open. Go back to see where it stands.',
  ai_interview_consent_changed: 'The recording terms have changed. Read them and agree again before you start.',
  ai_interview_kind_not_offered: 'This interview is answered with your voice only. Start it as an audio interview.',
  ai_interview_question_not_found: 'We could not find this question. Go back and open the interview again.',
  ai_interview_answer_already_stored: 'This answer is already saved. Go on to the next question.',
  ai_interview_answer_not_uploaded: 'Your answer did not reach us. Check your connection, then send it again.',
  // The questionnaire, Saathi, notifications and the streak.
  questionnaire_answers_invalid: 'Some answers could not be saved. Check the marked questions, then send again.',
  questionnaire_not_submitted: 'You have not sent this questionnaire yet. Answer the questions and send it first.',
  assistant_unavailable: 'Saathi could not answer just now. Please send your message again in a minute.',
  assistant_state_invalid: 'This chat could not be carried on. Start a new chat and ask again.',
  notification_not_found: 'This notification is no longer available. Refresh the list.',
  streak_calendar_range_invalid: 'Those dates cannot be shown. Choose another month.',
  // The profile and its photo.
  profile_incomplete: 'Finish your profile first. Then you can set your job preferences.',
  career_profile_incomplete: 'Some profile details are missing. Fill in the marked fields, then save again.',
  profile_changed: 'Your profile was changed somewhere else, so nothing was saved. Refresh to see the latest details, then make your change again.',
  profile_merge_limit: 'There are too many entries to combine. Take out the ones you do not need, then try again.',
  profile_sync_invalid: 'Some dates or skills could not be saved to your profile. Check them, then save again.',
  invalid_profile_name: 'That name could not be saved. Check your full name, then save again.',
  education_years_invalid: 'Your graduation year is too long after your starting year. Check both years, then save again.',
  employment_dates_invalid: 'The ending month cannot be before the starting month.',
  career_entry_invalid: 'One of the dates, the link or the grade in this entry cannot be right. Check it, then save again.',
  resume_choice_needed: 'Choose whether to keep your resume as it is or make a new one with these changes.',
  profile_date_in_future: 'One of your work or study dates is too far ahead. Check the months and years, then save again.',
  education_taxonomy_invalid: 'Please check your qualification, course and specialization. Enter a short answer wherever you chose Others.',
  taxonomy_invalid: 'Please check your industry, department, role category and job role. Enter a short answer wherever you chose Others.',
  taxonomy_use_existing: 'Your answer already exists in the dropdown. Please select that option instead of Others.',
  taxonomy_submission_limit: 'You have suggested several options today. Please try again tomorrow.',
  profile_image_rejected: 'That file could not be read as an image. Use a JPEG, PNG or WebP file.',
  profile_image_upload_not_found: 'The upload did not finish. Please try uploading the image again.',
  // A resume we could not use, whichever route refused it.
  resume_document_encrypted: 'This file is password-protected. Save a copy without a password and upload that.',
  resume_legacy_doc_unsupported: OLD_WORD_FILE,
  upload_legacy_doc_unsupported: OLD_WORD_FILE,
  resume_unsupported_document: WRONG_FILE_TYPE,
  upload_unsupported_type: WRONG_FILE_TYPE,
  upload_unrecognised_type: WRONG_FILE_TYPE,
  resume_upload_rejected: 'This file could not be used as a resume. Upload a PDF or .docx file under 10 MB.',
  resume_unreadable_document: 'We could not read any text in this file. If it is a photo or scan, try pasting the text instead.',
  resume_ocr_unavailable: 'We could not read this file just now. Try again in a minute, or paste the text instead.',
  resume_too_long: 'This is too long for a resume. Use a shorter one, up to 10 pages.',
  resume_upload_not_found: 'Your file did not reach us. Choose it and upload it again.',
  upload_too_large: 'This file is too large. Upload one under 10 MB.',
  upload_empty: 'This file is empty. Choose another file.',
  resume_scan_pending: 'We are still checking this file. Try again in a minute.',
  resume_scan_blocked: 'This file was held by our safety check. Try a different file.',
  // Resumes already with us, and the resume builder.
  resume_version_not_found: 'We could not find that resume. Refresh to see the ones you have.',
  resume_version_superseded: 'You have a newer resume now. Refresh and try again.',
  resume_version_built: 'This resume was made in the resume builder. Open the resume builder to change it.',
  uploaded_resume_read_only: 'An uploaded resume cannot be changed here. Upload a new file, or use the resume builder.',
  use_builder: 'This resume was made in the resume builder. Open the resume builder and save it from there.',
  use_history: 'This is one of your earlier resumes. Open Version history and restore it from there.',
  resume_history_missing: 'This resume is no longer in your history. We keep your last ten saved resumes.',
  resume_changed: 'Your current resume has changed. Open Version history again, then compare.',
  no_resume_text: 'These two resumes cannot be compared, because one of them has no text we can read. Choose another version.',
  comparison_unavailable: 'The comparison is not available right now. You can still open both resumes and compare them yourself.',
  resume_not_confirmed: 'Check your resume and confirm it first. Then try this again.',
  resume_scoring_cooldown: 'Your resume is saved. Your score cannot be updated again just yet, so please try again later.',
  resume_prefill_unavailable: 'We could not fill in your details from this resume. Try again, or enter them yourself.',
  resume_document_invalid: 'Some resume details need attention. Check the marked fields, then save again.',
  resume_builder_personal_detail: 'Take out any date of birth, age, gender, marital status or family details. We do not print them on a resume.',
  resume_builder_invalid_date: 'Check your dates. Each one must be a real date, and the end must come after the start.',
  resume_builder_invalid_phone: 'Enter a valid 10-digit Indian mobile number.',
  resume_builder_too_long: LONG_RESUME,
  resume_builder_draft_too_long: LONG_RESUME,
  resume_builder_incomplete: 'Add your name and at least one job, internship, project, qualification or skill.',
  resume_details_missing:
    'Add your name and at least one job, internship, project, qualification or skill.',
  resume_builder_draft_missing: 'Save your resume first, then try again.',
  resume_render_failed: RESUME_NOT_DRAWN,
  resume_renderer_unavailable: RESUME_NOT_DRAWN,
  draft_has_answers: 'Choose whether to keep what you typed or use the new file.',
  draft_changed: 'This draft was changed somewhere else, so nothing was saved. Open the resume builder again to see the latest one.',
  draft_conflict: 'Your profile and this draft say different things. Choose which one to keep for each section, then try again.',
  // Colleges, and your data.
  invalid_personal_referral: "Check your friend's referral code or remove it to continue.",
  referral_closed: "A friend's code can only be added once, before your first payment.",
  referral_code_invalid: 'This college code did not work. Check it and type it again, or ask your college for a new one.',
  consent_version_outdated: 'The college consent terms changed. Review them and try again.',
  college_invitation_not_found: 'This invitation is no longer open. Ask your college to send it again.',
  college_link_not_found: 'You are not linked to this college any more. Refresh to see your colleges.',
  dsr_request_already_open: 'You already have a request open. See it below.',
  dsr_request_not_withdrawable: 'This request can no longer be withdrawn.',
  dsr_export_not_ready: 'Your copy is not ready yet. We will tell you when it is.',
  dsr_export_expired: 'This copy is no longer available. Ask for a new one.',
};

export function codeErrorMessage(code: unknown): string | undefined {
  return typeof code === 'string' ? CODE_MESSAGES[code] : undefined;
}

const NO_ANSWER_IN_TIME = 'We did not get an answer in time. Check your connection, then refresh to see whether it worked before you try again.';
const UNAVAILABLE = 'BharatPath is temporarily unavailable. Please try again in a minute.';

/** What a status means when there is nothing closer to say. The website has the same words, but for 403. */
const STATUS_MESSAGES: Record<number, string> = {
  400: 'We could not read what was sent. Check what you entered, then try again.',
  401: 'Your session has expired. Please sign in again.',
  402: NEEDS_A_PLAN,
  403: 'Your account does not have access to this. If you think it should, contact Support.',
  404: 'We could not find this. It may have been removed, so go back and refresh.',
  408: NO_ANSWER_IN_TIME,
  409: 'This has changed since you opened it. Please refresh and try again.',
  413: TOO_LARGE_TO_SEND,
  422: 'Some details need attention. Please check your answers and try again.',
  500: 'Something went wrong on our end. Please try again.',
  502: UNAVAILABLE,
  503: UNAVAILABLE,
  504: 'BharatPath took too long to answer. Refresh to see whether it worked, then try again if it did not.',
};

/** These titles name a kind of refusal, not this one, or are notes to us: they are for logs. */
const GENERAL_TITLE = /^(Internal error|Resource not found|Resource state conflict|Request failed validation|Permission denied|Authentication required|Invalid or expired token|Too many requests)$|misconfigured/;

/** The wait the server gave, as a person would say it. */
function inAbout(seconds: number): string {
  if (seconds <= 10) return 'in a few seconds';
  if (seconds < 60) return 'in less than a minute';
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return minutes === 1 ? 'in about a minute' : `in about ${minutes} minutes`;
  const hours = Math.ceil(seconds / 3600);
  if (hours < 24) return hours === 1 ? 'in about an hour' : `in about ${hours} hours`;
  return 'in about a day';
}

/** The start of the number this request has in our logs, short enough to read out. Ours begin with 'req_'. */
function supportNumber(requestId: unknown): string {
  const number = typeof requestId === 'string' ? requestId.replace(/^req_/, '').slice(0, 8) : '';
  return number ? ` If it keeps happening, tell Support this number: ${number}.` : '';
}

/** What a refusal's answer adds to its code: how long to wait, and the number of the request in our logs. */
type Refusal = { title?: unknown; params?: { retry_after_seconds?: unknown }; request_id?: unknown };

/** What to say when the code has no words: the wait, the server's own reason, or what the status means. */
function messageForStatus(status: number, problem?: Refusal): string | undefined {
  const wait = status === 429 ? Number(problem?.params?.retry_after_seconds) : 0;
  if (wait > 0) return `${TOO_MANY_TRIES} Please try again ${inAbout(wait)}.`;

  const title = typeof problem?.title === 'string' ? problem.title.trim() : '';
  if (title && status >= 400 && status < 500 && status !== 401 && !GENERAL_TITLE.test(title)) return title;
  if (status === 429) return CODE_MESSAGES.rate_limited;

  if (status < 500) return STATUS_MESSAGES[status];
  return (STATUS_MESSAGES[status] ?? STATUS_MESSAGES[500]) + supportNumber(problem?.request_id);
}

/** What a refusal says: our words for it, the server's when they are about it, else what its status means. */
export function refusalMessage(code: unknown, title: unknown, status: number, body?: Refusal): string {
  // The status says "too many tries", because the wait is in the answer.
  const words = code === 'rate_limited' ? undefined : codeErrorMessage(code);
  return words || messageForStatus(status, { ...body, title }) || httpErrorMessage(status);
}

export function httpErrorMessage(status: number): string {
  return messageForStatus(status) ?? STATUS_MESSAGES[422];
}
