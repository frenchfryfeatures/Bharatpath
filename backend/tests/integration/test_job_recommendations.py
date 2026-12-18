"""Through HTTP: the home screen's two recommended-jobs sections.

`/candidate/recommended-jobs/similar-to-applied` and `/matching-profile`.
The ranking rule is pure and tested in `tests/unit/test_job_recommendations.py`;
these hold what only the database can: the board's rules (published, listed),
the applications left out, the paywall, and eligibility without a threshold.

**The board is every published job in the database**, so every test matches
on fresh letters-only words -- as skills and as title words -- that no other
test's job can share, and asserts only about its own jobs.
"""

from __future__ import annotations

import random
import string
from typing import Any

import pytest

from app.modules.jobs.domain import meets_experience
from app.settings import get_settings
from tests.integration.test_candidate_marketplace import (
    APPLICATIONS,
    _apply,
    _board_ids,
    _candidate,
    _employer,
    _job,
    _move,
)
from tests.integration.test_job_details import _job_body, _with

pytestmark = pytest.mark.integration

API = "/api/v1"
SIMILAR = f"{API}/candidate/recommended-jobs/similar-to-applied"
PROFILE = f"{API}/candidate/recommended-jobs/matching-profile"
DETAILS = f"{API}/candidate/profile/details"


def _word() -> str:
    """Letters only: a title word the matcher keeps, and no other job has."""
    return "".join(random.choices(string.ascii_lowercase, k=14))


async def _section(client: Any, url: str, who: dict[str, Any], **params: Any) -> dict[str, Any]:
    response = await client.get(url, params={"limit": 50, **params}, headers=who["headers"])
    assert response.status_code == 200, response.text
    return response.json()


def _ids(body: dict[str, Any], among: list[dict[str, Any]]) -> list[str]:
    """The section's ids, in order, that belong to this test's jobs."""
    ours = {job["id"] for job in among}
    return [item["id"] for item in body["items"] if item["id"] in ours]


async def _profile(client: Any, who: dict[str, Any], **details: Any) -> None:
    saved = await client.put(
        DETAILS, json={"details": details, "complete": False}, headers=who["headers"]
    )
    assert saved.status_code == 200, saved.text


# --- similar to what you applied for ------------------------------------------
@pytest.mark.usefixtures("both_ranking_policies")
async def test_jobs_like_the_ones_applied_to_and_never_those(client: Any, mint_token: Any) -> None:
    skill, role = _word(), _word()
    employer = await _employer(client, mint_token)
    applied = await _job(client, employer, title=f"{role} {_word()}", skills=[skill])
    both = await _job(client, employer, title=f"{role} {_word()}", skills=[skill])
    by_skill = await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
    by_title = await _job(client, employer, title=f"{role} {_word()}", skills=[_word()])
    unrelated = await _job(client, employer, title=f"{_word()} {_word()}", skills=[_word()])
    paused = await _job(client, employer, title=f"{role} {_word()}", skills=[skill])
    await _move(client, employer, paused, "pause")
    jobs = [applied, both, by_skill, by_title, unrelated, paused]

    me = await _candidate(mint_token)
    assert (await _apply(client, me, applied)).status_code == 201

    body = await _section(client, SIMILAR, me)
    assert body["has_basis"] is True
    # Skill and title word, then the skill, then the title word: the job
    # engine (2026-11-23) weighs skills 25 against role 15.
    expected = [both["id"], by_skill["id"]]
    if not get_settings().job_ranking_v2:
        expected.append(by_title["id"])
    assert _ids(body, jobs) == expected
    item = next(i for i in body["items"] if i["id"] == both["id"])
    assert item["matched_skills"] == [skill]
    assert item["employer_name"] == employer["name"]
    assert item["eligibility"] == "ELIGIBLE"
    for item in body["items"]:
        assert "min_score" not in item and "relevance" not in item and "tenant_id" not in item


async def test_no_applications_is_no_basis(client: Any, mint_token: Any) -> None:
    me = await _candidate(mint_token)
    assert await _section(client, SIMILAR, me) == {
        "items": [],
        "has_basis": False,
        "next_offset": None,
    }


async def test_a_withdrawn_application_is_not_a_preference(client: Any, mint_token: Any) -> None:
    skill = _word()
    employer = await _employer(client, mint_token)
    applied = await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
    await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
    me = await _candidate(mint_token)
    application = (await _apply(client, me, applied)).json()
    withdrawn = await client.post(
        f"{APPLICATIONS}/{application['id']}/withdraw", headers=me["headers"]
    )
    assert withdrawn.status_code == 200, withdrawn.text

    assert await _section(client, SIMILAR, me) == {
        "items": [],
        "has_basis": False,
        "next_offset": None,
    }


# --- jobs that fit your profile -------------------------------------------------
@pytest.mark.usefixtures("both_ranking_policies")
async def test_jobs_that_fit_the_profile_best_first(client: Any, mint_token: Any) -> None:
    skill, role = _word(), _word()
    employer = await _employer(client, mint_token)
    skill_here = await _job(
        client, employer, title=f"{_word()} {_word()}", skills=[skill], location="Pune"
    )
    skill_elsewhere = await _job(
        client, employer, title=f"{_word()} {_word()}", skills=[skill], location="Bengaluru"
    )
    role_elsewhere = await _job(
        client, employer, title=f"{role} {_word()}", skills=[_word()], location="Chennai"
    )
    unrelated = await _job(client, employer, title=f"{_word()} {_word()}", skills=[_word()])
    applied = await _job(client, employer, title=f"{role} {_word()}", skills=[skill])
    unlisted = await _job(
        client,
        employer,
        **_job_body(title=f"{role} {_word()}", details=_with("settings", visibility="PRIVATE")),
    )
    jobs = [skill_here, skill_elsewhere, role_elsewhere, unrelated, applied, unlisted]

    me = await _candidate(mint_token)
    assert (await _apply(client, me, applied)).status_code == 201
    # Experienced: a fresher's job_role is cleared by the career rules
    # (2026-11-19), and the role word is the third tier asserted below.
    await _profile(
        client,
        me,
        work_status="EXPERIENCED",
        key_skills=[skill.upper()],
        job_role=role,
        preferred_locations=["Pune"],
        gender="FEMALE",
    )

    body = await _section(client, PROFILE, me)
    assert body["has_basis"] is True
    # skill + city > skill elsewhere > a shared role word alone: skills weigh
    # 25, role 15, location 10 (job engine, 2026-11-23).
    expected = [skill_here["id"], skill_elsewhere["id"]]
    if not get_settings().job_ranking_v2:
        expected.append(role_elsewhere["id"])
    assert _ids(body, jobs) == expected


async def test_a_profile_with_no_skill_and_no_role_is_no_basis(
    client: Any, mint_token: Any
) -> None:
    me = await _candidate(mint_token)
    assert await _section(client, PROFILE, me) == {
        "items": [],
        "has_basis": False,
        "next_offset": None,
    }
    await _profile(client, me, preferred_locations=["Pune"])
    assert await _section(client, PROFILE, me) == {
        "items": [],
        "has_basis": False,
        "next_offset": None,
    }


@pytest.mark.usefixtures("both_ranking_policies")
async def test_eligible_only_filters_and_the_threshold_never_shows(
    client: Any, mint_token: Any
) -> None:
    me = await _candidate(mint_token)
    assert me["score"] is not None and me["score"] < 990
    skill = _word()
    employer = await _employer(client, mint_token)
    open_job = await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
    above = await _job(
        client, employer, title=f"{_word()} {_word()}", skills=[skill], min_score=me["score"] + 1
    )
    await _profile(client, me, key_skills=[skill])

    every = await _section(client, PROFILE, me)
    states = {
        i["id"]: i["eligibility"]
        for i in every["items"]
        if i["id"] in {open_job["id"], above["id"]}
    }
    expected = {open_job["id"]: "ELIGIBLE"}
    if not get_settings().job_ranking_v2:
        expected[above["id"]] = "BELOW_THRESHOLD"
    assert states == expected

    eligible = await _section(client, PROFILE, me, eligible_only="true")
    assert _ids(eligible, [open_job, above]) == [open_job["id"]]


@pytest.mark.usefixtures("both_ranking_policies")
async def test_jobs_open_to_the_candidate_come_first(client: Any, mint_token: Any) -> None:
    """Client-approved 2026-11-30. The not-eligible job is posted later and
    matches exactly as well, so newest-first would put it on top; eligibility
    puts it after, in both sections and on the board."""
    me = await _candidate(mint_token)
    assert me["score"] is not None and me["score"] < 990
    skill = _word()
    employer = await _employer(client, mint_token)
    open_job = await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
    above = await _job(
        client, employer, title=f"{_word()} {_word()}", skills=[skill], min_score=me["score"] + 1
    )
    await _profile(client, me, key_skills=[skill])

    profile = await _section(client, PROFILE, me)
    expected = [open_job["id"]]
    if not get_settings().job_ranking_v2:
        expected.append(above["id"])
    assert _ids(profile, [open_job, above]) == expected

    board = await _board_ids(client, me, skill=skill)
    assert [i for i in board if i in {open_job["id"], above["id"]}] == [
        open_job["id"],
        above["id"],
    ]


# --- what a job asks in experience ---------------------------------------------
#: (minimum months, `posting.experience`): one job of each shape the rule reads.
ASKS: list[tuple[int | None, str | None]] = [
    (None, None),
    (0, None),
    (24, None),
    (72, None),
    # Publishing refuses a freshers-only job that also asks for months.
    (None, "FRESHER"),
    (0, "FRESHER"),
]


@pytest.mark.parametrize(
    ("work", "have_months"),
    [
        ({"work_status": "FRESHER"}, 0),
        ({"work_status": "EXPERIENCED", "experience_years": 2}, 24),
        ({"work_status": "EXPERIENCED", "experience_years": 6}, 72),
        ({}, None),
    ],
    ids=["fresher", "two-years", "six-years", "unknown"],
)
async def test_only_jobs_whose_experience_ask_is_met_are_recommended(
    client: Any, mint_token: Any, work: dict[str, Any], have_months: int | None
) -> None:
    """A job Apply would refuse for experience is not a recommendation. The
    database filters; the expected set is the domain's own rule, so the two
    cannot drift."""
    me = await _candidate(mint_token)
    skill = _word()
    employer = await _employer(client, mint_token)
    jobs, expected = [], set()
    for minimum, kind in ASKS:
        posting = {"experience": kind, "candidate_fee": False}
        extra: dict[str, Any] = {"details": {"posting": posting}} if kind else {}
        job = await _job(
            client,
            employer,
            title=f"{_word()} {_word()}",
            skills=[skill],
            experience_min_months=minimum,
            **extra,
        )
        jobs.append(job)
        if meets_experience(
            have_months=have_months, minimum_months=minimum, freshers_only=kind == "FRESHER"
        ):
            expected.add(job["id"])
    await _profile(client, me, key_skills=[skill], **work)

    body = await _section(client, PROFILE, me)
    listed = _ids(body, jobs)
    assert set(listed) == expected
    assert all(item["experience_met"] for item in body["items"] if item["id"] in listed)


async def test_similar_jobs_leave_out_those_asking_for_more_experience(
    client: Any, mint_token: Any
) -> None:
    me = await _candidate(mint_token)
    skill = _word()
    employer = await _employer(client, mint_token)
    applied = await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
    within = await _job(
        client,
        employer,
        title=f"{_word()} {_word()}",
        skills=[skill],
        experience_min_months=24,
    )
    beyond = await _job(
        client,
        employer,
        title=f"{_word()} {_word()}",
        skills=[skill],
        experience_min_months=72,
    )
    await _profile(client, me, work_status="EXPERIENCED", experience_years=2)
    assert (await _apply(client, me, applied)).status_code == 201

    body = await _section(client, SIMILAR, me)
    assert _ids(body, [applied, within, beyond]) == [within["id"]]


async def test_the_board_ranks_jobs_beyond_the_candidates_experience_last(
    client: Any, mint_token: Any
) -> None:
    """The board keeps them -- it is browsing -- but behind every job that can
    be applied to, however much better they match otherwise."""
    me = await _candidate(mint_token)
    skill, role = _word(), _word()
    employer = await _employer(client, mint_token)
    within = await _job(
        client,
        employer,
        title=f"{_word()} {_word()}",
        skills=[skill],
        location="Chennai",
        experience_min_months=24,
    )
    beyond = await _job(
        client,
        employer,
        title=f"{role} {_word()}",
        skills=[skill],
        location="Pune",
        experience_min_months=72,
    )
    await _profile(
        client,
        me,
        work_status="EXPERIENCED",
        experience_years=2,
        key_skills=[skill],
        job_role=role,
        preferred_locations=["Pune"],
    )

    assert await _board_ids(client, me, skill=skill) == [within["id"], beyond["id"]]


# --- who may ask --------------------------------------------------------------
@pytest.mark.parametrize("url", [SIMILAR, PROFILE])
async def test_the_sections_are_paywalled_like_the_board(
    client: Any, mint_token: Any, url: str
) -> None:
    unpaid = await _candidate(mint_token, scored=False, subscribed=False)
    response = await client.get(url, headers=unpaid["headers"])
    assert response.status_code == 402
    assert response.json()["code"] == "subscription_required"

    employer = await _employer(client, mint_token)
    assert (await client.get(url, headers=employer["headers"])).status_code == 403


@pytest.mark.parametrize("url", [SIMILAR, PROFILE])
async def test_a_section_is_at_most_fifty_long(client: Any, mint_token: Any, url: str) -> None:
    me = await _candidate(mint_token, scored=False)
    response = await client.get(url, params={"limit": 51}, headers=me["headers"])
    assert response.status_code == 422
