"""interview - errors raised by more than one service in this module."""

from __future__ import annotations

from app.core.errors import ConflictError, NotFoundError


class InterviewSessionNotFoundError(NotFoundError):
    code = "interview_session_not_found"
    title = "Interview session not found"


class InterviewSessionNotOpenError(ConflictError):
    code = "interview_session_not_open"
    title = "This session is no longer being recorded"


class InterviewAnswerNotUploadedError(ConflictError):
    code = "interview_answer_not_uploaded"
    title = "The answer has not been uploaded"
