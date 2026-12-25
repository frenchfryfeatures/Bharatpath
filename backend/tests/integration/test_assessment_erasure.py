"""Erasing and exporting what a learner did in an assessment (2026-12-21).

An attempt says what a person answered and how they did, so it goes with them
when they ask to be erased, and it comes back to them in their export as
results only: the answers key, the questions and the reasons are course
material, and a subject-access archive is not a way to read an assessment.
"""

from __future__ import annotations

import json
import uuid
from typing import Any

import pytest

from app.modules.privacy import repository
from app.modules.privacy.domain import EXPORT_SECTIONS, RETENTION_POLICY_VERSION
from tests.conftest import sessions
from tests.integration.test_assessment_schema import (
    _SUBMIT,
    APP_URL,
    _Course,
    _open,
    _run,
    _user,
    _watch,
)

pytestmark = pytest.mark.integration


async def _a_learner_with_results(course: _Course, assessment_id: uuid.UUID) -> uuid.UUID:
    """Watched everything, failed once (two answers, a reset after), and has a
    second attempt open."""
    user_id = await _user()
    await _watch(user_id, *(lesson for module in course.lessons for lesson in module))
    first = await _open(user_id, assessment_id, number=1)
    for key, correct in (("q1", True), ("q2", False)):
        await _run(
            "INSERT INTO course_assessment_answers (attempt_id, question_key, answer, "
            "marks_awarded, correct) VALUES (:t, :k, CAST('\"a\"' AS jsonb), :m, :c)",
            t=str(first),
            k=key,
            m=1 if correct else 0,
            c=correct,
        )
    await _run(_SUBMIT, id=str(first), m=1, t=2, p=50, passed=False)
    await _run(
        "INSERT INTO course_assessment_resets (id, user_id, assessment_id) VALUES (:r, :u, :a)",
        r=str(uuid.uuid4()),
        u=str(user_id),
        a=str(assessment_id),
    )
    await _open(user_id, assessment_id, number=2)
    return user_id


async def _count(table: str, user_id: uuid.UUID) -> int:
    where = {
        "course_assessment_answers": (
            "attempt_id IN (SELECT id FROM course_assessment_attempts WHERE user_id = :u)"
        ),
    }.get(table, "user_id = :u")
    return int(await _run(f"SELECT count(*) FROM {table} WHERE {where}", u=str(user_id)))


async def test_erasing_a_candidate_removes_their_attempts_answers_and_resets() -> None:
    course = await _Course().build()
    assessment_id = await course.assessment()
    me = await _a_learner_with_results(course, assessment_id)
    other = await _a_learner_with_results(course, assessment_id)
    tables = (
        "course_assessment_attempts",
        "course_assessment_answers",
        "course_assessment_resets",
    )
    for table in tables:
        assert await _count(table, me) > 0, f"the test needs {table} rows to erase"

    manifest = await _run(
        "SELECT erase_candidate(:u, :p)", APP_URL, u=str(me), p=RETENTION_POLICY_VERSION
    )

    for table in tables:
        assert await _count(table, me) == 0, f"{table} still holds an erased candidate's rows"
    assert await _count("course_assessment_attempts", other) == 2
    assert await _count("course_assessment_answers", other) == 2
    assert await _count("course_assessment_resets", other) == 1

    assert manifest["course_assessment_attempts"] == 2
    assert manifest["course_assessment_answers"] == 2
    assert manifest["course_assessment_resets"] == 1
    # The erasure written before this one is still in the function it replaced:
    # a rebuilt function that forgot an earlier table would keep a person's data.
    for earlier in (
        "job_exposures",
        "resume_checkpoints",
        "course_lesson_progress",
        "referral_journeys",
        "personal_codes",
        "interview_video_consents",
        "interview_agreements",
        "ai_interviews",
        "ai_interview_answers",
    ):
        assert earlier in manifest, f"{earlier} dropped out of the erasure"


async def test_the_export_carries_results_not_answers() -> None:
    assert "course_assessments" in EXPORT_SECTIONS
    course = await _Course().build()
    assessment_id = await course.assessment()
    me = await _a_learner_with_results(course, assessment_id)

    async with sessions(APP_URL)() as session:
        rows = await repository.export_section(session, section="course_assessments", user_id=me)

    assert len(rows) == 1, "the submitted attempt, and not the one still open"
    (row,) = rows
    assert set(row) == {
        "course_code",
        "assessment",
        "number",
        "marks_awarded",
        "marks_total",
        "percent",
        "passed",
        "submitted_at",
    }
    assert (row["course_code"], row["assessment"], row["number"]) == (course.code, "Check", 1)
    assert (row["marks_awarded"], row["marks_total"], row["percent"], row["passed"]) == (
        1,
        2,
        50,
        False,
    )
    shown = json.dumps(rows, default=str).lower()
    for forbidden in ('answer"', "definition", "reason", "correct", "question"):
        assert forbidden not in shown, f"the export names {forbidden}"


async def test_someone_with_no_attempts_exports_an_empty_section() -> None:
    async with sessions(APP_URL)() as session:
        rows: list[dict[str, Any]] = await repository.export_section(
            session, section="course_assessments", user_id=await _user()
        )
    assert rows == []
