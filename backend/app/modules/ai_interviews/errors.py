"""ai_interviews - errors raised by more than one service in this module."""

from __future__ import annotations

from app.core.errors import ConflictError, NotFoundError, ValidationError


class NotOfferedError(NotFoundError):
    code = "ai_interview_not_offered"
    title = "AI Interviews are not available yet"


class NotForThisJobError(ConflictError):
    """`params.reason`: `APPLIES_ELSEWHERE` or `JOB_CLOSED`."""

    code = "ai_interview_not_for_this_job"
    title = "AI Interviews cannot be added to this job"


class NotBoughtError(ConflictError):
    """`params.kind`, when it was one kind that was asked for."""

    code = "ai_interview_not_bought"
    title = "Buy an AI Interview package for this job first"


class QuestionsInvalidError(ValidationError):
    """`params.problems` is `[{index, problem}]`, by place in the list sent."""

    code = "ai_interview_questions_invalid"
    title = "Some questions cannot be used"


class TooManyPriorityError(ValidationError):
    code = "ai_interview_too_many_priority"
    title = "An interview has six questions, so at most six can be Priority"


class NotPassedError(ConflictError):
    """`params.stage` is where the application is."""

    code = "ai_interview_not_passed"
    title = "Only an applicant you have passed can be invited"


class AlreadyInvitedError(ConflictError):
    code = "ai_interview_already_invited"
    title = "This applicant has already been invited"


class NoSeatsError(ConflictError):
    """`params.kind` is the one that has run out. The other may have seats."""

    code = "ai_interview_no_seats"
    title = "No seats are left for this kind of interview"


class ApplicantUnavailableError(ConflictError):
    """Hidden by an integrity check, as their CV is. Never says so."""

    code = "ai_interview_applicant_unavailable"
    title = "This applicant cannot be invited right now"


class InterviewNotFoundError(NotFoundError):
    code = "ai_interview_not_found"
    title = "Interview not found"


class RecordingsUnavailableError(ConflictError):
    """`params.reason`: NOT_SUBMITTED, DELETED, APPLICANT_UNAVAILABLE."""

    code = "ai_interview_recordings_unavailable"
    title = "These recordings cannot be played"


class FeedbackUnavailableError(ConflictError):
    """`params.reason`: as for the recordings, which it is deleted with."""

    code = "ai_interview_feedback_unavailable"
    title = "This feedback cannot be shown"


class NotCancellableError(ConflictError):
    code = "ai_interview_not_cancellable"
    title = "Only an invitation that has not been opened can be cancelled"


class NotOpenError(ConflictError):
    """`params.state` says why: EXPIRED, CANCELLED, DECLINED, SUBMITTED."""

    code = "ai_interview_not_open"
    title = "This interview is no longer open"


class ConsentChangedError(ConflictError):
    code = "ai_interview_consent_changed"
    title = "Read the updated consent before you start"


class KindNotOfferedError(ConflictError):
    """`params.kind` is what the employer asked for."""

    code = "ai_interview_kind_not_offered"
    title = "This interview is answered in audio"


class QuestionNotAskedError(NotFoundError):
    code = "ai_interview_question_not_found"
    title = "That question has not been asked"


class AnswerAlreadyStoredError(ConflictError):
    code = "ai_interview_answer_already_stored"
    title = "This question is already answered"


class AnswerNotUploadedError(ConflictError):
    code = "ai_interview_answer_not_uploaded"
    title = "The recording has not arrived yet"


class RecordingRejectedError(ValidationError):
    """`code` says why: `answer_too_large`, `answer_too_small`,
    `answer_not_audio`, `answer_not_video`, `answer_duration_out_of_range`."""

    title = "The recording could not be used"
