"""Profile changes never create resume revisions; links remain owner-scoped."""

from __future__ import annotations

import json
import uuid
from datetime import datetime
from typing import Any

import pytest
from sqlalchemy import text

from app.core.openai_responses import OpenAIUnavailableError
from app.core.pagination import IST
from app.modules.candidate import career_service, extraction
from app.modules.candidate.extraction import ExtractedCareer
from app.settings import get_settings
from tests.conftest import _seed_url, sessions
from tests.integration.test_candidate_marketplace import _candidate

pytestmark = pytest.mark.integration

API = "/api/v1"
DETAILS = f"{API}/candidate/profile/details"
VERSIONS = f"{API}/candidate/resume/versions"

CV = (
    "Priya Sharma. Data analyst trainee. Built weekly sales dashboards in Excel "
    "and SQL for a retail chain; cleaned and reconciled stock data. "
)


def _details(**overrides: Any) -> dict[str, Any]:
    return {
        "phone": "+919876543210",
        "work_status": "FRESHER",
        "current_city": "Pune",
        "key_skills": ["SQL", "Excel"],
        "highest_qualification": "B.Com",
        "course": "Commerce",
        "specialization": "Commerce",
        "course_type": "FULL_TIME",
        "institution": "Fergusson College",
        "starting_year": 2021,
        "passing_year": 2024,
        "gender": "FEMALE",
        **overrides,
    }


async def _student(client: Any, mint_token: Any) -> tuple[dict[str, Any], str]:
    """A named candidate with one pasted CV, version A. Not scored: the
    profile is filled in before paying."""
    me = await _candidate(mint_token, scored=False, subscribed=False)
    named = await client.put(
        f"{API}/candidate/profile/name", json={"full_name": "Priya Sharma"}, headers=me["headers"]
    )
    assert named.status_code == 200, named.text
    pasted = await client.post(
        f"{API}/candidate/resume/text",
        json={"text": CV + uuid.uuid4().hex},
        headers=me["headers"],
    )
    assert pasted.status_code == 201, pasted.text
    return me, pasted.json()["resume_version_id"]


async def _save(client: Any, me: dict[str, Any], version_id: str, **details: Any) -> Any:
    return await client.put(
        DETAILS,
        json={"details": _details(**details), "resume_version_id": version_id, "complete": True},
        headers=me["headers"],
    )


async def _versions(client: Any, me: dict[str, Any]) -> list[dict[str, Any]]:
    response = await client.get(VERSIONS, headers=me["headers"])
    assert response.status_code == 200, response.text
    body: list[dict[str, Any]] = response.json()
    return body


async def test_a_save_naming_an_older_version_of_the_cv_is_not_refused(
    client: Any, mint_token: Any
) -> None:
    me, first = await _student(client, mint_token)

    completed = await _save(client, me, first)
    assert completed.status_code == 200, completed.text
    linked = completed.json()["resume_version_id"]
    assert linked == first  # profile facts remain independent of the CV

    # The resume editor creates B independently; the profile page still sends A.
    revised = await client.post(
        f"{VERSIONS}/{first}/edit",
        json={"text": CV + " Resume-only revision."},
        headers=me["headers"],
    )
    assert revised.status_code == 201, revised.text
    linked = revised.json()["resume_version_id"]
    moved = await _save(client, me, first, current_city="Chennai")
    assert moved.status_code == 200, moved.text
    assert moved.json()["details"]["current_city"] == "Chennai"
    assert moved.json()["resume_version_id"] == linked
    assert moved.json()["completed"] is True
    # The city is not in the scored text, so no identical version was written.
    assert len(await _versions(client, me)) == 2

    # Skills change the profile only, exactly like a city change.
    skilled = await _save(client, me, first, key_skills=["SQL", "Excel", "Power BI"])
    assert skilled.status_code == 200, skilled.text
    newest = skilled.json()["resume_version_id"]
    assert newest == linked
    versions = {v["resume_version_id"]: v for v in await _versions(client, me)}
    assert len(versions) == 2
    assert versions[newest]["supersedes_id"] == first


async def test_prefilling_from_an_older_version_of_the_linked_cv_changes_nothing(
    client: Any, mint_token: Any
) -> None:
    me, first = await _student(client, mint_token)
    completed = await _save(client, me, first)
    assert completed.status_code == 200, completed.text

    again = await client.post(f"{API}/candidate/profile/prefill/{first}", headers=me["headers"])
    assert again.status_code == 200, again.text
    assert again.json() == completed.json()


async def test_another_candidates_version_is_still_not_found(client: Any, mint_token: Any) -> None:
    me, _ = await _student(client, mint_token)
    _, theirs = await _student(client, mint_token)

    response = await _save(client, me, theirs)
    assert response.status_code == 404
    assert response.json()["code"] == "resume_version_not_found"


async def test_completing_a_profile_without_a_resume_does_not_create_one(
    client: Any, mint_token: Any
):
    me = await _candidate(mint_token, scored=False, subscribed=False)
    await client.put(
        f"{API}/candidate/profile/name",
        json={"full_name": "Independent Profile"},
        headers=me["headers"],
    )
    response = await client.put(
        DETAILS, json={"details": _details(), "complete": True}, headers=me["headers"]
    )
    assert response.status_code == 200, response.text
    assert response.json()["resume_version_id"] is None
    assert await _versions(client, me) == []


async def test_resume_edit_does_not_overwrite_profile_answers(client: Any, mint_token: Any):
    me, first = await _student(client, mint_token)
    saved = await _save(client, me, first, current_city="Chennai")
    assert saved.status_code == 200, saved.text
    edited = await client.post(
        f"{VERSIONS}/{first}/edit",
        json={"text": CV + " New resume-only wording."},
        headers=me["headers"],
    )
    assert edited.status_code == 201, edited.text
    profile = (await client.get(DETAILS, headers=me["headers"])).json()
    assert profile["details"] == saved.json()["details"]


# ---------------------------------------------------------------------------
# What a save refuses that a profile already saved may hold (2026-12-24)
# ---------------------------------------------------------------------------
async def _stored(me: dict[str, Any], **details: Any) -> None:
    """Answers as an older save left them, past the rules of today's."""
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "UPDATE candidate_profiles SET career = jsonb_set(career, '{details}', "
                "career->'details' || cast(:details AS jsonb)) WHERE user_id = :user_id"
            ),
            {"details": json.dumps(details), "user_id": me["id"]},
        )


async def test_a_date_that_has_not_come_yet_is_refused_and_named(
    client: Any, mint_token: Any
) -> None:
    me, version = await _student(client, mint_token)
    today = datetime.now(IST).date()
    working = {
        "work_status": "EXPERIENCED",
        "currently_employed": "YES",
        "experience_years": 1,
        "company_name": "Reliance Retail",
        "job_title": "Data Analyst",
        "annual_salary": 500_000,
        "notice_period": "30_DAYS",
    }
    for changes, field in (
        ({**working, "employment_start": f"{today.year + 1}-12"}, "employment_start"),
        ({"starting_year": today.year + 1, "passing_year": today.year + 4}, "starting_year"),
    ):
        refused = await _save(client, me, version, **changes)
        assert refused.status_code == 422, refused.text
        assert refused.json()["code"] == "profile_date_in_future"
        assert refused.json()["params"] == {"fields": [field]}
    saved = await _save(client, me, version, **working, employment_start=f"{today:%Y-%m}")
    assert saved.status_code == 200, saved.text


async def test_an_answer_of_only_spaces_is_still_missing(client: Any, mint_token: Any) -> None:
    me, version = await _student(client, mint_token)
    blank = await _save(client, me, version, institution="   ", key_skills=["  "])
    assert blank.status_code == 422, blank.text
    assert blank.json()["code"] == "career_profile_incomplete"
    assert blank.json()["params"] == {"fields": ["institution"]}

    saved = await _save(client, me, version, institution=" Fergusson College ")
    assert saved.status_code == 200, saved.text
    assert saved.json()["details"]["institution"] == "Fergusson College"


async def test_a_profile_saved_before_these_rules_still_opens_and_stays_complete(
    client: Any, mint_token: Any
) -> None:
    me, version = await _student(client, mint_token)
    assert (await _save(client, me, version)).status_code == 200
    await _stored(me, institution="Fergusson College ", starting_year=2095, passing_year=2099)

    profile = await client.get(DETAILS, headers=me["headers"])
    assert profile.status_code == 200, profile.text
    assert profile.json()["details"]["starting_year"] == 2095

    # A partial save that changes nothing but the spaces leaves it complete.
    await _stored(me, starting_year=2021, passing_year=2024)
    again = await client.put(
        DETAILS,
        json={"details": _details(), "resume_version_id": version, "complete": False},
        headers=me["headers"],
    )
    assert again.status_code == 200, again.text
    assert again.json()["completed"] is True


async def test_an_impossible_date_read_from_a_cv_is_left_for_them_to_fill(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def read(*_: Any) -> ExtractedCareer:
        return ExtractedCareer(
            work_status="EXPERIENCED",
            currently_employed="NO",
            company_name="Reliance Retail",
            employment_start="2019-06",
            employment_end="2098-06",
            starting_year=2095,
            passing_year=2098,
        )

    monkeypatch.setattr(career_service, "extract_career", read)
    me, version = await _student(client, mint_token)
    drafted = await client.post(f"{API}/candidate/profile/prefill/{version}", headers=me["headers"])
    assert drafted.status_code == 200, drafted.text
    details = drafted.json()["details"]
    assert (details["company_name"], details["employment_start"]) == ("Reliance Retail", "2019-06")
    assert (details["employment_end"], details["starting_year"], details["passing_year"]) == (
        "",
        None,
        None,
    )


async def test_dates_a_save_would_refuse_do_not_stop_a_cv_filling_the_profile(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A one-month internship and a degree that took nine years are both real,
    and neither was typed by the person: the rest of the CV still fills in."""

    async def read(*_: Any) -> ExtractedCareer:
        return ExtractedCareer(
            work_status="EXPERIENCED",
            currently_employed="NO",
            company_name="Reliance Retail",
            employment_start="2024-06",
            employment_end="2024-06",
            starting_year=2012,
            passing_year=2021,
        )

    monkeypatch.setattr(career_service, "extract_career", read)
    me, version = await _student(client, mint_token)
    drafted = await client.post(f"{API}/candidate/profile/prefill/{version}", headers=me["headers"])
    assert drafted.status_code == 200, drafted.text
    details = drafted.json()["details"]
    assert (details["company_name"], details["employment_start"]) == ("Reliance Retail", "2024-06")
    assert details["starting_year"] == 2012
    # Allowed since 2026-12-29: a job may end in the month it began.
    assert (details["employment_end"], details["passing_year"]) == ("2024-06", None)


async def test_a_typed_start_is_never_paired_with_the_end_an_older_cv_gives(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Studying for a second degree, with a CV that stops at the first."""

    async def read(*_: Any) -> ExtractedCareer:
        return ExtractedCareer(headline="Accountant", starting_year=2015, passing_year=2018)

    monkeypatch.setattr(career_service, "extract_career", read)
    me, version = await _student(client, mint_token)
    typed = await client.put(
        DETAILS,
        json={"details": {"starting_year": 2025}, "complete": False},
        headers=me["headers"],
    )
    assert typed.status_code == 200, typed.text
    drafted = await client.post(f"{API}/candidate/profile/prefill/{version}", headers=me["headers"])
    assert drafted.status_code == 200, drafted.text
    details = drafted.json()["details"]
    assert (details["starting_year"], details["passing_year"]) == (2025, None)
    assert details["headline"] == "Accountant"


async def test_a_cv_nobody_could_read_right_now_is_said_so(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def down(**_: Any) -> Any:
        raise OpenAIUnavailableError("http_503")

    me, version = await _student(client, mint_token)
    monkeypatch.setattr(extraction, "create_json_response", down)
    monkeypatch.setattr(
        extraction,
        "get_settings",
        lambda: get_settings().model_copy(update={"openai_api_key": "k"}),
    )
    drafted = await client.post(f"{API}/candidate/profile/prefill/{version}", headers=me["headers"])
    assert drafted.status_code == 503, drafted.text
    assert drafted.json()["code"] == "resume_prefill_unavailable"
