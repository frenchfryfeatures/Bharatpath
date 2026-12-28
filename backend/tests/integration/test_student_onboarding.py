"""The signed-in student's next screen, including states left by installed apps."""

from typing import Any
from uuid import UUID

import pytest
from sqlalchemy import text

from app.modules.resume.structuring import StructuredResume
from tests.conftest import _seed_url, sessions
from tests.integration.test_candidate_marketplace import _candidate, _employer, _subscribe
from tests.integration.test_college import _allocate, _code, _college, _link
from tests.integration.test_resume_builder import (
    BUILDER,
    DETAILS,
    DRAFT,
    VERSIONS,
    _fill,
    _onboarded,
    _read_version,
)
from tests.integration.test_resume_builder import s3 as s3

pytestmark = pytest.mark.integration
STATE = "/api/v1/candidate/onboarding"


async def _state(client: Any, me: dict[str, Any], step: str, resume: str) -> dict[str, Any]:
    response = await client.get(STATE, headers=me["headers"])
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    assert (result["next_step"], result["resume_state"]) == (step, resume)
    return result


async def test_first_visit_and_personal_plan_history(client: Any, mint_token: Any) -> None:
    me = await _candidate(mint_token, scored=False, subscribed=False)
    state = await _state(client, me, "RESUME", "NONE")
    assert state["profile_percent"] == 0
    assert len(state["missing_fields"]) == 11
    assert not state["score_due"] and not state["has_access"]
    await _subscribe(me["id"], lapsed=True)
    assert not (await _state(client, me, "HOME", "NONE"))["has_access"]
    paid = await _candidate(mint_token, scored=False)
    assert (await _state(client, paid, "HOME", "NONE"))["has_access"]
    await _read_version(paid["id"], document=None)
    await _state(client, paid, "HOME", "WAITING")
    confirmed = await _candidate(mint_token, subscribed=False)
    await _state(client, confirmed, "HOME", "SAVED")


async def test_college_access_depends_on_completion_or_approval(
    client: Any, mint_token: Any
) -> None:
    college = await _college(client, mint_token)
    await _allocate(college["tenant_id"], 10)
    code = await _code(client, college)
    me = await _onboarded(client, mint_token, answers=False)
    linked = await _link(client, me, code["code"])
    assert linked.status_code == 201 and linked.json()["seat_held"]
    assert (await _state(client, me, "RESUME", "NONE"))["through_college"]
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "UPDATE candidate_profiles SET career=jsonb_set(career,'{completed}','true') "
                "WHERE user_id=:u"
            ),
            {"u": me["id"]},
        )
    await _state(client, me, "HOME", "NONE")
    newcomer = await _onboarded(client, mint_token, answers=False)
    invitation = await _code(client, college)
    linked = await _link(client, newcomer, invitation["code"])
    assert linked.status_code == 201 and linked.json()["seat_held"]
    version = await _read_version(newcomer["id"], document=None)
    draft = await _fill(client, newcomer, skills=["SQL"])
    await _approved(newcomer["id"], version, draft["content"])
    assert (await _state(client, newcomer, "HOME", "SAVED"))["score_due"]


@pytest.mark.parametrize("step", [1, 3, 4])
async def test_resume_the_quick_build(client: Any, mint_token: Any, step: int) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    content = StructuredResume(full_name="Priya Sharma", skills=["Python"]).model_dump(mode="json")
    payload = {"template_key": "modern", "content": content, "quick_step": step}
    saved = await client.put(DRAFT, headers=me["headers"], json=payload)
    assert saved.status_code == 200, saved.text
    assert (await _state(client, me, "RESUME", "WAITING"))["quick_step"] == step
    version = await _read_version(me["id"], document=None)
    state = await _state(client, me, "REVIEW", "WAITING")
    assert state["review_version_id"] == version
    kept = await client.post(f"{DRAFT}/keep", headers=me["headers"])
    assert kept.status_code == 200
    assert (await _state(client, me, "RESUME", "WAITING"))["quick_step"] == step
    saved = await client.put(DRAFT, headers=me["headers"], json={**payload, "quick_step": None})
    assert saved.status_code == 200
    assert (await _state(client, me, "REVIEW", "WAITING"))["quick_step"] is None


async def test_progress_uses_private_draft_and_never_writes(client: Any, mint_token: Any) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    before = (await client.get(DETAILS, headers=me["headers"])).json()
    await _fill(
        client,
        me,
        location="Pune",
        skills=["Python"],
        experience=[
            {
                "company": "Example",
                "job_title": "Developer",
                "start_date": "2022-01",
                "is_current": True,
            }
        ],
    )
    state = await _state(client, me, "REVIEW", "WAITING")
    missing = {item["key"]: item["held_by"] for item in state["missing_fields"]}
    assert "current_city" not in missing and "job_title" not in missing
    assert missing["institution"] == "RESUME" and missing["course_type"] == "DETAILS"
    assert state["profile_percent"] == 100 * (18 - len(missing)) // 18
    assert (await client.get(DETAILS, headers=me["headers"])).json() == before
    other = await _candidate(mint_token, scored=False, subscribed=False)
    await _state(client, other, "RESUME", "NONE")
    business = (await _employer(client, mint_token))["headers"]
    assert (await client.get(STATE, headers=business)).status_code == 403


async def _approved(user_id: UUID, version: str, content: dict[str, Any]) -> None:
    """State at the end of approval. A6 exercises the write through HTTP."""
    from app.modules.resume_builder.domain import content_hash

    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "UPDATE candidate_profiles SET primary_resume_id=:v, approved_version_id=:v "
                "WHERE user_id=:u"
            ),
            {"v": version, "u": user_id},
        )
        await session.execute(
            text(
                "UPDATE resume_builder_drafts SET source_version_id=:v, source_hash=:h, "
                "synced_at=clock_timestamp() WHERE user_id=:u"
            ),
            {"v": version, "u": user_id, "h": content_hash(content)},
        )


async def test_old_builder_then_approval_access_and_confirmation(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _onboarded(client, mint_token)
    draft = await _fill(client, me)
    pushed = await client.post(f"{BUILDER}/push", headers=me["headers"])
    assert pushed.status_code == 200, pushed.text
    version = pushed.json()["resume_version_id"]
    await _state(client, me, "REVIEW", "WAITING")
    await _approved(me["id"], version, draft["content"])
    assert not (await _state(client, me, "PAYMENT", "SAVED"))["score_due"]
    await _subscribe(me["id"])
    assert (await _state(client, me, "HOME", "SAVED"))["score_due"]
    confirmed = await client.post(f"{VERSIONS}/{version}/confirm", headers=me["headers"])
    assert confirmed.status_code == 200, confirmed.text
    assert not (await _state(client, me, "HOME", "SAVED"))["score_due"]


async def test_upload_after_approval_and_edits_survive_reopening(
    client: Any, mint_token: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    first = await _read_version(me["id"], document=None)
    draft = await _fill(client, me, skills=["SQL"])
    await _approved(me["id"], first, draft["content"])
    await _state(client, me, "PAYMENT", "SAVED")
    await _fill(client, me, skills=["SQL", "Excel"])
    await _state(client, me, "REVIEW", "SAVED")
    await _fill(client, me, skills=["SQL"])
    await _state(client, me, "PAYMENT", "SAVED")
    other = await _candidate(mint_token, scored=False, subscribed=False)
    await _read_version(other["id"], document=None)
    await _state(client, me, "PAYMENT", "SAVED")
    second = await _read_version(me["id"], document=None)
    assert (await _state(client, me, "REVIEW", "SAVED"))["review_version_id"] == second
    await _approved(me["id"], second, draft["content"])
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text("UPDATE candidate_profiles SET approved_version_id=:v WHERE user_id=:u"),
            {"v": first, "u": me["id"]},
        )
    assert (await _state(client, me, "REVIEW", "SAVED"))["review_version_id"] is None
