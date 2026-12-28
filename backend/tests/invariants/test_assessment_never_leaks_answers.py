"""An assessment's answers reach a learner only in a review (2026-12-21).

A learner holds the questions and sends answers; the key, the tolerance and the
reasons stay on the server until the review policy lets a graded attempt see
them. Nothing here checks *when* a review is allowed (that is
`test_course_assessments_learning.py`): it checks that **no other response can
carry an answer**, by shape and by what actually comes back.

The second half is the point of a course percentage too: an assessment staff
add after someone finished never reopens it.
"""

from __future__ import annotations

import typing
from collections.abc import Iterator
from typing import Any

import pytest
from pydantic import BaseModel

from app.modules.courses.schemas import (
    AssessmentDetail,
    AssessmentSummary,
    AttemptQuestions,
    AttemptResult,
    CourseDetailResponse,
)
from tests.integration.test_admin_console import _staff
from tests.integration.test_course_assessments_learning import (
    COURSES,
    REASON,
    _base,
    _published,
    _watch,
    _watch_quietly,
    _world,
)
from tests.plain_text import without_ids_and_times

pytestmark = pytest.mark.integration

#: Field names that would carry the key, the tolerance or the explanation.
FORBIDDEN = {
    "correct",
    "correct_answer",
    "correct_options",
    "answer",
    "tolerance",
    "value",
    "reason",
}
#: The one model that may: what a review shows after a graded attempt.
REVIEW_MODEL = "QuestionReviewSchema"


def _models_in(annotation: Any) -> Iterator[type[BaseModel]]:
    if isinstance(annotation, type) and issubclass(annotation, BaseModel):
        yield annotation
    for argument in typing.get_args(annotation):
        yield from _models_in(argument)


def _reachable(
    model: type[BaseModel], seen: dict[str, type[BaseModel]] | None = None
) -> dict[str, type[BaseModel]]:
    """Every model a response can contain, by name, however deep."""
    seen = {} if seen is None else seen
    if model.__name__ in seen:
        return seen
    seen[model.__name__] = model
    for field in model.model_fields.values():
        for inner in _models_in(field.annotation):
            _reachable(inner, seen)
    return seen


def _fields(root: type[BaseModel], names: set[str]) -> list[tuple[str, str]]:
    return sorted(
        (model_name, field)
        for model_name, model in _reachable(root).items()
        for field in model.model_fields
        if field in names
    )


@pytest.mark.parametrize(
    "root", [AssessmentSummary, AssessmentDetail, AttemptQuestions, CourseDetailResponse]
)
def test_no_learner_response_model_has_an_answer_field(root: type[BaseModel]) -> None:
    assert _fields(root, FORBIDDEN) == [], f"{root.__name__} can carry an answer"


def test_the_walk_sees_into_nested_models() -> None:
    """Guard the guard: a walk that stopped at the top would pass anything."""
    assert "LearnerQuestionSchema" in _reachable(AttemptQuestions)
    assert "AttemptQuestions" in _reachable(AssessmentDetail)
    assert "AssessmentSummary" in _reachable(CourseDetailResponse)
    assert (REVIEW_MODEL, "reason") in _fields(AttemptResult, FORBIDDEN)


def test_reason_and_correct_answer_exist_only_in_the_review_model() -> None:
    found = _fields(AttemptResult, {"correct_answer", "reason", "correct"})
    assert found, "the review is where they live"
    assert {model for model, _ in found} == {REVIEW_MODEL}


def _keys(node: object) -> set[str]:
    if isinstance(node, dict):
        return set(node) | {k for v in node.values() for k in _keys(v)}
    if isinstance(node, list):
        return {k for v in node for k in _keys(v)}
    return set()


async def test_a_live_start_response_contains_no_correct_option_marker(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    await _watch(world, world.lessons[0][0])
    base = _base(world, record.id)
    started = await client.post(f"{base}/attempts", headers=world.headers)
    shown = [
        started,
        await client.get(base, headers=world.headers),  # the open attempt, again
        await client.get(f"{COURSES}/{world.course_id}", headers=world.headers),
    ]
    for response in shown:
        assert response.status_code in (200, 201), response.text
        keys = _keys(response.json())
        assert not {k for k in keys if "correct" in k}, keys
        assert not keys & {"reason", "tolerance", "value", "answer"}, keys
        assert REASON not in response.text
        shown_text = without_ids_and_times(response.text)
        assert "12.5" not in shown_text, "the number to reach is not on the page"


async def test_a_completed_course_reads_100_after_an_assessment_is_added(
    client: Any, mint_token: Any
) -> None:
    """A completion is a latch. Staff publishing a new required assessment later
    must not turn someone's finished course into 50%."""
    world = await _world(client, mint_token, layout=(1,))
    assert (await _watch(world, world.lessons[0][0])).course_completed_now
    await _published(world)  # a new required assessment, after the fact

    listed = next(
        c
        for c in (await client.get(COURSES, headers=world.headers)).json()
        if c["code"] == world.code
    )
    detail = (await client.get(f"{COURSES}/{world.course_id}", headers=world.headers)).json()
    for shown in (listed, detail):
        assert shown["completed"] is True
        assert shown["percent_complete"] == 100
        assert (shown["assessments_total"], shown["assessments_passed"]) == (1, 0)
        assert (shown["lessons_total"], shown["lessons_completed"]) == (1, 1)
    assert [a["state"] for a in detail["course_assessments"]] == ["AVAILABLE"], (
        "still there to take, and still counted for nothing"
    )


async def test_the_admin_drilldown_percent_equals_the_learners(
    client: Any, mint_token: Any
) -> None:
    world = await _world(client, mint_token, layout=(2,))
    await _published(world)
    await _watch_quietly(world, world.lessons[0][0])  # one of three items
    staff = await _staff(mint_token)

    mine = next(
        c
        for c in (await client.get(COURSES, headers=world.headers)).json()
        if c["code"] == world.code
    )
    rows = (
        await client.get(
            f"/api/v1/admin/candidates/{world.user_id}/courses", headers=staff["headers"]
        )
    ).json()
    theirs = next(r for r in rows if r["code"] == world.code)
    assert mine["percent_complete"] == theirs["percent_complete"] == 33
