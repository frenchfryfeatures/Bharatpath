"""A new upload must never silently replace the student's private edits."""

import json
from typing import Any

import pytest
from sqlalchemy import text

from app.modules.resume_builder.domain import content_hash
from tests.conftest import _seed_url, sessions
from tests.integration.test_resume_builder import DRAFT, _fill, _onboarded, _read_version
from tests.integration.test_student_onboarding import _approved, _state

pytestmark = pytest.mark.integration
IMPORT = DRAFT + "/from-resume"


async def _open(client: Any, me: Any, version: str, *, replace: bool = False) -> Any:
    return await client.post(
        IMPORT, headers=me["headers"], json={"resume_version_id": version, "replace": replace}
    )


async def test_typed_answers_need_a_choice_and_keep_resumes_the_quick_step(
    client: Any, mint_token: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    response = await client.put(
        DRAFT,
        headers=me["headers"],
        json={"content": {"full_name": "Priya Sharma"}, "quick_step": 3, "template_key": "modern"},
    )
    assert response.status_code == 200
    version = await _read_version(me["id"], document={"skills": ["Python"]})
    conflict = await _open(client, me, version)
    assert conflict.status_code == 409 and conflict.json()["code"] == "draft_has_answers"
    kept = await client.post(DRAFT + "/keep", headers=me["headers"])
    assert kept.json()["content"] == response.json()["content"]
    assert (await _state(client, me, "RESUME", "NONE"))["quick_step"] == 3
    opened = await _open(client, me, version, replace=True)
    assert opened.status_code == 200 and opened.json()["readable"]
    draft = opened.json()["draft"]
    assert draft["quick_step"] is None and draft["template_key"] == "modern"
    assert draft["content"]["skills"] == ["Python"]
    assert (await _state(client, me, "REVIEW", "WAITING"))["review_version_id"] is None


async def test_named_version_and_its_points_are_owner_scoped_and_edits_survive(
    client: Any, mint_token: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    other = await _onboarded(client, mint_token, answers=False)
    first = await _read_version(me["id"], document={"location": "Delhi"})
    second = await _read_version(me["id"], document={"location": "Mumbai"})
    points = [{"section": "summary", "entry": None, "advice": "Mention your project."}]
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "UPDATE resume_versions SET parsed = jsonb_set(parsed, "
                "'{structured_resume,points}', CAST(:points AS jsonb)) WHERE id=:id"
            ),
            {"points": json.dumps(points), "id": first},
        )
    assert (await _open(client, other, first, replace=True)).status_code == 404
    opened = await _open(client, me, first)
    assert opened.status_code == 200
    content = opened.json()["draft"]["content"]
    assert content["location"] == "Delhi"
    async with sessions(_seed_url())() as session:
        row = (
            await session.execute(
                text(
                    "SELECT source_version_id,source_hash,points,points_for "
                    "FROM resume_builder_drafts WHERE user_id=:u"
                ),
                {"u": me["id"]},
            )
        ).one()
    assert str(row.source_version_id) == first and row.source_hash == content_hash(content)
    assert row.points == points
    assert row.points_for == content_hash({k: v for k, v in content.items() if k != "contacts"})
    await _fill(client, me, location="Pune")
    assert (await _open(client, me, second)).status_code == 409
    assert (await client.get(DRAFT, headers=me["headers"])).json()["content"]["location"] == "Pune"
    replaced = await _open(client, me, second, replace=True)
    assert replaced.json()["draft"]["content"]["location"] == "Mumbai"


async def test_second_file_does_not_inherit_approved_facts(client: Any, mint_token: Any) -> None:
    me = await _onboarded(client, mint_token)
    first = await _read_version(me["id"], document={"location": "Delhi"})
    result = await _open(client, me, first)
    assert result.status_code == 200
    content = result.json()["draft"]["content"]
    assert content["experience"] and content["education"]
    await _approved(me["id"], first, content)
    second = await _read_version(me["id"], document={"skills": ["Excel"]})
    opened = await _open(client, me, second)
    assert opened.status_code == 200
    doc = opened.json()["draft"]["content"]
    assert not doc["experience"] and not doc["education"] and not doc["location"]
    assert doc["skills"] == ["Excel"]
    assert doc["full_name"] == "Priya Sharma"
    assert doc["contacts"]["email"] == me["email"] and doc["contacts"]["phone"]
    assert (await _state(client, me, "REVIEW", "SAVED"))["review_version_id"] is None


async def test_unreadable_version_never_writes_over_a_draft(client: Any, mint_token: Any) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    version = await _read_version(me["id"], document=None)
    response = await _open(client, me, version)
    assert response.status_code == 200 and response.json() == {"readable": False, "draft": None}
    assert not (await client.get(DRAFT, headers=me["headers"])).json()["saved"]
    draft = await _fill(client, me, skills=["Excel"])
    assert not (await _open(client, me, version, replace=True)).json()["readable"]
    assert (await client.get(DRAFT, headers=me["headers"])).json()["content"] == draft["content"]


async def test_unusable_file_dates_leave_room_for_correction(client: Any, mint_token: Any) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    version = await _read_version(
        me["id"],
        document={
            "experience": [{"company": "Acme", "start_date": "2024-03", "end_date": "2023-01"}],
            "education": [{"institution": "ABC", "start_date": "2020-13"}],
        },
    )
    response = await _open(client, me, version)
    assert response.status_code == 200
    doc = response.json()["draft"]["content"]
    assert doc["experience"][0]["start_date"] == "2024-03"
    assert not doc["experience"][0]["end_date"]
    assert not doc["education"][0]["start_date"]
