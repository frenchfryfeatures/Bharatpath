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

// Sentences said in more than one place.
const OLD_WORD_FILE = "Old .doc files cannot be read. Save it as a PDF or .docx and try again.";
const WRONG_FILE_TYPE = "We can only read PDF and .docx files. Save yours as one of these, then upload it again.";
const RESUME_NOT_DRAWN = "We could not prepare your resume just now. Your details are saved, so try again in a moment.";
const LONG_RESUME = "This resume is too long. Shorten it and try again.";
const ANSWER_NOT_USED = "This recording could not be used. Record your answer again.";
const NOT_RAISED_HERE = "This kind of problem cannot be raised here. Contact Support and tell us what happened.";
const NEEDS_A_PLAN = "You need an active subscription for this. Choose a plan to continue.";
const TOO_LARGE_TO_SEND = "That is too large to send. Use a smaller file or a shorter text, then try again.";
const TOO_MANY_TRIES = "Too many tries in a short time.";
const TIME_PASSED = "That time has already passed. Choose a later one.";
const TIME_TOO_FAR = "Choose a time within the next year.";
const LINK_NOT_USED = "That link cannot be used. Enter the full address, starting with https://.";
const NO_ORGANISATION = "We could not find this organisation. Go back to Companies & colleges and refresh the list.";

/*
 * A sentence for a code says what happened, what is safe ("Nothing was
 * charged") when that is in doubt, and what to do next, naming the screen or
 * button as it is written there. Never why a score is what it is, and never
 * whether somebody else has an account.
 */

/**
 * What a student can meet, on any of our screens. Word for word the app's table
 * (`mobile-app/services/api/errorMessages.ts`): a test fails when they differ.
 */
const STUDENT_MESSAGES: Record<string, string> = {
  // Signing in, and anything on any page.
  account_email_unverified: "This email address was never confirmed, so we could not sign you in. Contact Support and we will help you confirm it.",
  sign_in_unavailable: "Your password is right, but we could not finish signing you in just now. Wait a minute, then try again.",
  account_inactive: "This account is no longer active. If you think that is a mistake, contact Support.",
  account_contact_in_use: "This email address already has a different kind of account with us. Sign in to that one, or use another email address here.",
  pool_role_mismatch: "This sign-in belongs to a different kind of account, so it does not work here. Sign out, then sign in with the email address you registered here.",
  rate_limited: TOO_MANY_TRIES + " Please wait a minute, then try again.",
  rate_limit_unavailable: "We could not do this just now, and nothing was changed. Please try again in a minute.",
  request_too_large: TOO_LARGE_TO_SEND,
  invalid_cursor: "We could not load more of this list. Refresh it to start from the top.",
  invalid_date_range: "These dates do not go together. The last day must be on or after the first day.",
  invalid_timezone: "We could not read your time zone, so nothing was saved. Check the date and time settings of your device, then try again.",
  explicit_marketing_consent_required: "We could not switch this on. Refresh the page or update the app, then try again.",
  // Plans, payments and discount codes.
  subscription_required: NEEDS_A_PLAN,
  plan_not_found: "This plan is no longer offered. Refresh the plans and choose another one.",
  subscription_not_active: "There is no active subscription to change. Choose a plan first.",
  subscription_cancelling: "Your subscription is set to end, so auto-renew cannot be switched on. You keep access until the end date.",
  mandate_exists: "Auto-renew was already started. If you have not approved it in your UPI app yet, approve it there.",
  mandate_amount_over_limit: "This plan costs more than automatic payments allow, so it cannot renew by itself. You can renew it yourself when it ends.",
  payment_not_found: "We could not find this payment. Refresh to see your latest payments. If money left your account, contact Support.",
  payments_unavailable: "Payments are unavailable right now. Nothing was charged.",
  discount_code_invalid: "This discount code cannot be used here. Check the spelling, or continue without it.",
  discount_code_expired: "This discount code has expired. Try another one, or continue without it.",
  discount_code_exhausted: "This discount code has been used as many times as it allows. Try another one, or continue without it.",
  discount_code_already_used: "You have already used this discount code. Try another one, or continue without it.",
  discount_exceeds_price: "This discount cannot be used with this plan. Try another code, or continue without it.",
  // Jobs, applications and invitations.
  job_not_found: "This job is no longer available. Go back to Jobs and refresh the list.",
  eligibility_below_threshold: "Your Bharatpath Score does not meet this employer’s requirement.",
  experience_requirement: "This role asks for more experience than your profile shows. If your profile is out of date, update it and try again.",
  score_pending: "You need a Bharatpath Score to apply for this job.",
  primary_resume_changed: "Your resume changed. Review it again before applying.",
  application_unavailable: "Your profile is still being checked. Try again in a minute.",
  profile_under_review: "Your profile is being reviewed, so you can't apply to jobs right now. Contact support and we'll help.",
  screening_questions_changed: "The employer changed the questions for this job, so nothing was sent. Read the new questions and answer them again.",
  screening_answers_invalid: "Some answers need attention, so nothing was sent. Check the marked questions, then send again.",
  application_not_found: "We could not find this application. Go back and refresh the list.",
  application_invalid_transition: "This application has moved on since you opened it. Refresh to see where it is now.",
  hire_confirmation_not_pending: "There is no hire waiting for your answer here. Refresh to see where this application is now.",
  shortlist_not_found: "This invitation is no longer available. Check your latest invitations.",
  shortlist_not_pending: "This invitation has already been answered or cancelled. Check its latest status.",
  shortlist_job_not_open: "This job is no longer open, so the invitation cannot be accepted.",
  // Support, and problems raised with us.
  support_thread_not_found: "That ticket could not be found. Go back and refresh the list.",
  support_thread_already_closed: "This ticket is already closed.",
  dispute_kind_not_allowed: NOT_RAISED_HERE,
  dispute_refused: NOT_RAISED_HERE,
  dispute_application_not_found: "We could not find that application. Refresh the list and choose it again.",
  dispute_application_required: "Choose the application this is about, then send it again.",
  dispute_application_unexpected: "Only a problem about a hire names an application. Take the application out, then send it again.",
  // Courses and their assessments.
  course_already_purchased: "You already own this course.",
  course_not_purchased: "Please unlock this course to access the lessons.",
  course_not_found: "This course is not available any more. Go back to Courses and refresh the list.",
  course_lesson_not_found: "This lesson is not part of the course any more. Refresh the course to see its lessons.",
  assessment_not_found: "This assessment no longer exists. Go back to the course and refresh it.",
  assessment_locked: "Watch the lessons before this assessment first.",
  assessment_cooldown: "You have used your attempts for now. You can try again when the wait is over.",
  assessment_already_passed: "You have already passed this assessment.",
  assessment_attempt_not_open: "This attempt was already submitted. Go back to the course to see the result.",
  assessment_answer_invalid: "One of the answers could not be read. Check it and submit again.",
  // The mock interview.
  interview_not_on_sale: "New interview sessions are not available right now.",
  interview_device_check_required: "Finish the device check first. It tests your microphone, sound and connection, and then you can continue.",
  interview_storage_unavailable: "We could not check your connection just now. Try the device check again in a minute.",
  interview_no_score_increase_unacknowledged: "Confirm that this interview will not increase your Bharatpath Score before continuing.",
  interview_purchase_required: "You have no interview ready to start. Buy one first, then start it.",
  interview_session_not_found: "We could not find this interview. Go back and open it again.",
  interview_session_not_open: "This interview is already finished, so no more answers can be recorded. Go back to see where it stands.",
  interview_question_not_found: "We could not find this question. Go back and open the interview again.",
  interview_question_not_ready: "This question is not ready yet. Wait a few seconds, then try again.",
  interview_question_unavailable: "We could not prepare your question just now. Nothing was lost, so please try again in a minute.",
  interview_question_audio_unavailable: "This question cannot be read aloud right now. Read it on the screen and answer as usual.",
  interview_question_audio_not_offered: "This question is not read aloud. Read it on the screen and answer as usual.",
  interview_answer_not_uploaded: "Your answer did not reach us. Check your connection, then send it again.",
  interview_answer_already_stored: "This answer is already saved. Go on to the next question.",
  interview_answer_rejected: ANSWER_NOT_USED,
  answer_not_audio: ANSWER_NOT_USED,
  answer_too_large: "This recording is too long to send. Record a shorter answer.",
  answer_too_small: "This recording is too short to hear an answer. Check your microphone, then record it again.",
  answer_duration_out_of_range: "An answer must be between 1 second and 2 minutes long. Record it again.",
  interview_previous_answer_not_stored: "Your last answer is not saved yet. Send it again, then go on.",
  interview_answers_missing: "Some answers are not saved yet. Send them again, then finish the interview.",
  interview_session_not_completed: "Feedback comes after you finish the interview. Answer every question first.",
  interview_progress_changed: "Your saved answers have changed since this page opened. Check your progress, then try again.",
  interview_agreement_changed: "The terms have changed, so nothing was started. Read them and agree again.",
  interview_video_not_offered: "Video interviews are not available right now. You can do an audio interview instead.",
  interview_video_consent_required: "Read the video interview terms and agree to them first.",
  interview_camera_not_in_use: "This interview is not using the camera. Carry on with your voice.",
  interview_photos_refused: "Part of the camera recording could not be used. Your answer is safe, so carry on.",
  // An interview an employer invited them to.
  ai_interview_not_found: "We could not find this interview. Go back and refresh the list.",
  ai_interview_not_open: "This interview is no longer open. Go back to see where it stands.",
  ai_interview_consent_changed: "The recording terms have changed. Read them and agree again before you start.",
  ai_interview_kind_not_offered: "This interview is answered with your voice only. Start it as an audio interview.",
  ai_interview_question_not_found: "We could not find this question. Go back and open the interview again.",
  ai_interview_answer_already_stored: "This answer is already saved. Go on to the next question.",
  ai_interview_answer_not_uploaded: "Your answer did not reach us. Check your connection, then send it again.",
  // The questionnaire, Saathi, notifications and the streak.
  questionnaire_answers_invalid: "Some answers could not be saved. Check the marked questions, then send again.",
  questionnaire_not_submitted: "You have not sent this questionnaire yet. Answer the questions and send it first.",
  assistant_unavailable: "Saathi could not answer just now. Please send your message again in a minute.",
  assistant_state_invalid: "This chat could not be carried on. Start a new chat and ask again.",
  notification_not_found: "This notification is no longer available. Refresh the list.",
  streak_calendar_range_invalid: "Those dates cannot be shown. Choose another month.",
  // The profile and its photo.
  profile_incomplete: "Finish your profile first. Then you can set your job preferences.",
  career_profile_incomplete: "Some profile details are missing. Fill in the marked fields, then save again.",
  profile_changed: "Your profile was changed somewhere else, so nothing was saved. Refresh to see the latest details, then make your change again.",
  profile_merge_limit: "There are too many entries to combine. Take out the ones you do not need, then try again.",
  profile_sync_invalid: "Some dates or skills could not be saved to your profile. Check them, then save again.",
  invalid_profile_name: "That name could not be saved. Check your full name, then save again.",
  education_years_invalid: "Your graduation year is too long after your starting year. Check both years, then save again.",
  employment_dates_invalid: "The ending month cannot be before the starting month.",
  career_entry_invalid: "One of the dates, the link or the grade in this entry cannot be right. Check it, then save again.",
  resume_choice_needed: "Choose whether to keep your resume as it is or make a new one with these changes.",
  profile_date_in_future: "One of your work or study dates is too far ahead. Check the months and years, then save again.",
  education_taxonomy_invalid: "Please check your qualification, course and specialization. Enter a short answer wherever you chose Others.",
  taxonomy_invalid: "Please check your industry, department, role category and job role. Enter a short answer wherever you chose Others.",
  taxonomy_use_existing: "Your answer already exists in the dropdown. Please select that option instead of Others.",
  taxonomy_submission_limit: "You have suggested several options today. Please try again tomorrow.",
  profile_image_rejected: "That file could not be read as an image. Use a JPEG, PNG or WebP file.",
  profile_image_upload_not_found: "The upload did not finish. Please try uploading the image again.",
  // A resume we could not use, whichever route refused it.
  resume_document_encrypted: "This file is password-protected. Save a copy without a password and upload that.",
  resume_legacy_doc_unsupported: OLD_WORD_FILE,
  upload_legacy_doc_unsupported: OLD_WORD_FILE,
  resume_unsupported_document: WRONG_FILE_TYPE,
  upload_unsupported_type: WRONG_FILE_TYPE,
  upload_unrecognised_type: WRONG_FILE_TYPE,
  resume_upload_rejected: "This file could not be used as a resume. Upload a PDF or .docx file under 10 MB.",
  resume_unreadable_document: "We could not read any text in this file. If it is a photo or scan, try pasting the text instead.",
  resume_ocr_unavailable: "We could not read this file just now. Try again in a minute, or paste the text instead.",
  resume_too_long: "This is too long for a resume. Use a shorter one, up to 10 pages.",
  resume_upload_not_found: "Your file did not reach us. Choose it and upload it again.",
  upload_too_large: "This file is too large. Upload one under 10 MB.",
  upload_empty: "This file is empty. Choose another file.",
  resume_scan_pending: "We are still checking this file. Try again in a minute.",
  resume_scan_blocked: "This file was held by our safety check. Try a different file.",
  // Resumes already with us, and the resume builder.
  resume_version_not_found: "We could not find that resume. Refresh to see the ones you have.",
  resume_version_superseded: "You have a newer resume now. Refresh and try again.",
  resume_version_built: "This resume was made in the resume builder. Open the resume builder to change it.",
  uploaded_resume_read_only: "An uploaded resume cannot be changed here. Upload a new file, or use the resume builder.",
  use_builder: "This resume was made in the resume builder. Open the resume builder and save it from there.",
  use_history: "This is one of your earlier resumes. Open Version history and restore it from there.",
  resume_history_missing: "This resume is no longer in your history. We keep your last ten saved resumes.",
  resume_changed: "Your current resume has changed. Open Version history again, then compare.",
  no_resume_text: "These two resumes cannot be compared, because one of them has no text we can read. Choose another version.",
  comparison_unavailable: "The comparison is not available right now. You can still open both resumes and compare them yourself.",
  resume_not_confirmed: "Check your resume and confirm it first. Then try this again.",
  resume_scoring_cooldown: "Your resume is saved. Your score cannot be updated again just yet, so please try again later.",
  resume_prefill_unavailable: "We could not fill in your details from this resume. Try again, or enter them yourself.",
  resume_document_invalid: "Some resume details need attention. Check the marked fields, then save again.",
  resume_builder_personal_detail: "Take out any date of birth, age, gender, marital status or family details. We do not print them on a resume.",
  resume_builder_invalid_date: "Check your dates. Each one must be a real date, and the end must come after the start.",
  resume_builder_invalid_phone: "Enter a valid 10-digit Indian mobile number.",
  resume_builder_too_long: LONG_RESUME,
  resume_builder_draft_too_long: LONG_RESUME,
  resume_builder_incomplete: "Add your name and at least one job, internship, project, qualification or skill.",
  resume_details_missing:
    "Add your name and at least one job, internship, project, qualification or skill.",
  resume_builder_draft_missing: "Save your resume first, then try again.",
  resume_render_failed: RESUME_NOT_DRAWN,
  resume_renderer_unavailable: RESUME_NOT_DRAWN,
  draft_has_answers: "Choose whether to keep what you typed or use the new file.",
  draft_changed: "This draft was changed somewhere else, so nothing was saved. Open the resume builder again to see the latest one.",
  draft_conflict: "Your profile and this draft say different things. Choose which one to keep for each section, then try again.",
  // Colleges, and your data.
  invalid_personal_referral: "Check your friend's referral code or remove it to continue.",
  referral_closed: "A friend's code can only be added once, before your first payment.",
  referral_code_invalid: "This college code did not work. Check it and type it again, or ask your college for a new one.",
  consent_version_outdated: "The college consent terms changed. Review them and try again.",
  college_invitation_not_found: "This invitation is no longer open. Ask your college to send it again.",
  college_link_not_found: "You are not linked to this college any more. Refresh to see your colleges.",
  dsr_request_already_open: "You already have a request open. See it below.",
  dsr_request_not_withdrawable: "This request can no longer be withdrawn.",
  dsr_export_not_ready: "Your copy is not ready yet. We will tell you when it is.",
  dsr_export_expired: "This copy is no longer available. Ask for a new one.",
};

/** Every code with words of its own: the above, and what employers, colleges and our own staff meet. */
const CODE_MESSAGES: Record<string, string> = {
  ...STUDENT_MESSAGES,
  // An organisation, its team and its verification.
  no_active_membership: "This account is not part of an organisation yet. Finish setting up your organisation, or ask its owner to add you.",
  business_account_required: "This needs a business account. Sign out, then sign up as an employer or a college with your work email address.",
  tenant_suspended: "Your organisation's account is suspended, so this is not available. Contact Support for help.",
  dsr_deletion_requires_support: "An organisation's account cannot be deleted here. Contact Support and we will help you close it.",
  identity_already_a_member: "This person is already in your team.",
  identity_cannot_add_member: "This email address cannot be added. Check the spelling, or use a different one for this person.",
  identity_already_in_organisation: "This account already belongs to an organisation, so it cannot join or create another.",
  identity_account_already_active: "This person has already signed in, so there is no invitation to send again.",
  identity_member_not_found: "This person is not in the team any more. Refresh the list.",
  identity_last_owner: "An organisation needs at least one owner. Make someone else an owner first.",
  employer_organisation_not_found: "We could not find this organisation. Refresh the page, and contact Support if it still does not show.",
  college_not_found: "We could not find this college. Refresh the page, and contact Support if it still does not show.",
  kyb_required: "Your business needs to be verified before you can do this. Open Settings & Billing, then Company, to see what is left.",
  kyb_answers_invalid: "Some details need attention. Check the highlighted fields.",
  kyb_not_editable: "Your verification has already been submitted and can no longer be edited. We will write to you when it has been checked.",
  kyb_already_verified: "Your organisation is already verified.",
  kyb_invalid_transition: "This verification has already moved on. Refresh to see its status.",
  kyb_submission_not_found: "We could not find this verification. Go back and refresh the list.",
  kyb_document_rejected: "That file could not be accepted. Upload a PDF, JPEG or PNG under 10 MB.",
  kyb_upload_not_found: "The upload did not finish. Please try uploading the file again.",
  kyb_unknown_document_type: "That document type is not recognised. Refresh the page and try again.",
  // An employer's jobs, applicants and candidates.
  access_window_expired: "Your subscription has ended, so candidate profiles are closed to you. Renew it to open them again.",
  job_not_editable: "Pause this job before you change it. A closed job cannot be changed, but you can duplicate it.",
  job_invalid_transition: "This job has changed since you opened it. Refresh the page and try again.",
  job_salary_range_invalid: "The highest salary must be the same as the lowest, or more. Check both amounts.",
  job_details_invalid: "Some of the job's details do not agree with each other. Check them and save again.",
  candidate_not_found: "This candidate is not available any more. Go back and refresh the list.",
  discovery_city_invalid: "That does not look like the name of a city. Type the name only, without numbers.",
  discovery_state_invalid: "That state was not recognised. Choose one from the list.",
  discovery_skill_invalid: "One of the skills is empty or too long. Take it out or shorten it, then search again.",
  already_applied: "This candidate has already applied to this job. You can review their application in Applications.",
  shortlist_declined: "This candidate said no to this job, so you cannot invite them to it again. You can invite them to another job.",
  shortlist_already_accepted: "This candidate has already said yes to this job. You can see their application in Applications.",
  shortlist_refused: "You cannot invite this candidate to this job again. You can invite them to another job.",
  interview_not_at_stage: "Move this application to the interview stage first. Then you can set the interview.",
  interview_invalid: "The interview could not be saved. Check the date, the time and the link.",
  interview_time_in_past: TIME_PASSED,
  interview_time_too_far: TIME_TOO_FAR,
  meeting_url_invalid: LINK_NOT_USED,
  // AI Interviews an employer buys for a job.
  ai_interview_not_offered: "AI Interviews are not available right now.",
  ai_interview_not_for_this_job: "AI Interviews cannot be added to this job. It has to be open, and taking applications here on Bharatpath.",
  ai_interview_not_bought: "This job has no seats for this interview yet. Buy some first.",
  ai_interview_questions_invalid: "Some questions cannot be used. The reason is under each one.",
  ai_interview_language_unknown: "Interviews cannot be asked in this language. Choose another one.",
  ai_interview_too_many_priority: "An interview has six questions, so at most six can be Priority.",
  ai_interview_not_passed: "Shortlist this applicant first. Only applicants you have passed can be invited.",
  ai_interview_already_invited: "This applicant has already been invited. Refresh to see their interview.",
  ai_interview_no_seats: "No seats are left for this kind of interview. Buy more seats to invite more applicants.",
  ai_interview_applicant_unavailable: "This applicant cannot be invited right now. Try again later.",
  ai_interview_recordings_unavailable: "These recordings cannot be played. Refresh to see where this interview is now.",
  ai_interview_feedback_unavailable: "This feedback cannot be shown. Refresh to see where this interview is now.",
  ai_interview_not_cancellable: "They have already opened this invitation, so it cannot be cancelled.",
  hire_not_allowed: "Move this application to the decision stage first. Then you can propose the hire.",
  already_hired: "This candidate has already been hired for this job. Refresh to see the application.",
  message_invalid: "This message could not be sent. Check the text, the time and the link.",
  message_kind_invalid: "Choose what this message is about, then send it again.",
  message_content_refused: "Remove abusive content, requests for payment or requests for passwords and codes.",
  job_content_refused: "Remove abusive content or unsafe requests from the job before publishing.",
  employer_contact_unavailable: "Contact is unavailable for this application.",
  message_body_invalid: "Write a message of up to 2,000 characters.",
  message_time_required: "Choose the interview date and time.",
  message_time_in_past: TIME_PASSED,
  message_time_too_far: TIME_TOO_FAR,
  message_link_required: "Add the link to the assessment. It must start with https://.",
  message_link_invalid: LINK_NOT_USED,
  message_limit_reached: "You have sent this candidate as many messages as you can in a day. Try again tomorrow.",
  message_not_allowed_at_stage: "This application is closed, so you can no longer message this candidate.",
  // A college's students, codes and student files.
  college_onboarding_invalid: "Some details need attention. Check the marked fields, then send again.",
  college_onboarding_submitted: "This form was already sent, so it cannot be changed here. Contact Support if something in it is wrong.",
  college_student_not_found: "This student is not available to view. Go back to Students and refresh the list.",
  college_student_details_not_shared: "This student has not agreed to share these details. Only the student can change that.",
  college_student_resume_not_found: "This student has no confirmed resume yet, so there is nothing to open.",
  consent_required: "This student has not agreed to this. Only the student can change that.",
  referral_code_not_found: "We could not find that code. Refresh the list.",
  roster_import_not_found: "We could not find this upload. Go back to Students and upload the file again.",
  college_invitations_daily_limit: "You can send 5,000 invitations a day, and this file has more than you have left today. None were sent. Please try again tomorrow.",
  roster_import_closed: "This upload was already finished or discarded, so it cannot be changed. Upload the file again to start a new one.",
  roster_file_rejected: "This file could not be used. Upload a CSV with one student on each line.",
  roster_too_many_rows: "This file has more than 5,000 students. Split it into smaller files and upload them one at a time.",
  roster_too_large: "This file is larger than 1 MB. Split it into smaller files and upload them one at a time.",
  roster_empty: "There are no students in this file. Add them below the header row and upload it again.",
  roster_unreadable: "We could not read this file. Save it as a CSV and upload it again.",
  roster_no_contact_column: "The first row needs a column called phone or email. Fix the header row, or start from the template.",
  // Employers: the AI Candidate Search.
  ai_search_unavailable: "AI search is not available just now. Try again in a moment, or use the filters in Candidates.",
  ai_search_unsupported: "We could not turn that into a search. Try a skill, job title, location, years of experience or yearly pay in rupees.",
  search_limit: "You have 30 saved searches. Unsave one before saving another.",
  // Our own staff: signing in to the console, and who may do what.
  access_reason_required: "A reason is needed for this. Try again and give one.",
  reauthentication_required: "Confirm your password to do this. Nothing was changed.",
  mfa_required: "Set up an authenticator app under Settings, My account, to do this.",
  staff_mfa_check_unavailable: "Your authenticator could not be checked. Try again in a moment.",
  access_change_refused: "This change is not allowed, so nothing was changed. Refresh Staff & roles to see who holds what.",
  last_super_admin: "This is the last Super Admin, so it cannot be removed or suspended. Make someone else a Super Admin first.",
  staff_self_change: "You cannot change your own access. Another Super Admin has to.",
  staff_already_member: "That address is already staff. Open them in the list to change their roles.",
  staff_member_not_found: "We could not find this member of staff. Go back to Staff & roles and refresh the list.",
  staff_suspended: "Restore this person before changing their roles.",
  staff_assignment_not_found: "This person no longer holds that role. Refresh to see the roles they have.",
  staff_role_not_found: "This role no longer exists. Go back to Staff & roles and refresh the list.",
  role_already_held: "They already hold that role.",
  role_in_use: "Somebody still holds this role. Remove it from them first.",
  role_archived: "That role has been archived. Choose another one.",
  role_repeated: "The same role was chosen twice. Take one out, then save again.",
  role_name_invalid: "Give the role a name of up to 80 characters.",
  role_permissions_empty: "Tick at least one permission.",
  role_permission_unknown: "One of those permissions no longer exists. Refresh the page and tick them again.",
  role_permission_super_admin_only: "Only Super Admin can hold one of those permissions.",
  role_permission_requires_another: "One of those permissions needs another one ticked with it.",
  role_reason_not_applicable: "A reason can only be asked for a sensitive permission the role has.",
  system_role_fixed: "A built-in role keeps its name and cannot be archived.",
  super_admin_permissions_fixed: "Super Admin always has every permission.",
  super_admin_is_unscoped: "Super Admin cannot be limited or given an end date.",
  scope_size_invalid: "Choose between 1 and 200 organisations.",
  scope_grants_nothing: "Nothing in this role can be limited to chosen organisations. Take the limit off, or choose another role.",
  expiry_in_the_past: "The end date must be in the future.",
  expiry_needs_timezone: "The end date could not be read. Choose it again, then save.",
  // Our own staff: accounts, organisations and reviews.
  account_directory_unavailable: "The sign-in service could not be reached, so nothing was changed. Try again shortly.",
  admin_account_invalid: "Some invitation details are not valid. Please check the form.",
  identity_account_exists: "An account already exists for this email address. Search for it in People.",
  admin_candidate_not_found: "We could not find this person. Go back to People and refresh the list.",
  admin_organisation_not_found: NO_ORGANISATION,
  identity_tenant_not_found: NO_ORGANISATION,
  identity_tenant_already_suspended: "This organisation is already suspended. Refresh to see its status.",
  identity_tenant_not_suspended: "This organisation is not suspended, so there is nothing to lift. Refresh to see its status.",
  identity_tenant_not_suspendable: "BharatPath's own organisation cannot be suspended.",
  college_seats_refused: "That number of seats cannot be saved. Check the plan and the seats already in use.",
  college_seats_negative: "The number of seats cannot be below zero.",
  college_seats_below_used: "This college is already using more seats than that. Enter a higher number.",
  college_seats_no_plan: "This college has no active plan, so it cannot be given seats yet.",
  college_seats_exceed_plan: "The plan of this college does not include that many seats. Enter a lower number.",
  kyb_reason_required: "Add a remark. The organisation reads it on its verification page.",
  kyb_flags_invalid: "The ticked items could not be saved. Reopen the submission and tick them again.",
  kyb_flag_unknown_field: "One of the ticked items is not on the verification form. Reopen the submission and try again.",
  kyb_flag_duplicate: "The same field was ticked twice. Reopen the submission and try again.",
  kyb_flags_not_allowed: "Ticked fields cannot be sent with an approval. Untick them or choose Send back.",
  integrity_signal_not_found: "We could not find this flag. Go back to Approvals & flags and refresh the list.",
  integrity_signal_already_resolved: "Someone has already decided this flag. Refresh to see the decision.",
  dispute_not_found: "We could not find this dispute. Go back to Disputes and refresh the list.",
  dispute_closed: "This dispute is already closed. Refresh to see how it ended.",
  dispute_transition_invalid: "This dispute has already moved on. Refresh to see its status.",
  support_assignee_invalid: "That person does not answer help requests. Choose someone else.",
  analytics_window_invalid: "These dates cannot be shown. Put the first day before the last, or choose a shorter time.",
  audit_action_unknown: "That kind of action is not one we record. Choose one from the list.",
  audit_time_range_invalid: "The end time must be after the start time. Check both.",
  invalid_sort: "This list could not be put in that order. Refresh the page and try again.",
  insights_config_changed: "Someone else changed these settings, so yours were not saved. Refresh the page, then make your change again.",
  // Our own staff: courses, lists, discount codes and outside jobs.
  learner_not_found: "This person has not bought this course.",
  course_title_taken: "Another course already has this title. Choose a different one.",
  course_module_not_found: "This module no longer exists. Refresh the course.",
  course_not_publishable: "Add at least one lesson with a working video first. Then you can publish this course.",
  course_lesson_media_invalid: "This video could not be used. Check the YouTube link, or upload the file again.",
  course_marks_invalid: "Marks run from 1 to 100 for each video and assessment.",
  course_order_stale: "This list had changed, so nothing moved. It has been refreshed; drag again.",
  assessments_disabled: "Assessments are not switched on for students yet, so this stays a draft. Your work is saved.",
  assessment_not_publishable: "This assessment is not finished yet. Fix what is marked, then publish it again.",
  assessment_anchor_active: "A published assessment follows this. Take that assessment down first, then switch this off.",
  assessment_anchor_invalid: "Choose a video or a module of this course for the assessment to follow.",
  assessment_setting_invalid: "One of the settings is out of range. Check the pass mark, the attempts and the waiting time.",
  taxonomy_duplicate: "That option already exists under this parent. Choose the existing option or use another name.",
  taxonomy_changed: "Another administrator changed this entry. Refresh the list before trying again.",
  taxonomy_in_use: "This option is used by saved profiles. Hide or archive it instead.",
  search_filter_option_conflict: "Another option already uses this name or spelling. Change it here, or edit that option instead.",
  search_filter_option_invalid: "This option could not be saved. Check its name and its other spellings, then try again.",
  search_filter_option_not_found: "This option no longer exists. Refresh the list.",
  discount_code_taken: "That discount code already exists. Choose another code.",
  discount_code_terms_invalid: "Check the discount value and validity dates.",
  discount_code_not_found: "That discount code could not be found. Refresh the list.",
  required_field: "A title, a place and a link are needed. Fill in all three, then save again.",
  nothing_to_update: "Nothing was changed, so there is nothing to save. Edit something first.",
  invalid_link: "Use a link on the company's own website, starting with https://. Other job boards and short links are not accepted.",
  invalid_place: "Enter the name of a city in India, such as Pune.",
  location_not_in_india: "Listings are for jobs in India. Add the state after the city, such as Lucknow, Uttar Pradesh.",
  // Our own staff: messages to students.
  campaign_invalid_audience: "This message has nobody to go to, or too many people. Check the audience, then preview it again.",
  campaign_hourly_limit: "You have saved as many messages as you can in an hour. Try again in an hour.",
  campaigns_disabled: "Sending messages is switched off right now, so nothing was sent.",
  no_eligible_devices: "Nobody in this audience can get this on a phone. Choose other people, or send it to the inbox only.",
  missing_translation: "This message has no words in that language. Choose another language, or add the translation first.",
  test_device_not_allowed: "Only a draft can be tested, and only on an account set up for tests. Check both, then try again.",
  use_separate_test_device: "This test account has no phone signed in, or it already gets this message. Use another test account.",
  test_push_required: "Send a test to a phone first. Then this message can be approved.",
  independent_approval_required: "You wrote this message, so someone else has to approve it.",
  invalid_campaign_transition: "This message has moved on, or its time has passed. Refresh to see its status.",
  notification_recipient_not_found: "We could not find that account. Check the email address or the account ID.",
  preview_recently_queued: "A test went to this account a moment ago. Wait a few minutes before you send another.",
  refresh_template: "Another staff member updated this template. Reopen it before editing.",
  missing_config: "The template settings are missing. Fill them in, then save again.",
  draft_owned_by_another_author: "Someone else is working on this draft. Ask them to finish it or discard it first.",
  different_consent_required: "A streak reminder cannot become another kind of message, or the other way round. Make a new template instead.",
  no_draft: "There is no draft to review here. Refresh to see the latest version.",
  independent_review: "Someone else has to approve or reject your draft, and only its author can discard it.",
  review_required: "Someone else has to approve this draft before it can be published.",
  invalid_template_state: "That cannot be done with this template as it is now. Refresh to see its status.",
  // Kept from before: nothing sends these today.
  operation_in_progress: "An identical request is already being processed.",
  idempotency_key_reuse: "This request was already submitted with different details.",
  interview_unavailable: "Interview sessions are temporarily unavailable. Please try again later.",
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

const NO_ANSWER_IN_TIME = "We did not get an answer in time. Check your connection, then refresh to see whether it worked before you try again.";
const UNAVAILABLE = "BharatPath is temporarily unavailable. Please try again in a minute.";

/** What a status means when there is nothing closer to say. The app has the same words, but for 403. */
const STATUS_MESSAGES: Record<number, string> = {
  400: "We could not read what was sent. Check what you entered, then try again.",
  401: "Your session has expired. Please sign in again.",
  402: NEEDS_A_PLAN,
  403: "Your account does not have access to this. If you are part of a team, ask its owner. If not, contact Support.",
  404: "We could not find this. It may have been removed, so go back and refresh.",
  408: NO_ANSWER_IN_TIME,
  409: "This has changed since you opened it. Please refresh and try again.",
  413: TOO_LARGE_TO_SEND,
  422: "Some details need attention. Please check your answers and try again.",
  500: "Something went wrong on our end. Please try again.",
  502: UNAVAILABLE,
  503: UNAVAILABLE,
  504: "BharatPath took too long to answer. Refresh to see whether it worked, then try again if it did not.",
};

/** These titles name a kind of refusal, not this one, or are notes to us: they are for logs. */
const GENERAL_TITLE = /^(Internal error|Resource not found|Resource state conflict|Request failed validation|Permission denied|Authentication required|Invalid or expired token|Too many requests)$|misconfigured/;

/** The wait the server gave, as a person would say it. */
function inAbout(seconds: number): string {
  if (seconds <= 10) return "in a few seconds";
  if (seconds < 60) return "in less than a minute";
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return minutes === 1 ? "in about a minute" : `in about ${minutes} minutes`;
  const hours = Math.ceil(seconds / 3600);
  if (hours < 24) return hours === 1 ? "in about an hour" : `in about ${hours} hours`;
  return "in about a day";
}

/** The start of the number this request has in our logs, short enough to read out. The app's begin with "req_". */
function supportNumber(requestId: unknown): string {
  const number = typeof requestId === "string" ? requestId.replace(/^req_/, "").slice(0, 8) : "";
  return number ? ` If it keeps happening, tell Support this number: ${number}.` : "";
}

/** What to say when the code has no words: the wait, the server's own reason, or what the status means. */
function messageForStatus(status: number, problem: ProblemDetail | null): string | undefined {
  const wait = status === 429 ? Number(problem?.params?.retry_after_seconds) : 0;
  if (wait > 0) return `${TOO_MANY_TRIES} Please try again ${inAbout(wait)}.`;

  const title = typeof problem?.title === "string" ? problem.title.trim() : "";
  if (title && status >= 400 && status < 500 && status !== 401 && !GENERAL_TITLE.test(title)) return title;
  if (status === 429) return CODE_MESSAGES.rate_limited;

  if (status < 500) return STATUS_MESSAGES[status];
  return (STATUS_MESSAGES[status] ?? STATUS_MESSAGES[500]) + supportNumber(problem?.request_id);
}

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
 * The server has no such route: the website went out before it. Its own "not
 * found" about a thing always carries a code.
 */
export function isMissingRoute(error: unknown): boolean {
  return getApiErrorStatus(error) === 404 && !getApiErrorCode(error);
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

  // A page from in front of the API instead of its answer: the status still says what happened.
  const status = error.status === "PARSING_ERROR" ? error.originalStatus : error.status;
  if (typeof status === "number") {
    return messageForStatus(status, problemFrom(error.data)) ?? fallback;
  }

  if (error.status === "TIMEOUT_ERROR") {
    return NO_ANSWER_IN_TIME;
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
  const words = messageForCode(code);
  // The status says "too many tries", because the wait is in the answer.
  if (words && code !== "rate_limited") {
    return words;
  }

  if (code === "view_cap_reached") {
    const window = getApiErrorParams(error)?.window;
    return PROFILE_LIMIT_MESSAGES[String(window)] ?? PROFILE_LIMIT_MESSAGES.HOURLY;
  }

  if (isFetchBaseQueryError(error)) {
    return messageFromFetchError(error, fallback);
  }

  const status = getApiErrorStatus(error);
  return (status && messageForStatus(status, null)) || fallback;
}
