"""The saved progress number and the live checklist must agree on every write path."""

from typing import Any

import pytest
from sqlalchemy import text

from app.modules.candidate import service
from app.modules.candidate.schemas import NameRequest
from tests.conftest import _seed_url, sessions
from tests.integration.test_admin_console import _find, _staff
from tests.integration.test_candidate_marketplace import _candidate
from tests.integration.test_career_profile_versions import _details
from tests.integration.test_education_taxonomy import add
from tests.integration.test_resume_builder import ANSWERS, DETAILS, DRAFT, LEADS
from tests.integration.test_student_onboarding import STATE

pytestmark = pytest.mark.integration
PROFILE = "/api/v1/candidate/profile"


async def _check(client: Any, me: dict[str, Any], percent: int, completed: bool) -> None:
    live = await client.get(STATE, headers=me["headers"])
    assert live.status_code == 200, live.text
    assert live.json()["profile_percent"] == percent
    assert bool(live.json()["missing_fields"]) == (percent < 100)
    async with sessions(_seed_url())() as session:
        row = (
            await session.execute(
                text("SELECT profile_percent, career FROM candidate_profiles WHERE user_id=:u"),
                {"u": me["id"]},
            )
        ).one()
        assert row.profile_percent == percent
        assert row.career.get("completed", False) is completed


@pytest.mark.parametrize("answers,total", [(_details(), 11), (ANSWERS, 18)])
async def test_the_last_answer_completes_a_profile_from_any_screen(
    client: Any,
    mint_token: Any,
    answers: dict[str, Any],
    total: int,
) -> None:
    me = await _candidate(mint_token, scored=False, subscribed=False)
    headers = me["headers"]
    staff = await _staff(mint_token)
    qualification = await add(client, staff, "qualification", level_rank=7)
    course = await add(client, staff, "course", parent_id=qualification["id"])
    answers = {
        **answers,
        "highest_qualification_id": qualification["id"],
        "course_id": course["id"],
        "specialization": "",
    }
    saved = await client.put(DETAILS, headers=headers, json={"details": answers, "complete": False})
    assert saved.status_code == 200, saved.text
    await _check(client, me, (total - 1) * 100 // total, False)
    named = await client.put(f"{PROFILE}/name", headers=headers, json={"full_name": "Priya Sharma"})
    assert named.status_code == 200
    await _check(client, me, 100, True)
    for city in (None, "Delhi"):
        result = await client.put(f"{PROFILE}/location", headers=headers, json={"city": city})
        assert result.status_code == 200, result.text
        await _check(client, me, 100 if city else (total - 1) * 100 // total, bool(city))
    saved = await client.put(DETAILS, headers=headers, json={"details": {**answers, "phone": ""}})
    assert saved.status_code == 200
    await _check(client, me, (total - 1) * 100 // total, False)
    saved = await client.put(DETAILS, headers=headers, json={"details": answers, "complete": False})
    assert saved.status_code == 200 and saved.json()["completed"] is True
    await _check(client, me, 100, True)
    lead = await _find(client, LEADS, staff["headers"], str(me["id"]))
    assert lead and lead["profile_percent"] == 100
    response = await client.get(
        f"/api/v1/admin/candidates/{me['id']}/onboarding", headers=staff["headers"]
    )
    assert response.status_code == 200 and response.json()["profile_percent"] == 100


async def test_staff_cannot_finish_and_custom_education_counts_once(
    client: Any,
    mint_token: Any,
) -> None:
    me = await _candidate(mint_token, scored=False, subscribed=False)
    headers = me["headers"]
    details = _details(
        highest_qualification="Custom studies",
        course="Custom course",
        education_others={"highest_qualification": "Custom studies"},
    )
    saved = await client.put(DETAILS, headers=headers, json={"details": details})
    assert saved.status_code == 200, saved.text
    async with sessions(_seed_url())() as session, session.begin():
        await service.prefill_profile(
            session, user_id=me["id"], name=NameRequest(full_name="Priya Sharma"), location=None
        )
    await _check(client, me, 100, False)
    saved = await client.put(
        DETAILS, headers=headers, json={"details": {**details, "specialization": "", "course": ""}}
    )
    assert saved.status_code == 200, saved.text
    await _check(client, me, 83, False)
    saved = await client.put(DETAILS, headers=headers, json={"details": details})
    assert saved.status_code == 200
    await _check(client, me, 100, True)


async def test_insights_and_onboarding_agree_after_a_location_save(
    client: Any, mint_token: Any
) -> None:
    me = await _candidate(mint_token, scored=False)
    headers = me["headers"]
    saved = await client.put(f"{PROFILE}/location", headers=headers, json={"city": "Delhi"})
    assert saved.status_code == 200
    state = (await client.get(STATE, headers=headers)).json()
    report = (await client.get("/api/v1/candidate/insights", headers=headers)).json()["strength"]
    assert 0 < report["score"] == state["profile_percent"] < 100
    assert [s["key"] for s in report["next_steps"] if not s["optional"]] == [
        field["key"] for field in state["missing_fields"]
    ]
    assert all(s["gain"] == 0 for s in report["next_steps"])


async def test_a_member_is_asked_nothing_their_saved_profile_holds(
    client: Any, mint_token: Any
) -> None:
    """A draft left unfinished at sign-up is not their profile: Home counts what
    is saved, as the profile and insights pages do."""
    me = await _candidate(mint_token)
    headers = me["headers"]
    named = await client.put(f"{PROFILE}/name", headers=headers, json={"full_name": "Priya Sharma"})
    assert named.status_code == 200, named.text
    saved = await client.put(DETAILS, headers=headers, json={"details": ANSWERS})
    assert saved.status_code == 200, saved.text
    first = (await client.get(DRAFT, headers=headers)).json()["content"]
    other = {"institution": "Another College", "qualification": "Post Graduation (Masters)"}
    drafted = await client.put(
        DRAFT,
        headers=headers,
        json={"template_key": "modern", "content": {**first, "education": [other]}},
    )
    assert drafted.status_code == 200, drafted.text

    state = (await client.get(STATE, headers=headers)).json()
    report = (await client.get("/api/v1/candidate/insights", headers=headers)).json()["strength"]
    assert state["next_step"] == "HOME"
    assert state["profile_percent"] == report["score"] == 100
    assert state["missing_fields"] == []
    # A check page asks about what is on the page, not what was saved before.
    checking = (await client.get(f"{STATE}?check=true", headers=headers)).json()
    assert checking["profile_percent"] < 100
    assert checking["missing_fields"] != []
