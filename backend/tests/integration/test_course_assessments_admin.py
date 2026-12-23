"""Staff build assessments from the console (2026-12-21).

`courses.manage` builds and edits, `courses.publish` puts one in front of
learners, `courses.view` sees summaries and never an answer. Every write is an
audit row naming the course and the assessment. The rules themselves (what may
be published, what may be switched off) are `test_course_assessments_authoring`;
these tests are about the console: who may, what comes back, what is written down.
"""

from __future__ import annotations

import dataclasses
import json
import uuid
from typing import Any

import pytest

from tests.integration.test_admin_console import _staff
from tests.integration.test_course_assessments_authoring import _all, _enable_assessments
from tests.integration.test_course_assessments_learning import (
    RIGHT,
    WRONG,
    _buyer,
    _definition,
    _states,
    _take,
    _watch_quietly,
    _World,
    _world,
)
from tests.integration.test_course_assessments_learning import _published as _publish_for_learner

pytestmark = pytest.mark.integration

ADMIN = "/api/v1/admin"


def _document(**over: Any) -> dict[str, Any]:
    return {**json.loads(_definition().model_dump_json()), **over}


def _create_body(world: _World, **over: Any) -> dict[str, Any]:
    body: dict[str, Any] = {
        "anchor_kind": "COURSE",
        "title": "Final check",
        "definition": _document(),
    }
    body.update(over)
    return body


async def _create(client: Any, staff: dict[str, Any], world: _World, **over: Any) -> dict[str, Any]:
    response = await client.post(
        f"{ADMIN}/courses/{world.code}/assessments",
        json=_create_body(world, **over),
        headers=staff["headers"],
    )
    assert response.status_code == 201, response.text
    return dict(response.json())


async def _audit(staff: dict[str, Any]) -> list[dict[str, Any]]:
    rows = await _all(
        "SELECT metadata, target_type, target_id FROM audit_events "
        "WHERE action = 'course_content_changed' AND actor_id = :u ORDER BY id",
        u=staff["user_id"],
    )
    return [{**row["metadata"], "_target": row["target_type"]} for row in rows]


async def test_staff_build_an_assessment_end_to_end(client: Any, mint_token: Any) -> None:
    staff = await _staff(mint_token)
    world = await _world(client, mint_token, layout=(2,))
    headers = staff["headers"]

    made = await _create(client, staff, world)
    assert made["status"] == "DRAFT" and made["version"] == 1 and made["active"] is True
    assert (made["pass_percent"], made["max_attempts"], made["cooldown_hours"]) == (70, 3, 24)
    assert (made["required"], made["review_policy"]) == (True, "AFTER_PASS_OR_EXHAUSTED")
    assert made["question_count"] == 2
    assert made["definition"]["questions"][0]["correct"] == "b", "staff see the answers"
    assert made["definition"]["questions"][1]["value"] == "12.5"

    url = f"{ADMIN}/course-assessments/{made['id']}"
    assert (await client.get(url, headers=headers)).json() == made

    edited = await client.patch(
        url,
        json={
            "title": "Final check, revised",
            "pass_percent": 80,
            "definition": _document(questions=_document()["questions"][:1]),
        },
        headers=headers,
    )
    assert edited.status_code == 200, edited.text
    assert (edited.json()["version"], edited.json()["question_count"]) == (2, 1)
    assert (edited.json()["title"], edited.json()["pass_percent"]) == ("Final check, revised", 80)

    refused = await client.put(f"{url}/published", json={"published": True}, headers=headers)
    assert (refused.status_code, refused.json()["code"]) == (409, "assessments_disabled")

    async with _enable_assessments():
        live = await client.put(f"{url}/published", json={"published": True}, headers=headers)
        assert live.status_code == 200, live.text
        assert live.json()["status"] == "PUBLISHED"
        down = await client.put(f"{url}/published", json={"published": False}, headers=headers)
        assert down.json()["status"] == "DRAFT"

    changes = await _audit(staff)
    assert [(c["change"], c.get("published")) for c in changes] == [
        ("created", None),
        ("fields", None),
        ("published", True),
        ("published", False),
    ]
    assert {c["assessment_id"] for c in changes} == {made["id"]}
    assert {c["course_code"] for c in changes} == {world.code}
    assert sorted(changes[1]["fields"]) == ["definition", "pass_percent", "title"]
    assert "correct" not in json.dumps(changes), "an audit row names things; it holds no answers"


async def test_a_draft_may_be_unfinished_and_publishing_says_what_is_missing(
    client: Any, mint_token: Any
) -> None:
    staff = await _staff(mint_token)
    world = await _world(client, mint_token, layout=(1,))
    made = await _create(
        client, staff, world, definition={"marks_mode": "AUTOMATIC", "questions": []}
    )
    assert made["question_count"] == 0
    async with _enable_assessments():
        refused = await client.put(
            f"{ADMIN}/course-assessments/{made['id']}/published",
            json={"published": True},
            headers=staff["headers"],
        )
    assert (refused.status_code, refused.json()["code"]) == (409, "assessment_not_publishable")
    assert refused.json()["params"]["issues"] == ["no_questions"]


async def test_the_course_view_lists_summaries_and_never_a_definition(
    client: Any, mint_token: Any
) -> None:
    staff = await _staff(mint_token)
    world = await _world(client, mint_token, layout=(1,))
    lesson = world.lessons[0][0]
    await _create(client, staff, world)
    anchored = await _create(
        client, staff, world, anchor_kind="LESSON", lesson_id=str(lesson), title="After the video"
    )

    courses = (await client.get(f"{ADMIN}/courses", headers=staff["headers"])).json()
    shown = next(c for c in courses if c["code"] == world.code)
    assert shown["marks_mode"] == "AUTOMATIC"
    assert [a["title"] for a in shown["assessments"]] == ["Final check", "After the video"]
    summary = next(a for a in shown["assessments"] if a["id"] == anchored["id"])
    assert set(summary) == {
        "id",
        "title",
        "anchor_kind",
        "lesson_id",
        "module_id",
        "required",
        "status",
        "active",
        "version",
        "question_count",
        "pass_percent",
        "max_attempts",
        "weight",
    }
    assert (summary["anchor_kind"], summary["lesson_id"]) == ("LESSON", str(lesson))
    assert "correct" not in json.dumps(shown["assessments"])
    assert shown["modules"][0]["lessons"][0]["weight"] is None


async def test_a_view_only_role_sees_summaries_but_not_definitions(
    client: Any, mint_token: Any
) -> None:
    staff = await _staff(mint_token)
    viewer = await _staff(mint_token, "READ_ONLY_AUDITOR")
    world = await _world(client, mint_token, layout=(1,))
    made = await _create(client, staff, world)

    courses = (await client.get(f"{ADMIN}/courses", headers=viewer["headers"])).json()
    mine = next(c for c in courses if c["code"] == world.code)
    assert [a["id"] for a in mine["assessments"]] == [made["id"]]
    assert "correct" not in json.dumps(mine) and "definition" not in json.dumps(mine)

    url = f"{ADMIN}/course-assessments/{made['id']}"
    assert (await client.get(url, headers=viewer["headers"])).status_code == 403
    assert (
        await client.patch(url, json={"title": "x"}, headers=viewer["headers"])
    ).status_code == 403


async def test_publishing_is_its_own_permission(client: Any, mint_token: Any) -> None:
    """`courses.manage` builds; `courses.publish` goes live. The two are held by
    different roles on a custom setup, so the route must ask for the right one."""
    staff = await _staff(mint_token)
    world = await _world(client, mint_token, layout=(1,))
    made = await _create(client, staff, world)
    url = f"{ADMIN}/course-assessments/{made['id']}"
    for role in ("SUPPORT_AGENT", "KYB_REVIEWER"):
        other = await _staff(mint_token, role)
        assert (
            await client.put(f"{url}/published", json={"published": True}, headers=other["headers"])
        ).status_code == 403


async def test_preview_writes_no_attempt(client: Any, mint_token: Any) -> None:
    staff = await _staff(mint_token)
    world = await _world(client, mint_token, layout=(1,))
    made = await _create(client, staff, world)
    before = {
        table: await _all(f"SELECT count(*) AS n FROM {table}")
        for table in ("course_assessment_attempts", "course_assessment_answers")
    }
    audit_before = len(await _audit(staff))

    right = await client.post(
        f"{ADMIN}/course-assessments/{made['id']}/preview",
        json={"answers": RIGHT},
        headers=staff["headers"],
    )
    assert right.status_code == 200, right.text
    assert (right.json()["percent"], right.json()["passed"]) == (100, True)
    assert [r["question_key"] for r in right.json()["review"]] == ["q1", "q2"]
    assert right.json()["review"][0]["correct_answer"] == "b"

    wrong = await client.post(
        f"{ADMIN}/course-assessments/{made['id']}/preview",
        json={"answers": WRONG},
        headers=staff["headers"],
    )
    assert (wrong.json()["percent"], wrong.json()["passed"]) == (0, False)
    bad = await client.post(
        f"{ADMIN}/course-assessments/{made['id']}/preview",
        json={"answers": {"q1": "zzz"}},
        headers=staff["headers"],
    )
    assert (bad.status_code, bad.json()["code"]) == (422, "assessment_answer_invalid")

    after = {table: await _all(f"SELECT count(*) AS n FROM {table}") for table in before}
    assert after == before, "a preview is not an attempt"
    assert len(await _audit(staff)) == audit_before, "and not a change"


async def test_reset_opens_the_cooldown_for_that_learner_only(client: Any, mint_token: Any) -> None:
    staff = await _staff(mint_token)
    world = await _world(client, mint_token, layout=(1,))
    record = await _publish_for_learner(world)
    other = await _buyer(client, mint_token, world.course_id)
    neighbour = dataclasses.replace(
        world, user_id=uuid.UUID(str(other["id"])), headers=other["headers"]
    )
    for learner in (world, neighbour):
        await _watch_quietly(learner, world.lessons[0][0])
        for _ in range(3):
            await _take(learner, record.id, WRONG)
        assert (await _states(learner))[record.id].state == "COOLDOWN"

    reset = await client.post(
        f"{ADMIN}/course-assessments/{record.id}/reset",
        json={"user_id": str(world.user_id)},
        headers=staff["headers"],
    )
    assert reset.status_code == 204, reset.text
    assert (await _states(world))[record.id].state == "AVAILABLE"
    assert (await _states(world))[record.id].attempts_left == 3
    assert (await _states(neighbour))[record.id].state == "COOLDOWN", "no one else is touched"

    last = (await _audit(staff))[-1]
    assert (last["change"], last["learner_id"], last["assessment_id"]) == (
        "attempts_reset",
        str(world.user_id),
        str(record.id),
    )


async def test_reset_for_someone_who_is_not_there_is_a_404(client: Any, mint_token: Any) -> None:
    staff = await _staff(mint_token)
    world = await _world(client, mint_token, layout=(1,))
    record = await _publish_for_learner(world)
    refused = await client.post(
        f"{ADMIN}/course-assessments/{record.id}/reset",
        json={"user_id": str(uuid.uuid4())},
        headers=staff["headers"],
    )
    assert refused.status_code == 404


async def test_marks_setting_round_trips(client: Any, mint_token: Any) -> None:
    staff = await _staff(mint_token)
    world = await _world(client, mint_token, layout=(2,))
    made = await _create(client, staff, world)
    first, second = world.lessons[0]
    url = f"{ADMIN}/courses/{world.code}/marks"

    manual = await client.put(
        url,
        json={"mode": "MANUAL", "weights": {str(first): 30, str(made["id"]): 50}},
        headers=staff["headers"],
    )
    assert manual.status_code == 200, manual.text
    view = manual.json()
    assert view["marks_mode"] == "MANUAL"
    lessons = {lesson["id"]: lesson["weight"] for lesson in view["modules"][0]["lessons"]}
    assert lessons == {str(first): 30, str(second): None}
    assert {a["id"]: a["weight"] for a in view["assessments"]} == {made["id"]: 50}

    automatic = await client.put(url, json={"mode": "AUTOMATIC"}, headers=staff["headers"])
    assert automatic.json()["marks_mode"] == "AUTOMATIC"
    kept = {lesson["id"]: lesson["weight"] for lesson in automatic.json()["modules"][0]["lessons"]}
    assert kept[str(first)] == 30, "switching back keeps what staff typed"

    audit = [c for c in await _audit(staff) if c["change"] == "marks"]
    assert [(c["mode"], c["items"]) for c in audit] == [("MANUAL", 2), ("AUTOMATIC", 0)]


@pytest.mark.parametrize(
    ("body", "reason"),
    [
        ({"mode": "SOMETIMES"}, None),  # not one of the two: the framework's own 422
        ({"mode": "MANUAL", "weights": {"x": 5}}, None),  # not an id
        ({"mode": "MANUAL", "weights": {str(uuid.uuid4()): 5}}, "unknown_item"),
        ({"mode": "MANUAL", "weights": {"LESSON": 0}}, "weight_out_of_range"),
    ],
)
async def test_a_bad_marks_setting_is_a_422_and_changes_nothing(
    client: Any, mint_token: Any, body: dict[str, Any], reason: str | None
) -> None:
    staff = await _staff(mint_token)
    world = await _world(client, mint_token, layout=(1,))
    if body.get("weights") and "LESSON" in body["weights"]:
        body = {"mode": "MANUAL", "weights": {str(world.lessons[0][0]): 0}}
    refused = await client.put(
        f"{ADMIN}/courses/{world.code}/marks", json=body, headers=staff["headers"]
    )
    assert refused.status_code == 422
    if reason is not None:
        assert refused.json()["code"] == "course_marks_invalid"
        assert refused.json()["params"]["reason"] == reason
    course = next(
        c
        for c in (await client.get(f"{ADMIN}/courses", headers=staff["headers"])).json()
        if c["code"] == world.code
    )
    assert course["marks_mode"] == "AUTOMATIC"


async def test_a_character_postgres_cannot_store_is_dropped_not_a_500(
    client: Any, mint_token: Any
) -> None:
    staff = await _staff(mint_token)
    world = await _world(client, mint_token, layout=(1,))
    document = _document()
    document["questions"][0]["prompt"] = "Pick\x00 one"
    document["questions"][0]["options"][0]["text"] = "Le\x00ft"
    document["questions"][0]["reason"] = "Be\x00cause"
    made = await _create(client, staff, world, definition=document, title="Fi\x00nal")
    assert made["title"] == "Final"
    assert made["definition"]["questions"][0]["prompt"] == "Pick one"
    assert made["definition"]["questions"][0]["options"][0]["text"] == "Left"

    edited = await client.patch(
        f"{ADMIN}/course-assessments/{made['id']}",
        json={"definition": document},
        headers=staff["headers"],
    )
    assert edited.status_code == 200, edited.text


async def test_where_it_sits_is_chosen_once_and_checked(client: Any, mint_token: Any) -> None:
    staff = await _staff(mint_token)
    world = await _world(client, mint_token, layout=(1,))
    url = f"{ADMIN}/courses/{world.code}/assessments"
    lesson = str(world.lessons[0][0])

    for body, status, code in [
        (_create_body(world, anchor_kind="LESSON"), 422, "assessment_anchor_invalid"),
        (
            _create_body(world, anchor_kind="COURSE", lesson_id=lesson),
            422,
            "assessment_anchor_invalid",
        ),
        (_create_body(world, anchor_kind="LESSON", lesson_id=str(uuid.uuid4())), 404, None),
        (_create_body(world, anchor_kind="MODULE", module_id=str(uuid.uuid4())), 404, None),
    ]:
        refused = await client.post(url, json=body, headers=staff["headers"])
        assert refused.status_code == status, refused.text
        if code:
            assert refused.json()["code"] == code
    for body in (
        _create_body(world, anchor_kind="SOMEWHERE"),
        _create_body(world, pass_percent=0),
        _create_body(world, pass_percent=101),
        _create_body(world, max_attempts=0),
        _create_body(world, review_policy="ALWAYS"),
        {**_create_body(world), "status": "PUBLISHED"},
    ):
        assert (await client.post(url, json=body, headers=staff["headers"])).status_code == 422, (
            body
        )
    gone = await client.post(
        f"{ADMIN}/courses/NO_SUCH_COURSE/assessments",
        json=_create_body(world),
        headers=staff["headers"],
    )
    assert gone.status_code == 404
    assert await _all("SELECT 1 FROM course_assessments WHERE course_code = :c", c=world.code) == []


async def test_the_fields_that_cannot_change_cannot_be_sent(client: Any, mint_token: Any) -> None:
    """Where it sits and whether it is live are not edits. Sending them is a 422
    from the schema, not something the service quietly ignores."""
    staff = await _staff(mint_token)
    world = await _world(client, mint_token, layout=(1,))
    made = await _create(client, staff, world)
    url = f"{ADMIN}/course-assessments/{made['id']}"
    for field, value in [
        ("status", "PUBLISHED"),
        ("anchor_kind", "MODULE"),
        ("course_code", "OTHER"),
        ("lesson_id", str(uuid.uuid4())),
    ]:
        refused = await client.patch(url, json={field: value}, headers=staff["headers"])
        assert refused.status_code == 422, field
    empty = await client.patch(url, json={}, headers=staff["headers"])
    assert empty.status_code == 200 and empty.json()["version"] == 1
    assert [c["change"] for c in await _audit(staff)] == ["created"], (
        "nothing moved, nothing written"
    )


async def test_an_assessment_that_is_not_there_is_a_404_everywhere(
    client: Any, mint_token: Any
) -> None:
    staff = await _staff(mint_token)
    url = f"{ADMIN}/course-assessments/{uuid.uuid4()}"
    for call in (
        client.get(url, headers=staff["headers"]),
        client.patch(url, json={"title": "x"}, headers=staff["headers"]),
        client.put(f"{url}/published", json={"published": False}, headers=staff["headers"]),
        client.post(f"{url}/reset", json={"user_id": str(uuid.uuid4())}, headers=staff["headers"]),
        client.post(f"{url}/preview", json={"answers": {}}, headers=staff["headers"]),
    ):
        refused = await call
        assert (refused.status_code, refused.json()["code"]) == (404, "assessment_not_found")
