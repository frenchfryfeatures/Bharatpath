"""courses - HTTP layer

Catalogue, lessons, progress, purchase, +30 contribution.

Routes only. No business logic, no repository access.
import-linter enforces the second half of that sentence.

Pay-first (R13): a course is a tool, so the catalogue, checkout and every
assessment route need an active subscription. The course itself is **locked until bought**: its
syllabus is visible, and no lesson is playable. **There is no completion
route** -- a candidate reports progress through a lesson, and the server
decides when the course is complete (`courses/service.py`). The same goes for
assessments: a learner sends answers and the server grades them, and **nothing
here can mark one passed**.
"""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Request, status

from app.core.deps import (
    CANDIDATE,
    CurrentUser,
    DbSession,
    get_request_id,
    require_active_subscription,
    require_role,
)
from app.modules.billing import service as billing_service
from app.modules.billing.schemas import CheckoutResponse
from app.modules.courses import assessment_service, service
from app.modules.courses.assessment_domain import LearnerQuestion
from app.modules.courses.schemas import (
    AssessmentDetail,
    AssessmentSummary,
    AttemptHistoryItem,
    AttemptQuestions,
    AttemptResult,
    CourseDetailResponse,
    CourseResponse,
    LearnerQuestionSchema,
    LessonProgressRequest,
    LessonProgressResponse,
    LessonSchema,
    ModuleSchema,
    OptionSchema,
    QuestionReviewSchema,
    SubmitRequest,
)

router = APIRouter()

PayingCandidate = [Depends(require_role(CANDIDATE)), Depends(require_active_subscription)]


@router.get(
    "",
    response_model=list[CourseResponse],
    dependencies=PayingCandidate,
    summary="Courses on sale, and which the candidate owns",
)
async def list_courses(user: CurrentUser, session: DbSession) -> list[CourseResponse]:
    entries = await service.list_catalogue(session, user_id=user.user_id)
    return [
        CourseResponse(
            id=entry.course.id,
            code=entry.course.code,
            title=entry.course.title,
            price_minor=entry.course.price_minor,
            purchased=entry.purchased,
            completed=entry.completed,
            locked=not entry.purchased,
            lessons_total=entry.lessons_total,
            lessons_completed=entry.lessons_completed,
            assessments_total=entry.assessments_total,
            assessments_passed=entry.assessments_passed,
            percent_complete=entry.percent_complete,
        )
        for entry in entries
    ]


def _summary(state: assessment_service.AssessmentState) -> AssessmentSummary:
    record = state.assessment
    return AssessmentSummary(
        id=record.id,
        title=record.title,
        anchor_kind=record.anchor_kind,
        lesson_id=record.lesson_id,
        required=record.required,
        state=state.state,
        pass_percent=record.pass_percent,
        attempts_left=state.attempts_left,
        available_at=state.available_at,
        best_percent=state.best_percent,
        question_count=state.question_count,
    )


def _questions(
    attempt: assessment_service.AttemptRecord, questions: list[LearnerQuestion]
) -> AttemptQuestions:
    return AttemptQuestions(
        attempt_id=attempt.id,
        number=attempt.number,
        questions=[
            LearnerQuestionSchema(
                key=q.key,
                type=q.type,
                prompt=q.prompt,
                options=[OptionSchema(key=key, text=text) for key, text in q.options],
                unit=q.unit,
                marks=q.marks,
            )
            for q in questions
        ],
    )


@router.get(
    "/{course_id}",
    response_model=CourseDetailResponse,
    dependencies=PayingCandidate,
    summary="A course's modules and lessons; playable only once bought",
)
async def get_course(
    course_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> CourseDetailResponse:
    view = await service.course_detail(session, user_id=user.user_id, course_id=course_id)
    # What follows the videos is shown only to someone who can take it.
    placed = (
        await assessment_service.course_assessments(
            session, user_id=user.user_id, code=view.course.code
        )
        if view.purchased
        else assessment_service.CourseAssessments(by_module={}, course=())
    )
    return CourseDetailResponse(
        id=view.course.id,
        code=view.course.code,
        title=view.course.title,
        price_minor=view.course.price_minor,
        purchased=view.purchased,
        completed=view.completed,
        locked=not view.purchased,
        lessons_total=view.lessons_total,
        lessons_completed=view.lessons_completed,
        assessments_total=view.assessments_total,
        assessments_passed=view.assessments_passed,
        percent_complete=view.percent_complete,
        course_assessments=[_summary(state) for state in placed.course],
        modules=[
            ModuleSchema(
                id=m.module.id,
                title=m.module.title,
                lessons=[
                    LessonSchema(
                        id=item.lesson.id,
                        title=item.lesson.title,
                        description=item.lesson.description,
                        duration_seconds=item.lesson.duration_seconds,
                        media_kind=item.lesson.media_kind,
                        media_url=item.media_url,
                        position_seconds=item.position_seconds,
                        completed=item.completed_at is not None,
                    )
                    for item in m.lessons
                ],
                assessments=[_summary(state) for state in placed.by_module.get(m.module.id, ())],
            )
            for m in view.modules
        ],
    )


@router.post(
    "/{course_id}/lessons/{lesson_id}/progress",
    response_model=LessonProgressResponse,
    dependencies=PayingCandidate,
    summary="Report where the candidate is in a lesson",
)
async def record_progress(
    course_id: uuid.UUID,
    lesson_id: uuid.UUID,
    payload: LessonProgressRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> LessonProgressResponse:
    """Send every ~15 seconds while playing, and on pause and close. The
    server decides when a lesson counts as watched -- 10 seconds after it was
    first opened, wherever the player is -- and completes the course when the
    last one is. 409 `course_not_purchased` for a course not bought."""
    result = await service.record_progress(
        session,
        user_id=user.user_id,
        course_id=course_id,
        lesson_id=lesson_id,
        position_seconds=payload.position_seconds,
        request_id=get_request_id(request),
    )
    return LessonProgressResponse(
        lesson_id=lesson_id,
        position_seconds=result.progress.position_seconds,
        completed=result.progress.completed_at is not None,
        lessons_total=result.lessons_total,
        lessons_completed=result.lessons_completed,
        percent_complete=result.percent_complete,
        course_completed=result.course_completed,
    )


ASSESSMENT = "/{course_id}/assessments/{assessment_id}"


@router.get(
    ASSESSMENT,
    response_model=AssessmentDetail,
    dependencies=PayingCandidate,
    summary="One assessment, and the attempt already open if there is one",
)
async def get_assessment(
    course_id: uuid.UUID, assessment_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> AssessmentDetail:
    """404 `assessment_not_found` for a draft, a switched-off or another
    course's; 409 `course_not_purchased` before the course is bought."""
    state, open_attempt = await assessment_service.assessment_view(
        session, user_id=user.user_id, course_id=course_id, assessment_id=assessment_id
    )
    return AssessmentDetail(
        **_summary(state).model_dump(),
        open_attempt=_questions(*open_attempt) if open_attempt else None,
    )


@router.post(
    ASSESSMENT + "/attempts",
    response_model=AttemptQuestions,
    status_code=status.HTTP_201_CREATED,
    dependencies=PayingCandidate,
    summary="Start an attempt, or take up the one already open",
)
async def start_attempt(
    course_id: uuid.UUID, assessment_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> AttemptQuestions:
    """Starting costs nothing: an attempt counts only when submitted, so an
    app closed halfway loses nothing. 409 `assessment_locked` while the videos
    it follows are unwatched, `assessment_cooldown` (with `params.available_at`)
    when the round's attempts are used, `assessment_already_passed` once passed."""
    attempt, questions = await assessment_service.start_attempt(
        session, user_id=user.user_id, course_id=course_id, assessment_id=assessment_id
    )
    return _questions(attempt, questions)


@router.post(
    ASSESSMENT + "/attempts/{attempt_id}/submit",
    response_model=AttemptResult,
    dependencies=PayingCandidate,
    summary="Submit answers; graded once, here",
)
async def submit_attempt(
    course_id: uuid.UUID,
    assessment_id: uuid.UUID,
    attempt_id: uuid.UUID,
    payload: SubmitRequest,
    request: Request,
    user: CurrentUser,
    session: DbSession,
) -> AttemptResult:
    """422 `assessment_answer_invalid` (`params.reason`) for an answer that is
    not an answer -- an unknown question or option, the wrong shape, a number
    that is not one -- and nothing is written, so the attempt stays open. A
    question left out is wrong. 409 `assessment_attempt_not_open` for a second
    submit."""
    result = await assessment_service.submit_attempt(
        session,
        user_id=user.user_id,
        course_id=course_id,
        assessment_id=assessment_id,
        attempt_id=attempt_id,
        answers=payload.answers,
        request_id=get_request_id(request),
    )
    return AttemptResult(
        percent=result.percent,
        passed=result.passed,
        attempts_left=result.attempts_left,
        available_at=result.available_at,
        course_completed=result.course_completed,
        review=(
            None
            if result.review is None
            else [
                QuestionReviewSchema(
                    question_key=r.question_key,
                    correct=r.correct,
                    correct_answer=r.correct_answer,
                    reason=r.reason,
                )
                for r in result.review
            ]
        ),
    )


@router.get(
    ASSESSMENT + "/attempts",
    response_model=list[AttemptHistoryItem],
    dependencies=PayingCandidate,
    summary="The candidate's submitted attempts, oldest first",
)
async def list_attempts(
    course_id: uuid.UUID, assessment_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> list[AttemptHistoryItem]:
    history = await assessment_service.attempt_history(
        session, user_id=user.user_id, course_id=course_id, assessment_id=assessment_id
    )
    return [
        AttemptHistoryItem(
            number=a.number,
            submitted_at=a.submitted_at,
            percent=a.percent,
            passed=a.passed,
        )
        for a in history
    ]


@router.post(
    "/{course_id}/checkout",
    response_model=CheckoutResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=PayingCandidate,
    summary="Buy a course",
)
async def checkout_course(
    course_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> CheckoutResponse:
    """Nothing is granted here; the purchase is recorded when the gateway's
    signed callback has been processed."""
    payment = await billing_service.checkout_course(
        session, user_id=user.user_id, course_id=course_id
    )
    return CheckoutResponse.of(payment)
