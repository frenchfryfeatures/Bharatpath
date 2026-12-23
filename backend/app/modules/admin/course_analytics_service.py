"""admin - one course's analytics (2026-12-22): who bought it, where each
person is, and how its lessons and assessments are going.

**Every look is one cross-tenant read** through `service._reveal`: the audit
row on the request's session first, then the read-only bypass session. The row
says which course was looked at and that a list was searched, never what for; a
learner's page is recorded against that learner.

**Contacts leave masked, whoever asks.** Reading one whole is a HIGH-risk
permission that wants a reason and an authenticator, which these routes do not
ask for, so a role that holds it uses the candidate's page like everybody else.
Such a role may still *search* by part of a contact, as on every people list.
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import UTC, datetime
from typing import Any

from fastapi import status
from sqlalchemy.engine import RowMapping
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditAction
from app.core.errors import NotFoundError
from app.core.listing import SortOrder, ordering
from app.core.pagination import clamp_limit
from app.core.tenant import TenantContext
from app.modules.admin import course_analytics_repository as repo
from app.modules.admin.course_analytics_schemas import (
    CourseAnalytics,
    CourseAssessmentStat,
    CourseLearnerDetail,
    CourseLearnerRow,
    CourseLearnersPage,
    CourseLessonStat,
    CourseQuestionStat,
    LearnerAssessment,
    LearnerAttempt,
    LearnerCounts,
    LearnerLesson,
)
from app.modules.admin.domain import mask_email, mask_phone
from app.modules.admin.service import _person, _reveal, _sorted
from app.modules.courses import assessment_service
from app.modules.courses.domain import INACTIVE_AFTER_DAYS, LearnerStatus
from app.modules.courses.service import CourseNotFoundError
from app.modules.notifications import service as notifications_service


class LearnerNotFoundError(NotFoundError):
    code = "learner_not_found"
    title = "This person has not bought this course"
    status_code = status.HTTP_404_NOT_FOUND


async def _course_title(reader: AsyncSession, code: str) -> str:
    title = await repo.course_title(reader, code=code)
    if title is None:
        raise CourseNotFoundError()
    return title


async def _stalled_after_days(session: AsyncSession, *, now: datetime) -> int:
    """How long away makes a learner *stalled*: the reminders' own number, so
    the people this screen calls stalled are the ones being reminded."""
    rules, _ = await notifications_service.load_course_nudge_rules(session, now=now)
    return rules.inactive_after_days


def _learner(row: RowMapping) -> CourseLearnerRow:
    return CourseLearnerRow(
        user_id=row["user_id"],
        full_name=row["full_name"],
        email_masked=mask_email(row["email"]),
        phone_masked=mask_phone(row["phone"]),
        purchased_at=row["purchased_at"],
        status=row["status"],
        percent=row["percent"],
        lessons_completed=row["lessons_completed"],
        lessons_total=row["lessons_total"],
        assessments_passed=row["assessments_passed"],
        assessments_total=row["assessments_total"],
        assessments_failing=row["assessments_failing"],
        attempts=row["attempts"],
        last_activity_at=row["last_activity_at"],
        days_inactive=row["days_inactive"],
        completed_at=row["completed_at"],
        last_nudge_at=row["last_nudge_at"],
    )


async def course_analytics(
    session: AsyncSession, *, ctx: TenantContext, code: str, request_id: str | None = None
) -> CourseAnalytics:
    now = datetime.now(UTC)
    stalled_after_days = await _stalled_after_days(session, now=now)
    async with _reveal(
        session,
        ctx,
        action=AuditAction.ADMIN_BYPASS_SESSION_OPENED,
        target_type="course",
        target_id=code,
        request_id=request_id,
        metadata={"view": "course_analytics", "course": code},
    ) as reader:
        title = await _course_title(reader, code)
        totals = await repo.status_totals(
            reader, code=code, now=now, stalled_after_days=stalled_after_days
        )
        lessons = await repo.lesson_funnel(reader, code=code)
        assessments = await repo.assessment_stats(reader, code=code)
        questions: dict[uuid.UUID, list[CourseQuestionStat]] = defaultdict(list)
        for row in await repo.question_stats(reader, code=code):
            questions[row["assessment_id"]].append(
                CourseQuestionStat(
                    position=row["position"],
                    attempts=row["attempts"],
                    correct_rate=row["correct_rate"],
                )
            )
    return CourseAnalytics(
        code=code,
        title=title,
        stalled_after_days=stalled_after_days,
        inactive_after_days=INACTIVE_AFTER_DAYS,
        learners=LearnerCounts(
            enrolled=totals["enrolled"],
            not_started=totals["not_started"],
            in_progress=totals["in_progress"],
            stalled=totals["stalled"],
            inactive=totals["inactive"],
            completed=totals["completed"],
        ),
        average_percent=totals["average_percent"],
        average_days_to_complete=totals["average_days_to_complete"],
        lessons=[
            CourseLessonStat(
                lesson_id=r["lesson_id"],
                title=r["title"],
                module_title=r["module_title"],
                started=r["started"],
                completed=r["completed"],
            )
            for r in lessons
        ],
        assessments=[
            CourseAssessmentStat(
                assessment_id=r["assessment_id"],
                title=r["title"],
                anchor_kind=r["anchor_kind"],
                required=r["required"],
                status=r["status"],
                pass_percent=r["pass_percent"],
                learners_attempted=r["learners_attempted"],
                learners_passed=r["learners_passed"],
                attempts=r["attempts"],
                average_best_percent=r["average_best_percent"],
                average_attempts_to_pass=r["average_attempts_to_pass"],
                questions=questions[r["assessment_id"]],
            )
            for r in assessments
        ],
    )


async def list_course_learners(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    code: str,
    statuses: list[LearnerStatus] | None,
    query: str | None,
    sort: str,
    order: SortOrder | None,
    cursor: str | None,
    limit: int | None,
    request_id: str | None = None,
) -> CourseLearnersPage:
    size = clamp_limit(limit)
    sorting = ordering(repo.COURSE_LEARNER_SORTS, sort=sort, order=order, cursor=cursor)
    person = _person(ctx, query)
    wanted: list[str] | None = sorted(set(statuses)) if statuses else None
    now = datetime.now(UTC)
    stalled_after_days = await _stalled_after_days(session, now=now)
    async with _reveal(
        session,
        ctx,
        action=AuditAction.ADMIN_BYPASS_SESSION_OPENED,
        target_type="course",
        target_id=code,
        request_id=request_id,
        metadata={
            "view": "course_learners",
            "course": code,
            "statuses": wanted,
            **person.audit(),
            **_sorted(sort, order),
        },
    ) as reader:
        await _course_title(reader, code)
        rows = await repo.learners(
            reader,
            code=code,
            now=now,
            stalled_after_days=stalled_after_days,
            statuses=wanted,
            person=person,
            ordering=sorting,
            limit=size,
        )
    return CourseLearnersPage(
        items=[_learner(r) for r in rows], next_cursor=sorting.next_cursor(rows, size)
    )


async def get_course_learner(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    code: str,
    user_id: uuid.UUID,
    request_id: str | None = None,
) -> CourseLearnerDetail:
    now = datetime.now(UTC)
    stalled_after_days = await _stalled_after_days(session, now=now)
    async with _reveal(
        session,
        ctx,
        action=AuditAction.ADMIN_BYPASS_SESSION_OPENED,
        target_type="user",
        target_id=user_id,
        request_id=request_id,
        metadata={"view": "course_learner", "course": code},
    ) as reader:
        await _course_title(reader, code)
        row = await repo.learner_row(
            reader, code=code, user_id=user_id, now=now, stalled_after_days=stalled_after_days
        )
        if row is None:
            raise LearnerNotFoundError()
        lessons = await repo.learner_lessons(reader, code=code, user_id=user_id)
        attempts = await repo.learner_attempts(reader, code=code, user_id=user_id)
        # The learner's own rules decide the state: staff see what the learner
        # sees, never a second opinion of it.
        states = await assessment_service.assessment_states(
            reader, user_id=user_id, code=code, now=now
        )

    by_assessment: dict[uuid.UUID, list[RowMapping]] = defaultdict(list)
    for attempt in attempts:
        by_assessment[attempt["assessment_id"]].append(attempt)
    assessments = [
        LearnerAssessment(
            assessment_id=state.assessment.id,
            title=state.assessment.title,
            state=state.state,
            required=state.assessment.required,
            attempts_left=state.attempts_left,
            available_at=state.available_at,
            attempts=_attempts(by_assessment.pop(state.assessment.id, [])),
        )
        for state in states
    ]
    assessments += [
        LearnerAssessment(
            assessment_id=assessment_id,
            title=made[0]["assessment_title"],
            state="TAKEN_DOWN",
            required=False,
            attempts_left=0,
            available_at=None,
            attempts=_attempts(made),
        )
        for assessment_id, made in by_assessment.items()
    ]
    return CourseLearnerDetail(
        learner=_learner(row),
        lessons=[
            LearnerLesson(
                lesson_id=r["lesson_id"],
                title=r["title"],
                module_title=r["module_title"],
                duration_seconds=r["duration_seconds"],
                furthest_seconds=r["furthest_seconds"],
                first_opened_at=r["first_opened_at"],
                completed_at=r["completed_at"],
            )
            for r in lessons
        ],
        assessments=assessments,
    )


def _attempts(rows: list[Any]) -> list[LearnerAttempt]:
    return [
        LearnerAttempt(
            number=r["number"],
            started_at=r["started_at"],
            submitted_at=r["submitted_at"],
            percent=r["percent"],
            passed=r["passed"],
        )
        for r in rows
    ]
