"""The posting's long form (`jobs.details`) through HTTP.

What an employer writes is what they read back; a candidate reads a narrower
projection; a posting cannot ask for age or gender; and only PUBLIC jobs are
listed on the board.
"""

from __future__ import annotations

import json
import uuid
from typing import Any

import pytest
from sqlalchemy import text

from tests.conftest import _seed_url, sessions
from tests.integration.test_candidate_marketplace import BOARD, _board_ids, _candidate, _employer
from tests.integration.test_candidate_marketplace import _job as _board_job
from tests.integration.test_integrity_pipeline import INJECTED_CV

pytestmark = pytest.mark.integration

JOBS = "/api/v1/employer/jobs"

DETAILS: dict[str, Any] = {
    "basics": {
        "job_type": "FULL_TIME",
        "employment_type": "PERMANENT",
        "department": "Engineering - Software & QA",
        "category": "Software Development",
        "industry": "IT Services & Consulting",
        "openings": 3,
    },
    "location": {"additional_locations": ["Bengaluru"], "relocation_assistance": True},
    "compensation": {
        "experience_max_months": 60,
        "period": "MONTHLY",
        "salary_type": "FIXED_PLUS_VARIABLE",
        "disclosed": True,
        "negotiable": True,
    },
    "content": {
        "responsibilities": ["Design and build backend services."],
        "required_qualifications": ["Two years building web services."],
        "preferred_qualifications": ["Experience with Postgres."],
        "nice_to_have_skills": ["Docker"],
        "benefits": ["Health insurance"],
    },
    "skills": {
        "preferred": ["FastAPI"],
        "tools": ["Git"],
        "primary": "Python",
        "experience": [{"skill": "Python", "years": 2}],
    },
    "education": {
        "minimum": "GRADUATE",
        "ug_qualification": "B.Tech/B.E.",
        "ug_specialization": "Computers",
        "pg_qualification": "",
        "pg_specialization": "",
        "certifications": [],
    },
    "requirements": {
        "languages": ["English", "Hindi"],
        "shift": "NIGHT",
        "travel": "OCCASIONAL",
        "notice_period": "30_DAYS",
        "work_authorization": "Authorised to work in India",
        "relocation": "PREFERRED",
    },
    "application": {
        "deadline": "2030-01-31",
        "method": "BHARATPATH",
        "email": "",
        "external_url": "",
        "resume_required": True,
        "cover_letter_required": False,
        "portfolio_required": True,
    },
    "screening_questions": [
        {
            "question": "Can you join within 30 days?",
            "type": "YES_NO",
            "options": [],
            "mandatory": True,
            "knockout": True,
            "accepted_answers": ["Yes"],
        }
    ],
    "hiring": {
        "hiring_manager": "Asha Rao",
        "interview_rounds": ["Technical", "HR"],
        "timeline": "WITHIN_1_MONTH",
        "priority": "URGENT",
        "expected_joining_date": "2030-03-01",
    },
    "settings": {
        "visibility": "PUBLIC",
        "featured": True,
        "allow_referrals": True,
        "applicant_access": "HIRING_TEAM",
        "publish_on": None,
    },
}


def _job_body(**overrides: Any) -> dict[str, Any]:
    return {
        "title": "Backend Engineer II",
        "description": "Build and run the services behind our hiring platform.",
        "skills": ["Python", "SQL"],
        "location": "Pune",
        "work_mode": "HYBRID",
        "experience_min_months": 24,
        "salary_min_minor": 5_000_000,
        "salary_max_minor": 8_000_000,
        "details": DETAILS,
        **overrides,
    }


def _with(section: str, **values: Any) -> dict[str, Any]:
    return {**DETAILS, section: {**DETAILS[section], **values}}


async def test_an_employer_reads_back_every_detail_they_wrote(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    created = await client.post(JOBS, json=_job_body(), headers=employer["headers"])
    assert created.status_code == 201, created.text
    written = created.json()["details"]
    # Every question comes back with the id the server gave it (2026-11-26);
    # apart from that, exactly what was written.
    ids = [q.pop("id") for q in written["screening_questions"]]
    assert all(ids) and len(set(ids)) == len(ids)
    assert written == DETAILS

    read = await client.get(f"{JOBS}/{created.json()['id']}", headers=employer["headers"])
    reread = read.json()["details"]
    assert [q.pop("id") for q in reread["screening_questions"]] == ids
    assert reread == DETAILS


async def test_a_job_without_details_reads_as_every_default(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    body = _job_body()
    del body["details"]
    created = await client.post(JOBS, json=body, headers=employer["headers"])
    assert created.status_code == 201, created.text
    details = created.json()["details"]
    assert details["settings"]["visibility"] == "PUBLIC"
    assert details["application"]["method"] == "BHARATPATH"
    assert details["screening_questions"] == []


@pytest.mark.parametrize("smuggled", ["minimum_age", "maximum_age", "gender"])
async def test_a_job_cannot_ask_for_age_or_gender(
    client: Any, mint_token: Any, smuggled: str
) -> None:
    """Invariant 5, and the same discrimination the questionnaire refuses."""
    employer = await _employer(client, mint_token)
    for details in (
        {**DETAILS, smuggled: "x"},
        _with("requirements", **{smuggled: "x"}),
    ):
        response = await client.post(
            JOBS, json=_job_body(details=details), headers=employer["headers"]
        )
        assert response.status_code == 422, response.text


@pytest.mark.parametrize(
    "details",
    [
        _with("application", method="EXTERNAL", external_url=""),
        _with("application", external_url="http://example.com/apply"),
        _with("application", external_url="javascript:alert(1)"),
        _with("application", email="not-an-email"),
        _with("compensation", experience_max_months=12),
        _with("skills", primary="Rust"),
        _with("basics", openings=0),
        {
            **DETAILS,
            "screening_questions": [
                {"question": "Pick one", "type": "SINGLE_CHOICE", "options": ["Only"]}
            ],
        },
        {
            **DETAILS,
            "screening_questions": [
                {
                    "question": "Describe a project",
                    "type": "SHORT_ANSWER",
                    "knockout": True,
                    "accepted_answers": ["Yes"],
                }
            ],
        },
        {
            **DETAILS,
            "screening_questions": [
                {
                    "question": "Can you relocate?",
                    "type": "YES_NO",
                    "knockout": True,
                    "accepted_answers": ["Maybe"],
                }
            ],
        },
    ],
)
async def test_an_inconsistent_posting_is_refused(
    client: Any, mint_token: Any, details: dict[str, Any]
) -> None:
    employer = await _employer(client, mint_token)
    response = await client.post(JOBS, json=_job_body(details=details), headers=employer["headers"])
    assert response.status_code == 422, response.text


async def test_an_edit_is_checked_against_the_merged_values(client: Any, mint_token: Any) -> None:
    """Dropping the primary skill from the required skills, without resending
    the details that name it, still contradicts the posting."""
    employer = await _employer(client, mint_token)
    job = (await client.post(JOBS, json=_job_body(), headers=employer["headers"])).json()

    response = await client.patch(
        f"{JOBS}/{job['id']}", json={"skills": ["SQL"]}, headers=employer["headers"]
    )
    assert response.status_code == 422
    assert response.json()["code"] == "job_details_invalid"

    replaced = _with("skills", primary="SQL")
    response = await client.patch(
        f"{JOBS}/{job['id']}",
        json={"skills": ["SQL"], "details": replaced},
        headers=employer["headers"],
    )
    assert response.status_code == 200, response.text
    assert response.json()["details"]["skills"]["primary"] == "SQL"

    cleared = await client.patch(
        f"{JOBS}/{job['id']}", json={"details": None}, headers=employer["headers"]
    )
    assert cleared.status_code == 422


async def test_a_candidate_reads_the_posting_without_the_employers_internals(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    job = await _board_job(client, employer, **_job_body())
    candidate = await _candidate(mint_token, scored=False)

    response = await client.get(f"{BOARD}/{job['id']}", headers=candidate["headers"])
    assert response.status_code == 200, response.text
    details = response.json()["details"]

    assert "screening_questions" not in details
    assert "settings" not in details
    assert "hiring_manager" not in details["hiring"]
    assert details["featured"] is True
    assert details["hiring"]["interview_rounds"] == ["Technical", "HR"]
    assert details["content"] == DETAILS["content"]
    assert details["basics"]["openings"] == 3
    assert "Asha Rao" not in response.text
    assert "accepted_answers" not in response.text


EXTERNAL = _with(
    "application",
    method="EXTERNAL",
    external_url="https://careers.example.test/apply/backend",
    email="hiring@example.test",
)


async def test_an_eligible_candidate_gets_the_external_route(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    job = await _board_job(client, employer, **_job_body(details=EXTERNAL))
    candidate = await _candidate(mint_token)

    response = await client.get(f"{BOARD}/{job['id']}", headers=candidate["headers"])
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["eligibility"] == "ELIGIBLE"
    assert body["can_apply_externally"] is True
    assert body["details"]["application"]["external_url"] == EXTERNAL["application"]["external_url"]
    assert body["details"]["application"]["email"] == "hiring@example.test"


@pytest.mark.parametrize("who", ["score_pending", "below_threshold", "unchecked", "suppressed"])
async def test_the_external_route_is_withheld_from_who_may_not_apply(
    client: Any, mint_token: Any, who: str
) -> None:
    """The employer's own link and email are a way round `apply`, so they
    follow the same two rules: the threshold and the discovery rule. A
    candidate the apply button refuses must not be handed the link instead."""
    if who == "score_pending":
        candidate = await _candidate(mint_token, scored=False)
    elif who == "unchecked":
        candidate = await _candidate(mint_token, checked=False)
    elif who == "suppressed":
        candidate = await _candidate(mint_token, cv=INJECTED_CV)
    else:
        candidate = await _candidate(mint_token)
    min_score = None
    if who == "below_threshold":
        if candidate["score"] >= 990:
            pytest.skip("this candidate already holds the top score")
        min_score = candidate["score"] + 1

    employer = await _employer(client, mint_token)
    job = await _board_job(client, employer, **_job_body(details=EXTERNAL, min_score=min_score))

    response = await client.get(f"{BOARD}/{job['id']}", headers=candidate["headers"])
    assert response.status_code == 200, response.text
    body = response.json()
    application = body["details"]["application"]
    assert application["method"] == "EXTERNAL"
    assert application["external_url"] == ""
    assert application["email"] == ""
    assert body["can_apply_externally"] is False
    assert "careers.example.test" not in response.text
    assert "hiring@example.test" not in response.text


@pytest.mark.parametrize(
    "question,options",
    [
        ("What is your age?", []),
        ("Are you aged between 21 and 30?", []),
        ("How old are you?", []),
        ("Please share your year of birth.", []),
        ("Share your D.O.B.", []),
        ("What is your gender?", []),
        ("Is this role suitable for female candidates?", []),
        ("Which applies to you?", ["Male", "Other"]),
        ("Aapki umar kya hai?", []),
        ("आपकी उम्र क्या है?", []),
        # Put without those words (2026-12-24).
        ("Are you under 30?", []),
        ("Which applies to you?", ["Boy", "Girl"]),
    ],
)
async def test_a_screening_question_cannot_ask_about_age_or_gender(
    client: Any, mint_token: Any, question: str, options: list[str]
) -> None:
    """Invariant 5 and C3 by the question's words, not only by field names:
    a knockout on "are you under 30?" is age-gating whatever the key is."""
    employer = await _employer(client, mint_token)
    kind = "SINGLE_CHOICE" if options else "SHORT_ANSWER"
    details = {
        **DETAILS,
        "screening_questions": [{"question": question, "type": kind, "options": options}],
    }
    response = await client.post(JOBS, json=_job_body(details=details), headers=employer["headers"])
    assert response.status_code == 422, response.text


async def test_a_question_about_the_work_is_not_mistaken_for_one_about_the_person(
    client: Any, mint_token: Any
) -> None:
    """Narrow on purpose: refusing fair questions teaches employers to
    reword around the check."""
    employer = await _employer(client, mint_token)
    details = {
        **DETAILS,
        "screening_questions": [
            {"question": "How many man-hours did your last project take?", "type": "NUMERIC"},
            {"question": "Have you managed a stage production?", "type": "YES_NO"},
            {"question": "Can you work from our Agra office?", "type": "YES_NO"},
        ],
    }
    response = await client.post(JOBS, json=_job_body(details=details), headers=employer["headers"])
    assert response.status_code == 201, response.text


def _asking(question: str) -> dict[str, Any]:
    return {**DETAILS, "screening_questions": [{"question": question, "type": "YES_NO"}]}


NO_PAY = {"salary_min_minor": 0, "salary_max_minor": 0}


async def test_a_refused_save_says_why_when_creating_and_when_editing(
    client: Any, mint_token: Any
) -> None:
    """2026-12-24: the reason is what the composer shows the employer."""
    employer = await _employer(client, mint_token)
    headers = employer["headers"]
    incentive_only = _with("compensation", salary_type="INCENTIVE_ONLY")
    disguised = _with(
        "application",
        method="EXTERNAL",
        external_url="https://known-site.test@careers.example.test/",
    )
    refused = [
        (
            {"details": _asking("Are you married?")},
            'The question "Are you married?" cannot be used',
        ),
        ({"details": disguised}, "Enter the full external application link"),
        (NO_PAY, "Enter the salary, or choose Incentive only"),
    ]
    job = (await client.post(JOBS, json=_job_body(), headers=headers)).json()
    for change, reason in refused:
        created = await client.post(JOBS, json=_job_body(**change), headers=headers)
        edited = await client.patch(f"{JOBS}/{job['id']}", json=change, headers=headers)
        for response in (created, edited):
            assert response.status_code == 422, response.text
            assert response.json()["code"] == "job_details_invalid"
            assert response.json()["params"]["reason"].startswith(reason)

    # No fixed pay is right for an incentive-only role, and only for one.
    change = {**NO_PAY, "details": incentive_only}
    created = await client.post(JOBS, json=_job_body(**change), headers=headers)
    assert created.status_code == 201, created.text
    back = await client.patch(
        f"{JOBS}/{created.json()['id']}", json={"details": DETAILS}, headers=headers
    )
    assert back.status_code == 422 and back.json()["code"] == "job_details_invalid"


async def test_a_job_stored_before_a_rule_still_opens_and_can_be_edited(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    headers = employer["headers"]
    job = await _board_job(client, employer, **_job_body(), publish=False)
    path = f"{JOBS}/{job['id']}"
    old = _asking("Are you under 30?")
    old["application"] = {**DETAILS["application"], "external_url": "https://user:pw@a.test/"}
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "UPDATE jobs SET details = cast(:d AS jsonb), salary_min_minor = 0, "
                "salary_max_minor = 0 WHERE id = :id"
            ),
            {"d": json.dumps(old), "id": job["id"]},
        )

    opened = await client.get(path, headers=headers)
    assert opened.status_code == 200, opened.text
    assert opened.json()["details"]["screening_questions"][0]["question"] == "Are you under 30?"
    renamed = await client.patch(path, json={"title": "Backend Engineer 2"}, headers=headers)
    assert renamed.status_code == 200, renamed.text
    # The website sends every question with a save, so the old one has to be named.
    paid = {"salary_min_minor": 3_000_000, "salary_max_minor": 4_000_000}
    whole = {**paid, "details": _asking("Are you under 30?")}
    unchanged = await client.patch(path, json=whole, headers=headers)
    assert unchanged.status_code == 422
    assert '"Are you under 30?"' in unchanged.json()["params"]["reason"]
    whole["details"] = _asking("Can you work night shifts?")
    changed = await client.patch(path, json=whole, headers=headers)
    assert changed.status_code == 200, changed.text
    assert (await client.post(f"{path}/publish", headers=headers)).status_code == 200
    candidate = await _candidate(mint_token, scored=False)
    assert (await client.get(f"{BOARD}/{job['id']}", headers=candidate["headers"])).is_success


async def test_an_undisclosed_salary_is_flagged_on_the_board(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    marker = f"Undisclosed{uuid.uuid4().hex[:8]}"
    job = await _board_job(
        client,
        employer,
        **_job_body(title=marker, details=_with("compensation", disclosed=False)),
    )
    candidate = await _candidate(mint_token, scored=False)

    listed = await client.get(BOARD, params={"q": marker}, headers=candidate["headers"])
    [item] = listed.json()["items"]
    assert item["id"] == job["id"]
    assert item["salary_disclosed"] is False


@pytest.mark.parametrize("visibility", ["PRIVATE", "INVITE_ONLY"])
async def test_only_public_jobs_are_listed_on_the_board(
    client: Any, mint_token: Any, visibility: str
) -> None:
    employer = await _employer(client, mint_token)
    marker = f"Unlisted{uuid.uuid4().hex[:8]}"
    public = await _board_job(client, employer, **_job_body(title=f"{marker} public"))
    hidden = await _board_job(
        client,
        employer,
        **_job_body(title=f"{marker} hidden", details=_with("settings", visibility=visibility)),
    )
    candidate = await _candidate(mint_token, scored=False)

    listed = await _board_ids(client, candidate, q=marker)
    assert public["id"] in listed
    assert hidden["id"] not in listed

    # Unlisted, not hidden: the link an employer shares still opens it.
    opened = await client.get(f"{BOARD}/{hidden['id']}", headers=candidate["headers"])
    assert opened.status_code == 200, opened.text
