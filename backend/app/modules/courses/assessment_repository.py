"""courses - assessment data access (2026-12-21).

Private to the module (import-linter `module-privacy`). The tables are in
`assessment_models.py`; what may be written to them, and by whom, is held by the
database (`guard_course_assessment_attempt`, the grants in migration 0046).

An assessment's content is never read through the learner's path from here:
`latest_versions` hands the whole document to the service, and the service
decides what leaves (`assessment_domain.learner_questions`).
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable
from datetime import datetime

from sqlalchemy import and_, func, or_, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.models import ConfigValue
from app.modules.courses.assessment_models import (
    CourseAssessment,
    CourseAssessmentAnswer,
    CourseAssessmentAttempt,
    CourseAssessmentReset,
    CourseAssessmentVersion,
    CourseSettings,
)
from app.modules.courses.models import CourseLesson, CourseModule


async def current_config(session: AsyncSession, *, key: str, now: datetime) -> ConfigValue | None:
    """The newest row for `key` already in effect (each module keeps its own,
    like `notifications.repository.current_config`)."""
    result = await session.execute(
        select(ConfigValue)
        .where(ConfigValue.key == key, ConfigValue.effective_from <= now)
        .order_by(ConfigValue.version.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()


# --- assessments --------------------------------------------------------------
async def get_assessment(
    session: AsyncSession, *, assessment_id: uuid.UUID, lock: bool = False
) -> CourseAssessment | None:
    query = select(CourseAssessment).where(CourseAssessment.id == assessment_id)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    return (await session.execute(query)).scalar_one_or_none()


async def assessments_for_course(session: AsyncSession, *, code: str) -> list[CourseAssessment]:
    """In the order they were made: `sort_order` then creation."""
    result = await session.execute(
        select(CourseAssessment)
        .where(CourseAssessment.course_code == code)
        .order_by(CourseAssessment.sort_order, CourseAssessment.created_at, CourseAssessment.id)
    )
    return list(result.scalars())


async def last_assessment_order(session: AsyncSession, *, code: str) -> int:
    result = await session.execute(
        select(func.max(CourseAssessment.sort_order)).where(CourseAssessment.course_code == code)
    )
    return result.scalar_one() or 0


async def insert_assessment(session: AsyncSession, **values: object) -> CourseAssessment:
    row = CourseAssessment(**values)
    session.add(row)
    await session.flush()
    await session.refresh(row)
    return row


async def save(session: AsyncSession, row: object) -> None:
    await session.flush()
    await session.refresh(row)


async def live_assessments(session: AsyncSession, *, code: str) -> list[CourseAssessment]:
    """What a learner can be asked: published and switched on."""
    result = await session.execute(
        select(CourseAssessment)
        .where(
            CourseAssessment.course_code == code,
            CourseAssessment.status == "PUBLISHED",
            CourseAssessment.active.is_(True),
        )
        .order_by(CourseAssessment.sort_order, CourseAssessment.created_at, CourseAssessment.id)
    )
    return list(result.scalars())


# --- versions -----------------------------------------------------------------
async def insert_version(
    session: AsyncSession,
    *,
    assessment_id: uuid.UUID,
    version: int,
    definition: dict[str, object],
    created_by: uuid.UUID | None,
) -> CourseAssessmentVersion:
    row = CourseAssessmentVersion(
        assessment_id=assessment_id,
        version=version,
        definition=definition,
        created_by=created_by,
    )
    session.add(row)
    await session.flush()
    return row


async def latest_versions(
    session: AsyncSession, *, assessment_ids: Iterable[uuid.UUID]
) -> dict[uuid.UUID, CourseAssessmentVersion]:
    """The newest saved definition of each assessment."""
    ids = list(assessment_ids)
    if not ids:
        return {}
    newest = (
        select(
            CourseAssessmentVersion.assessment_id,
            func.max(CourseAssessmentVersion.version).label("version"),
        )
        .where(CourseAssessmentVersion.assessment_id.in_(ids))
        .group_by(CourseAssessmentVersion.assessment_id)
        .subquery()
    )
    result = await session.execute(
        select(CourseAssessmentVersion).join(
            newest,
            and_(
                CourseAssessmentVersion.assessment_id == newest.c.assessment_id,
                CourseAssessmentVersion.version == newest.c.version,
            ),
        )
    )
    return {row.assessment_id: row for row in result.scalars()}


# --- anchors ------------------------------------------------------------------
async def holds_lesson(session: AsyncSession, *, lesson_id: uuid.UUID) -> bool:
    """Is a live assessment (published and switched on) anchored to this video?"""
    result = await session.execute(
        select(CourseAssessment.id)
        .where(
            CourseAssessment.lesson_id == lesson_id,
            CourseAssessment.status == "PUBLISHED",
            CourseAssessment.active.is_(True),
        )
        .limit(1)
    )
    return result.first() is not None


async def holds_module(session: AsyncSession, *, module_id: uuid.UUID) -> bool:
    """A live assessment anchored to the module, or to a video in it."""
    in_module = select(CourseLesson.id).where(CourseLesson.module_id == module_id)
    result = await session.execute(
        select(CourseAssessment.id)
        .where(
            or_(
                CourseAssessment.module_id == module_id,
                CourseAssessment.lesson_id.in_(in_module),
            ),
            CourseAssessment.status == "PUBLISHED",
            CourseAssessment.active.is_(True),
        )
        .limit(1)
    )
    return result.first() is not None


async def lesson_in_course(
    session: AsyncSession, *, lesson_id: uuid.UUID, code: str
) -> CourseLesson | None:
    result = await session.execute(
        select(CourseLesson)
        .join(CourseModule, CourseModule.id == CourseLesson.module_id)
        .where(CourseLesson.id == lesson_id, CourseModule.course_code == code)
    )
    return result.scalar_one_or_none()


async def module_in_course(
    session: AsyncSession, *, module_id: uuid.UUID, code: str
) -> CourseModule | None:
    result = await session.execute(
        select(CourseModule).where(CourseModule.id == module_id, CourseModule.course_code == code)
    )
    return result.scalar_one_or_none()


async def lessons_of_course(
    session: AsyncSession, *, code: str, ids: Iterable[uuid.UUID], lock: bool = False
) -> list[CourseLesson]:
    wanted = list(ids)
    if not wanted:
        return []
    query = (
        select(CourseLesson)
        .join(CourseModule, CourseModule.id == CourseLesson.module_id)
        .where(CourseLesson.id.in_(wanted), CourseModule.course_code == code)
    )
    if lock:
        query = query.with_for_update(of=CourseLesson).execution_options(populate_existing=True)
    return list((await session.execute(query)).scalars())


async def assessments_of_course(
    session: AsyncSession, *, code: str, ids: Iterable[uuid.UUID], lock: bool = False
) -> list[CourseAssessment]:
    wanted = list(ids)
    if not wanted:
        return []
    query = select(CourseAssessment).where(
        CourseAssessment.id.in_(wanted), CourseAssessment.course_code == code
    )
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    return list((await session.execute(query)).scalars())


# --- course settings ----------------------------------------------------------
async def marks_mode(session: AsyncSession, *, code: str) -> str | None:
    result = await session.execute(
        select(CourseSettings.marks_mode).where(CourseSettings.course_code == code)
    )
    return result.scalar_one_or_none()


async def set_marks_mode(session: AsyncSession, *, code: str, mode: str) -> None:
    """One row per course, created the first time staff choose."""
    await session.execute(
        pg_insert(CourseSettings)
        .values(course_code=code, marks_mode=mode)
        .on_conflict_do_update(
            index_elements=[CourseSettings.course_code],
            set_={"marks_mode": mode, "updated_at": func.now()},
        )
    )


# --- attempts -----------------------------------------------------------------
async def lock_attempts(
    session: AsyncSession, *, user_id: uuid.UUID, assessment_id: uuid.UUID
) -> None:
    """Serialise starts for one learner and one assessment, so a double tap finds
    the first open attempt instead of racing it to a second (which the partial
    unique index would refuse, as a 500)."""
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"course-assessment:{user_id}:{assessment_id}"},
    )


async def attempts_for(
    session: AsyncSession, *, user_id: uuid.UUID, assessment_ids: Iterable[uuid.UUID]
) -> list[CourseAssessmentAttempt]:
    """Every attempt, open or settled, oldest first."""
    ids = list(assessment_ids)
    if not ids:
        return []
    result = await session.execute(
        select(CourseAssessmentAttempt)
        .where(
            CourseAssessmentAttempt.user_id == user_id,
            CourseAssessmentAttempt.assessment_id.in_(ids),
        )
        .order_by(CourseAssessmentAttempt.assessment_id, CourseAssessmentAttempt.number)
    )
    return list(result.scalars())


async def get_attempt(
    session: AsyncSession,
    *,
    attempt_id: uuid.UUID,
    user_id: uuid.UUID,
    assessment_id: uuid.UUID,
    lock: bool = False,
) -> CourseAssessmentAttempt | None:
    """Only this learner's, and only of this assessment: any other id is simply
    not found."""
    query = select(CourseAssessmentAttempt).where(
        CourseAssessmentAttempt.id == attempt_id,
        CourseAssessmentAttempt.user_id == user_id,
        CourseAssessmentAttempt.assessment_id == assessment_id,
    )
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    return (await session.execute(query)).scalar_one_or_none()


async def passed_assessment_ids(
    session: AsyncSession, *, user_id: uuid.UUID, assessment_ids: Iterable[uuid.UUID]
) -> set[uuid.UUID]:
    ids = list(assessment_ids)
    if not ids:
        return set()
    result = await session.execute(
        select(CourseAssessmentAttempt.assessment_id)
        .where(
            CourseAssessmentAttempt.user_id == user_id,
            CourseAssessmentAttempt.assessment_id.in_(ids),
            CourseAssessmentAttempt.passed.is_(True),
        )
        .distinct()
    )
    return set(result.scalars())


async def insert_attempt(session: AsyncSession, **values: object) -> CourseAssessmentAttempt:
    row = CourseAssessmentAttempt(**values)
    session.add(row)
    await session.flush()
    await session.refresh(row)
    return row


async def insert_answers(session: AsyncSession, rows: Iterable[dict[str, object]]) -> None:
    session.add_all(CourseAssessmentAnswer(**row) for row in rows)
    await session.flush()


async def version_by_id(
    session: AsyncSession, *, version_id: uuid.UUID
) -> CourseAssessmentVersion | None:
    return await session.get(CourseAssessmentVersion, version_id)


# --- resets -------------------------------------------------------------------
async def resets_for(
    session: AsyncSession, *, user_id: uuid.UUID, assessment_ids: Iterable[uuid.UUID]
) -> list[CourseAssessmentReset]:
    ids = list(assessment_ids)
    if not ids:
        return []
    result = await session.execute(
        select(CourseAssessmentReset).where(
            CourseAssessmentReset.user_id == user_id,
            CourseAssessmentReset.assessment_id.in_(ids),
        )
    )
    return list(result.scalars())


async def insert_reset(session: AsyncSession, **values: object) -> CourseAssessmentReset:
    row = CourseAssessmentReset(**values)
    session.add(row)
    await session.flush()
    return row
