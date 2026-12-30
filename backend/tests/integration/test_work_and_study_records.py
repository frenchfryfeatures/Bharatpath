"""Every job and every course with its own answers (the client, 2026-12-28).

Several jobs, internships and projects are resume entries. What a job paid and
which list each choice came from stays on the student's own profile."""

import json
import uuid
from typing import Any

import pytest
from sqlalchemy import text

from app.modules.resume.structuring import StructuredResume
from tests.conftest import _seed_url, sessions
from tests.integration.test_draft_source import _open
from tests.integration.test_education_prefill import ROWS, seed
from tests.integration.test_onboarding_approval import _approve, _saved, _upload
from tests.integration.test_resume_builder import (
    BUILDER,
    DETAILS,
    DRAFT,
    _fill,
    _onboarded,
    _parsed,
)
from tests.integration.test_resume_builder import s3 as s3
from tests.integration.test_student_onboarding import STATE

pytestmark = pytest.mark.integration

BANK = {
    "company": "HDFC Bank",
    "job_title": "Teller",
    "start_date": "2023-02",
    "is_current": True,
    "highlights": ["Served forty customers a day.", "Trained two new tellers."],
}
SHOP = {
    "company": "Reliance",
    "job_title": "Cashier",
    "start_date": "2020-01",
    "end_date": "2022-12",
}
PLACEMENT = {"company": "Zoho", "job_title": "Trainee", "employment_type": "Internship"}
MAP = {"name": "Campus map", "description": "Drew the map.\nTested it with friends."}
MASTERS = {"qualification": "MBA", "institution": "Symbiosis", "start_date": "2018"}
BACHELORS = {"qualification": "B.Com", "institution": "Fergusson", "start_date": "2015"}
WORK = {"experience": [BANK, PLACEMENT, SHOP], "projects": [MAP], "education": [MASTERS, BACHELORS]}
BESIDE = {
    "experience_years": 7,
    "experience_months": 0,
    "jobs": [
        {
            "company_name": "HDFC Bank",
            "employment_start": "2023-02",
            "annual_salary": 845_321,
            "notice_period": "30_DAYS",
            "industry": "Our own bank words",
            "taxonomy_others": {"industry": "Our own bank words"},
        },
        {"company_name": "Reliance", "employment_start": "2020-01", "annual_salary": 212_345},
    ],
    "education": [
        {
            "qualification": "MBA",
            "institution": "Symbiosis",
            "starting_year": 2018,
            "course_type": "PART_TIME",
        },
        {
            "qualification": "B.Com",
            "institution": "Fergusson",
            "starting_year": 2015,
            "course_type": "FULL_TIME",
        },
    ],
}


async def _put(client: Any, me: Any, draft: Any, **fields: Any) -> Any:
    body = {"template_key": "modern", "content": draft["content"], **fields}
    body["expected_updated_at"] = draft["updated_at"]
    return await client.put(DRAFT, json=body, headers=me["headers"])


async def _built(client: Any, mint_token: Any) -> tuple[Any, Any]:
    me = await _onboarded(client, mint_token, answers=False)
    details = {"work_status": "EXPERIENCED", "phone": "+919876543210"}
    answered = await client.put(DETAILS, json={"details": details}, headers=me["headers"])
    assert answered.status_code == 200, answered.text
    draft = await _fill(client, me, **WORK)
    saved = await _put(client, me, draft, records=BESIDE)
    assert saved.status_code == 200, saved.text
    return me, saved.json()


async def test_every_job_and_course_keeps_its_answers_and_no_resume_says_them(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me, draft = await _built(client, mint_token)
    assert [job["annual_salary"] for job in draft["records"]["jobs"]] == [845_321, 212_345]
    assert [s["course_type"] for s in draft["records"]["education"]] == ["PART_TIME", "FULL_TIME"]
    # Saving the same again is no change; an answer beside the resume is one.
    same = (await _put(client, me, draft, records=draft["records"])).json()
    assert same["updated_at"] == draft["updated_at"]
    more = json.loads(json.dumps(draft["records"]))
    more["jobs"][1]["department"] = "Billing"
    changed = (await _put(client, me, same, records=more)).json()
    assert changed["updated_at"] != draft["updated_at"]
    # An app from before them sends none, and loses none.
    older = (await _put(client, me, changed)).json()
    assert older["records"] == changed["records"]

    approved = await _approve(client, me, expected_updated_at=older["updated_at"])
    assert approved.status_code == 200, approved.text
    missing = {field["key"] for field in approved.json()["missing_fields"]}
    assert not missing & {"annual_salary", "notice_period", "course_type", "experience_years"}
    saved = await _saved(client, me)
    details = saved["details"]
    assert (details["company_name"], details["annual_salary"]) == ("HDFC Bank", 845_321)
    assert (details["notice_period"], details["experience_years"]) == ("30_DAYS", 7)
    assert details["industry"] == "Our own bank words"
    assert details["course_type"] == "PART_TIME"
    _, parsed, _ = await _parsed(saved["resume_version_id"])
    for name, told in {**parsed, "profile": saved["professional"], "": draft["content"]}.items():
        for private in ("845321", "212345", "30_DAYS", "bank words", "PART_TIME"):
            assert private not in json.dumps(told), (name, private)
    assert [p["name"] for p in saved["professional"]["projects"]] == ["Campus map"]
    assert saved["professional"]["experience"][1]["employment_type"] == "Internship"


async def test_a_job_taken_out_takes_its_salary_and_a_later_raise_is_kept(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me, draft = await _built(client, mint_token)
    fewer = {**draft, "content": {**draft["content"], "experience": [BANK]}}
    draft = (await _put(client, me, fewer)).json()
    assert (await _approve(client, me)).status_code == 200
    details = (await _saved(client, me))["details"]
    raised = await client.put(
        DETAILS, json={"details": {**details, "annual_salary": 1_200_000}}, headers=me["headers"]
    )
    assert raised.status_code == 200, raised.text
    beside = (await client.get(DRAFT, headers=me["headers"])).json()["records"]
    assert [job["annual_salary"] for job in beside["jobs"]] == [1_200_000]
    # The next approval does not bring the old one back.
    content = (await client.get(DRAFT, headers=me["headers"])).json()["content"]
    await _fill(client, me, skills=[*content["skills"], "Tally"])
    assert (await _approve(client, me)).status_code == 200
    assert (await _saved(client, me))["details"]["annual_salary"] == 1_200_000


@pytest.mark.parametrize("known", [True, False])
async def test_a_choice_that_is_gone_from_the_list_never_stops_them(
    client: Any, mint_token: Any, s3: Any, known: bool
) -> None:
    """The entry is asked again, unless their resume says it in its own words:
    then it is read from there, as for somebody who never chose (2026-12-29)."""
    async with sessions(_seed_url())() as session, session.begin():
        await seed(session, ROWS)
    me, draft = await _built(client, mint_token)
    gone = json.loads(json.dumps(BESIDE))
    gone["jobs"][0] |= {"industry": "Old", "industry_id": str(uuid.uuid4()), "taxonomy_others": {}}
    gone["education"][0] |= {"course": "Old", "course_id": str(uuid.uuid4())}
    gone["education"][0]["highest_qualification"] = "Old"
    content = json.loads(json.dumps(draft["content"]))
    if not known:
        for study in content["education"]:
            study |= {"qualification": "Own studies", "field_of_study": ""}
    said = await _put(client, me, draft, records=gone, content=content)
    assert said.status_code == 200, said.text
    approved = await _approve(client, me)
    assert approved.status_code == 200, approved.text
    details = (await _saved(client, me))["details"]
    assert details["industry"] == "" and details["industry_id"] is None
    assert (details["course"], bool(details["course_id"])) == (
        ("MBA / PGDM", True) if known else ("", False)
    )
    assert details["annual_salary"] == 845_321
    missing = {field["key"] for field in approved.json()["missing_fields"]}
    assert ("course" in missing) is not known


async def test_an_uploaded_resume_opens_with_its_courses_found_in_the_lists(
    client: Any, mint_token: Any, s3: Any
) -> None:
    async with sessions(_seed_url())() as session, session.begin():
        await seed(session, ROWS)
    me = await _onboarded(client, mint_token, answers=False)
    studied = [
        {"qualification": "Master of Business Administration", "institution": "Symbiosis"},
        {"qualification": "Bachelor of Technology in Computer Science", "institution": "COEP"},
        {"institution": "City School"},
    ]
    vid, _ = await _upload(me, {"education": studied, "skills": ["SQL"]})
    draft = (await _open(client, me, vid)).json()["draft"]
    levels = [study["highest_qualification"] for study in draft["records"]["education"]]
    assert levels == ["Post Graduation (Masters)", "Graduation (Bachelors)", ""]
    assert draft["records"]["education"][1]["course"] == "B.Tech / B.E."
    assert draft["records"]["education"][1]["course_id"]
    # The resume still says it in its own words.
    assert draft["content"]["education"][1]["qualification"] == studied[1]["qualification"]


async def test_a_resume_that_lists_school_first_still_gives_the_highest_study(
    client: Any, mint_token: Any, s3: Any
) -> None:
    async with sessions(_seed_url())() as session, session.begin():
        await seed(session, ROWS)
    me = await _onboarded(client, mint_token, answers=False)
    degree = "Bachelor of Technology in Computer Science"
    studied = [
        {"qualification": "SSC", "institution": "City School", "end_date": "2015"},
        {"qualification": "HSC", "institution": "City College", "end_date": "2017"},
        {"qualification": degree, "institution": "COEP", "end_date": "2021"},
    ]
    advice = [{"section": "education", "entry": 2, "advice": "Say what you studied."}]
    vid, fid = await _upload(me, {"education": studied, "skills": ["SQL"]})
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "UPDATE resume_versions SET parsed=jsonb_set(parsed,"
                "'{structured_resume,points}', CAST(:points AS jsonb)) WHERE id=:id"
            ),
            {"points": json.dumps(advice), "id": vid},
        )
    draft = (await _open(client, me, vid)).json()["draft"]
    names = [study["institution"] for study in draft["content"]["education"]]
    assert names == ["COEP", "City College", "City School"]
    assert draft["records"]["education"][0]["highest_qualification"] == "Graduation (Bachelors)"
    assert draft["points"][0]["entry"] == 0, "the point still opens the degree it is about"
    approved = await _approve(client, me, expected_updated_at=draft["updated_at"])
    assert approved.status_code == 200, approved.text
    details = (await client.get(DETAILS, headers=me["headers"])).json()["details"]
    assert details["institution"] == "COEP"
    assert details["highest_qualification"] == "Graduation (Bachelors)"
    assert (await _saved(client, me))["resume_file_id"] == fid, "their own file stays their resume"


TITAN = {"company": "Titan", "job_title": "Lead", "start_date": "2025-01", "is_current": True}
TITAN_ANSWERS = {
    "company_name": "Titan",
    "employment_start": "2025-01",
    "annual_salary": 990_000,
    "notice_period": "60_DAYS",
}
LEFT = {**BANK, "is_current": False, "end_date": "2024-12"}


async def _push(client: Any, me: Any) -> Any:
    response = await client.post(BUILDER + "/push", headers=me["headers"])
    assert response.status_code == 200, response.text
    return (await _saved(client, me))["details"]


async def _records_of(client: Any, me: Any) -> Any:
    return (await client.get(DRAFT, headers=me["headers"])).json()["records"]


async def test_a_push_takes_the_new_jobs_salary_and_leaves_none_of_the_old_ones(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me, _ = await _built(client, mint_token)
    assert (await _approve(client, me)).status_code == 200
    draft = (await client.get(DRAFT, headers=me["headers"])).json()
    # Before the student says what the new job pays, nothing of the old one stays.
    draft["content"]["experience"] = [TITAN, LEFT, PLACEMENT, SHOP]
    draft = (await _put(client, me, draft)).json()
    details = await _push(client, me)
    assert details["company_name"] == "Titan"
    assert details["annual_salary"] is None and details["notice_period"] == ""
    assert details["industry"] == "" and details["taxonomy_others"] == {}
    # The old job still has its own.
    assert [job["annual_salary"] for job in draft["records"]["jobs"]] == [None, 845_321, 212_345]
    said = {**draft["records"], "jobs": [TITAN_ANSWERS, *draft["records"]["jobs"][1:]]}
    draft = (await client.get(DRAFT, headers=me["headers"])).json()
    assert (await _put(client, me, draft, records=said)).status_code == 200
    details = await _push(client, me)
    assert (details["annual_salary"], details["notice_period"]) == (990_000, "60_DAYS")
    # A typed total wins over the one the dates give, as it did when approving.
    assert (details["experience_years"], details["experience_months"]) == (7, 0)


async def test_a_job_removed_in_a_draft_keeps_its_salary_until_it_is_published(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me, _ = await _built(client, mint_token)
    assert (await _approve(client, me)).status_code == 200
    draft = (await client.get(DRAFT, headers=me["headers"])).json()
    jobs = draft["content"]["experience"]
    without = {**draft, "content": {**draft["content"], "experience": jobs[:-1]}}
    said = {**draft["records"], "jobs": draft["records"]["jobs"][:-1]}
    left = (await _put(client, me, without, records=said)).json()
    assert [job["annual_salary"] for job in left["records"]["jobs"]] == [845_321]
    back = {**left, "content": draft["content"]}
    again = (await _put(client, me, back)).json()
    assert [job["annual_salary"] for job in again["records"]["jobs"]] == [845_321, 212_345]
    left = (await _put(client, me, {**without, "updated_at": again["updated_at"]})).json()
    await _push(client, me)
    left = (await client.get(DRAFT, headers=me["headers"])).json()
    again = (await _put(client, me, {**left, "content": draft["content"]})).json()
    assert [job["annual_salary"] for job in again["records"]["jobs"]] == [845_321, None]


async def test_two_jobs_at_one_company_keep_their_own_answers(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me, draft = await _built(client, mint_token)
    first = {**SHOP, "company": "HDFC Bank", "start_date": "2020-01"}
    draft["content"]["experience"] = [first, {**BANK, "job_title": "Manager"}]
    said = {
        "jobs": [
            {"company_name": "HDFC Bank", "employment_start": "2020-01", "annual_salary": 100},
            {"company_name": "HDFC Bank", "employment_start": "2023-02", "annual_salary": 200},
        ],
        "education": [],
    }
    assert (await _put(client, me, draft, records=said)).status_code == 200
    details = (await _approve(client, me)).json()
    details = (await _saved(client, me))["details"]
    assert (details["employment_start"], details["annual_salary"]) == ("2023-02", 200)
    # The old form edits the one it shows.
    raised = {**details, "annual_salary": 300, "job_title": "Head"}
    saved = await client.put(DETAILS, json={"details": raised}, headers=me["headers"])
    assert saved.status_code == 200, saved.text
    assert [j["annual_salary"] for j in (await _records_of(client, me))["jobs"]] == [100, 300]
    titles = [j["job_title"] for j in (await _saved(client, me))["professional"]["experience"]]
    assert titles == ["Cashier", "Head"]


async def test_changing_the_course_on_the_old_form_keeps_the_course_type(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me, _ = await _built(client, mint_token)
    assert (await _approve(client, me)).status_code == 200
    details = (await _saved(client, me))["details"]
    changed = {**details, "course": "Executive MBA", "course_id": None, "education_others": {}}
    saved = await client.put(DETAILS, json={"details": changed}, headers=me["headers"])
    assert saved.status_code == 200, saved.text
    study = (await _records_of(client, me))["education"][0]
    assert (study["qualification"], study["course_type"]) == ("Executive MBA", "PART_TIME")
    await _fill(client, me, summary="Ready to lead.")
    assert (await _push(client, me))["course_type"] == "PART_TIME"


async def test_a_push_reads_the_highest_study_even_when_the_profile_named_another(
    client: Any, mint_token: Any, s3: Any
) -> None:
    async with sessions(_seed_url())() as session, session.begin():
        await seed(session, ROWS)
    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me, education=[BACHELORS], skills=["SQL"])
    assert (await _approve(client, me)).status_code == 200
    # As it was saved before the level decided: the first one was the highest.
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "UPDATE candidate_profiles SET career=jsonb_set(career,"
                "'{professional,education}', CAST(:both AS jsonb)) WHERE user_id=:u"
            ),
            {
                "both": json.dumps(
                    [
                        {**_study(MASTERS), "qualification": "M.Com"},
                        _study(BACHELORS),
                    ]
                ),
                "u": str(me["id"]),
            },
        )
    details = (await _saved(client, me))["details"]
    assert details["institution"] == "Fergusson"
    edited = {**details, "passing_year": 2019, "starting_year": 2015}
    saved = await client.put(DETAILS, json={"details": edited}, headers=me["headers"])
    assert saved.status_code == 200, saved.text
    ends = [e["end_date"] for e in (await _saved(client, me))["professional"]["education"]]
    assert ends == ["", "2019"], "the old form edits the study it was showing"
    draft = (await client.get(DRAFT, headers=me["headers"])).json()
    draft["content"]["summary"] = "Ready."
    draft["content"]["education"] = (await _saved(client, me))["professional"]["education"]
    assert (await _put(client, me, draft)).status_code == 200
    details = await _push(client, me)
    assert (details["institution"], details["course"]) == ("Symbiosis", "M.Com")
    assert details["highest_qualification"] == "Post Graduation (Masters)"


def _study(entry: dict[str, Any]) -> dict[str, Any]:
    return StructuredResume.model_validate({"education": [entry]}).model_dump(mode="json")[
        "education"
    ][0]


async def test_check_your_details_asks_for_what_approving_would_empty(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me, _ = await _built(client, mint_token)
    assert (await _approve(client, me)).status_code == 200
    draft = (await client.get(DRAFT, headers=me["headers"])).json()
    draft["content"]["experience"] = [TITAN, LEFT]
    assert (await _put(client, me, draft)).status_code == 200
    asked = (await client.get(STATE, headers=me["headers"])).json()
    missing = {field["key"] for field in asked["missing_fields"]}
    assert {"annual_salary", "notice_period"} <= missing
    approved = (await _approve(client, me)).json()
    assert {field["key"] for field in approved["missing_fields"]} == missing
    assert (await _saved(client, me))["details"]["annual_salary"] is None


async def test_a_salary_given_after_approving_reaches_the_profile_when_approved_again(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me, _ = await _built(client, mint_token)
    assert (await _approve(client, me)).status_code == 200
    before = await _saved(client, me)
    draft = (await client.get(DRAFT, headers=me["headers"])).json()
    draft["records"]["jobs"][0]["annual_salary"] = 900_001
    # Only what stands beside the resume changed, so no resume is made.
    drawn = (await _put(client, me, draft, records=draft["records"])).json()
    assert (await _approve(client, me, expected_updated_at=drawn["updated_at"])).status_code == 200
    after = await _saved(client, me)
    assert after["details"]["annual_salary"] == 900_001
    assert after["resume_version_id"] == before["resume_version_id"]
