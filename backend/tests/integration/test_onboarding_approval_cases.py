"""Ways through "Check your details" that an independent review found broken
(2026-12-28): each once left somebody stuck, unscored or with answers they
never gave."""

from typing import Any

import pytest
from sqlalchemy import text

from tests.conftest import _seed_url, sessions
from tests.integration.test_candidate_marketplace import _subscribe
from tests.integration.test_draft_source import _open
from tests.integration.test_onboarding_approval import FINISH, _approve, _saved, _upload
from tests.integration.test_resume_builder import (
    BUILDER,
    DETAILS,
    DRAFT,
    VERSIONS,
    _fill,
    _onboarded,
    _parsed,
)
from tests.integration.test_resume_builder import s3 as s3
from tests.integration.test_student_onboarding import STATE, _state

pytestmark = pytest.mark.integration

JOB = {
    "company": "Infosys",
    "job_title": "Engineer",
    "start_date": "2022-01",
    "end_date": "2023-12",
}
PLACEMENT = {
    "company": "Acme",
    "job_title": "Intern",
    "employment_type": "Internship",
    "start_date": "2024-01",
    "end_date": "2024-06",
}


async def _sql(statement: str, **values: Any) -> None:
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(text(statement), values)


async def _confirmed(user_id: Any) -> list[str]:
    async with sessions(_seed_url())() as session:
        rows = await session.scalars(
            text("SELECT id FROM resume_versions WHERE user_id=:u AND confirmed_at IS NOT NULL"),
            {"u": user_id},
        )
        return [str(row) for row in rows]


async def _use(client: Any, me: Any, doc: dict[str, Any] | None, **details: Any) -> Any:
    """Upload, open and approve, as the screens do."""
    vid, _ = await _upload(me, doc)
    if doc is None:
        result = await _approve(client, me, resume_version_id=vid, details=details)
    else:
        assert (await _open(client, me, vid, replace=True)).json()["readable"]
        result = await _approve(client, me, details=details)
    assert result.status_code == 200, result.text
    return result.json()


async def _details(client: Any, me: Any) -> dict[str, Any]:
    found: dict[str, Any] = (await _saved(client, me))["details"]
    return found


# --- nobody is stuck, and nobody pays without a score -----------------------
async def test_a_resume_built_before_profiles_kept_one_reaches_payment(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me, skills=["SQL"], location="Pune")
    assert (await client.post(BUILDER + "/push", headers=me["headers"])).status_code == 200
    vid = (await _saved(client, me))["resume_version_id"]
    # The row as the code before 2026-12-16 left it.
    await _sql(
        "UPDATE candidate_profiles SET primary_resume_id=NULL, career="
        " jsonb_set(career - 'professional' - 'publication', '{details,key_skills}', '[]')"
        " WHERE user_id=:u",
        u=me["id"],
    )
    for _ in range(2):
        assert (await _approve(client, me)).json()["next_step"] == "PAYMENT"
    saved = await _saved(client, me)
    assert saved["resume_version_id"] == vid and saved["details"]["key_skills"] == ["SQL"]


@pytest.mark.parametrize("readable", [True, False])
@pytest.mark.parametrize("again", [True, False])
async def test_reading_the_approved_file_again_never_costs_the_score(
    client: Any, mint_token: Any, s3: Any, readable: bool, again: bool
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    vid, fid = await _upload(me, {"experience": [JOB]} if readable else None)
    words = f"Engineer at Infosys for two years. {vid}"
    await _sql(
        "UPDATE resume_versions SET parsed = jsonb_set(parsed, '{raw_text}', to_jsonb(CAST(:t AS"
        " text))) WHERE id=:v",
        t=words,
        v=vid,
    )
    fields = {} if readable else {"resume_version_id": vid}
    if readable:
        assert (await _open(client, me, vid)).json()["readable"]
    assert (await _approve(client, me, **fields)).status_code == 200
    # "Read it again" sends the same words back.
    read = await client.post(f"{VERSIONS}/{vid}/edit", headers=me["headers"], json={"text": words})
    assert read.status_code == 201, read.text
    if again:
        for _ in range(2):
            answer = await _approve(client, me, **fields)
            assert answer.status_code == 200 and answer.json()["next_step"] == "PAYMENT"
    await _subscribe(me["id"])
    for _ in range(2):
        done = await client.post(FINISH, headers=me["headers"])
        assert done.status_code == 200 and not done.json()["score_due"], done.text
    saved = await _saved(client, me)
    assert await _confirmed(me["id"]) == [saved["resume_version_id"]]
    assert saved["resume_file_id"] == fid


@pytest.mark.parametrize("draft", ["none", "same", "edited"])
async def test_an_upload_saved_before_this_release_keeps_its_file(
    client: Any, mint_token: Any, s3: Any, draft: str
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    if draft != "none":
        await _fill(client, me)
    vid, fid = await _upload(me, {"experience": [JOB], "skills": ["SQL"]})
    save = await client.post(f"/api/v1/candidate/profile/resume/{vid}/save", headers=me["headers"])
    assert save.status_code == 200, save.text
    if draft == "edited":
        await _fill(client, me, location="Mumbai")
    state = await _state(client, me, "REVIEW", "WAITING")
    # With no draft to show, the screen is told which resume to open.
    assert state["review_version_id"] == (vid if draft == "none" else None)
    assert (await _approve(client, me)).json()["next_step"] == "PAYMENT"
    kept = (await _saved(client, me))["resume_file_id"] == fid
    assert kept is (draft != "edited")


async def test_what_was_hidden_in_the_builder_is_shown_again(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    first = (await client.get(DRAFT, headers=me["headers"])).json()
    hidden = {"hidden_sections": ["experience", "skills"], "hidden_projects": ["Map"]}
    saved = await client.put(
        DRAFT,
        headers=me["headers"],
        json={
            "template_key": "modern",
            "content": {**first["content"], "skills": ["Excel"]},
            "style": {**first["style"], **hidden},
        },
    )
    assert saved.status_code == 200, saved.text
    # Skills are on the screen, so they are enough.
    assert (await _approve(client, me)).status_code == 200
    vid, _ = await _upload(me, {"experience": [JOB], "projects": [{"name": "Map"}]})
    assert (await _open(client, me, vid, replace=True)).json()["readable"]
    await _fill(client, me, location="Mumbai")
    assert (await _approve(client, me)).status_code == 200
    source, parsed, _ = await _parsed((await _saved(client, me))["resume_version_id"])
    data = parsed["structured_resume"]["data"]
    assert source == "BUILDER"
    assert data["experience"][0]["company"] == "Infosys" and data["projects"][0]["name"] == "Map"


@pytest.mark.parametrize(
    "row",
    [
        {"projects": [{"url": "https://github.com/a/b"}]},
        {"projects": [{"start_date": "2024-01"}]},
        {"experience": [{"start_date": "2024-01", "location": "Pune"}]},
        {"education": [{"end_date": "2024", "grade": "8.1"}]},
    ],
)
async def test_a_row_that_says_nothing_is_not_enough(
    client: Any, mint_token: Any, row: dict[str, Any]
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me, **row)
    refused = await _approve(client, me)
    assert refused.status_code == 422 and refused.json()["code"] == "resume_details_missing"


async def test_the_same_file_twice_is_one_resume(client: Any, mint_token: Any) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    first, fid = await _upload(me, None)
    second, _ = await _upload(me, None)
    for vid in (first, second):
        assert (await _approve(client, me, resume_version_id=vid)).status_code == 200
    seen = set()
    for _ in range(3):
        assert (await _approve(client, me, resume_version_id=first)).status_code == 200
        saved = await _saved(client, me)
        assert saved["resume_file_id"] == fid
        seen.add(saved["resume_version_id"])
    assert len(seen) == 1


async def test_a_profile_edit_does_not_bring_back_the_draft_beside_a_kept_file(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me, skills=["Typed by hand"])
    vid, fid = await _upload(me, None)
    assert (await _approve(client, me, resume_version_id=vid)).status_code == 200
    moved = await client.put(
        "/api/v1/candidate/profile/location", headers=me["headers"], json={"city": "Pune"}
    )
    assert moved.status_code == 200
    await _state(client, me, "PAYMENT", "SAVED")
    assert (await _saved(client, me))["resume_file_id"] == fid


async def test_a_file_that_finishes_reading_late_is_still_offered(
    client: Any, mint_token: Any
) -> None:
    from app.modules.resume import repository

    me = await _onboarded(client, mint_token, answers=False)
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(text("SELECT now()"))  # the reading starts
        await _fill(client, me, skills=["Typed while waiting"])
        version = await repository.create_version(
            session,
            user_id=me["id"],
            source="UPLOAD",
            parsed={"raw_text": "A CV."},
            read_just_now=True,
        )
        vid = str(version.id)
        assert version.created_at is not None
    assert (await _state(client, me, "REVIEW", "WAITING"))["review_version_id"] == vid


async def test_an_entry_left_empty_stays_in_the_draft_and_off_the_resume(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    vid, fid = await _upload(me, {"experience": [PLACEMENT], "education": [{"institution": "ABC"}]})
    draft = (await _open(client, me, vid)).json()["draft"]
    before = await _state(client, me, "REVIEW", "WAITING")
    empty = {
        "experience": [{}, *draft["content"]["experience"], {"employment_type": "Internship"}],
        "education": [{}, *draft["content"]["education"]],
        "projects": [{}],
    }

    async def kept() -> list[int]:
        now = (await client.get(DRAFT, headers=me["headers"])).json()["content"]
        return [len(now[key]) for key in ("experience", "education", "projects")]

    await _fill(client, me, **empty)
    after = await _state(client, me, "REVIEW", "WAITING")
    assert after["missing_fields"] == before["missing_fields"], "an empty job is not a job"
    assert (await _approve(client, me)).status_code == 200
    saved = await _saved(client, me)
    assert (saved["resume_version_id"], saved["resume_file_id"]) == (vid, fid), "still their file"
    assert saved["details"]["institution"] == "ABC"
    assert await kept() == [3, 2, 1]
    await _state(client, me, "PAYMENT", "SAVED")

    await _fill(client, me, location="Mumbai")
    assert (await _approve(client, me)).status_code == 200
    saved = await _saved(client, me)
    source, parsed, _ = await _parsed(saved["resume_version_id"])
    data = parsed["structured_resume"]["data"]
    assert source == "BUILDER" and data["projects"] == []
    assert [row["company"] for row in data["experience"]] == ["Acme"]
    assert [row["company"] for row in saved["professional"]["experience"]] == ["Acme"]
    assert len(parsed["experience"]) == len(data["education"]) == 1
    assert await kept() == [3, 2, 1]

    # The profile changes the placement. An empty entry is nothing to choose between.
    details = {**saved["details"], "institution": "ABC College"}
    changed = await client.put(
        DETAILS, headers=me["headers"], json={"details": details, "complete": False}
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["draft_conflicts"] == []


# --- fresher or working -------------------------------------------------------
@pytest.mark.parametrize("jobs", [[JOB], [PLACEMENT]])
@pytest.mark.parametrize("typed", ["", "EXPERIENCED"])
async def test_a_fresher_is_believed_over_dated_work(
    client: Any, mint_token: Any, jobs: list[Any], typed: str
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    if typed:
        saved = await client.put(
            DETAILS, headers=me["headers"], json={"details": {"work_status": typed}}
        )
        assert saved.status_code == 200, saved.text
    state = await _use(client, me, {"experience": jobs}, work_status="FRESHER")
    assert state["next_step"] == "PAYMENT"
    details = await _details(client, me)
    assert details["work_status"] == "FRESHER" and not details["company_name"]
    assert details["experience_years"] == details["experience_months"] == 0


async def test_the_wrong_file_first_leaves_nothing_about_work(client: Any, mint_token: Any) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    await _use(client, me, {"experience": [JOB]})
    assert (await _details(client, me))["work_status"] == "EXPERIENCED"
    await _use(client, me, {"experience": [PLACEMENT]})
    details = await _details(client, me)
    assert details["work_status"] == "FRESHER" and not details["company_name"]
    assert details["experience_years"] == details["experience_months"] == 0


async def test_notice_is_asked_for_and_never_made_up(client: Any, mint_token: Any) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    fresher = await client.put(
        DETAILS, headers=me["headers"], json={"details": {"work_status": "FRESHER"}}
    )
    assert fresher.json()["details"]["notice_period"] == "IMMEDIATE"
    now = {**JOB, "end_date": "", "is_current": True}
    state = await _use(client, me, {"experience": [now]})
    assert not (await _details(client, me))["notice_period"]
    assert "notice_period" in {field["key"] for field in state["missing_fields"]}
    # Their own answer stays, whatever keys that are not used say.
    for sent in ({"notice_period": "60_DAYS"}, {"currently_employed": "NO"}):
        assert (await _approve(client, me, details=sent)).status_code == 200
        assert (await _details(client, me))["notice_period"] == "60_DAYS"


# --- typed answers ------------------------------------------------------------
TYPED = (
    "current_city",
    "company_name",
    "job_title",
    "employment_start",
    "currently_employed",
    "notice_period",
    "annual_salary",
    "institution",
    "starting_year",
    "passing_year",
    "highest_qualification",
    "course",
    "experience_years",
    "key_skills",
)


async def test_files_we_cannot_read_never_cost_typed_answers(client: Any, mint_token: Any) -> None:
    me = await _onboarded(client, mint_token)
    before = await _details(client, me)
    for _ in range(2):
        await _use(client, me, None)
    after = await _details(client, me)
    assert {key: after[key] for key in TYPED} == {key: before[key] for key in TYPED}
    # Nothing came from a resume, so a readable one is completed from them too.
    vid, _ = await _upload(me, {"experience": [{"company": before["company_name"]}]})
    state = (await client.get(STATE, headers=me["headers"])).json()
    assert state["review_version_id"] == vid and state["profile_percent"] == 100
    await _open(client, me, vid, replace=True)
    assert (await _approve(client, me)).json()["profile_percent"] == 100


async def test_a_quick_build_stays_on_the_profile_beside_an_unread_file(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me, skills=["SQL"], experience=[JOB], location="Pune")
    assert (await _approve(client, me)).status_code == 200
    await _use(client, me, None)
    details = await _details(client, me)
    assert details["company_name"] == "Infosys" and details["key_skills"] == ["SQL"]


async def test_an_unread_file_takes_the_earlier_files_facts_and_no_more(
    client: Any, mint_token: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    now = {**JOB, "end_date": "", "is_current": True}
    await _use(
        client,
        me,
        {"experience": [now], "education": [{"institution": "College A"}], "skills": ["SQL"]},
        annual_salary=500000,
        notice_period="60_DAYS",
        gender="FEMALE",
    )
    await _use(client, me, None)
    details = await _details(client, me)
    for key in ("company_name", "job_title", "institution", "key_skills", "employment_start"):
        assert not details[key], key
    assert details["work_status"] == "EXPERIENCED" and details["currently_employed"] == "YES"
    assert details["annual_salary"] == 500000 and details["notice_period"] == "60_DAYS"
    assert details["gender"] == "FEMALE"


async def test_what_they_clear_on_a_second_check_is_cleared(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    school = {"institution": "College A", "start_date": "2018", "end_date": "2021"}
    await _use(client, me, {"experience": [JOB], "education": [school]})
    blank = {"job_title": "", "start_date": "", "end_date": ""}
    await _fill(
        client,
        me,
        experience=[{**JOB, **blank}],
        education=[{"institution": "College A"}],
    )
    assert (await _approve(client, me)).status_code == 200
    details = await _details(client, me)
    assert details["company_name"] == "Infosys" and details["institution"] == "College A"
    for key in ("job_title", "employment_start", "starting_year", "passing_year"):
        assert not details[key], key


@pytest.mark.parametrize("qualification", ["Vaidya Visharad", ""])
async def test_a_typed_course_is_kept_when_we_have_no_match(
    client: Any, mint_token: Any, qualification: str
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    school = {"institution": "Gurukul", "qualification": qualification}
    state = await _use(client, me, {"education": [school]}, course="Zzyzx Shastra")
    details = await _details(client, me)
    assert details["course"] == "Zzyzx Shastra"
    assert details["highest_qualification"] == qualification
    assert "course" not in {field["key"] for field in state["missing_fields"]}


async def test_the_check_screen_asks_only_for_what_is_missing_after_it(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _onboarded(client, mint_token)
    typed = await _details(client, me)
    doc = {
        "experience": [{"company": typed["company_name"]}],
        "education": [{"institution": typed["institution"]}],
    }
    vid, _ = await _upload(me, doc)
    asked = (await client.get(STATE, headers=me["headers"])).json()
    assert asked["profile_percent"] == 100 and not asked["missing_fields"]
    draft = (await _open(client, me, vid)).json()["draft"]["content"]
    assert (await client.get(STATE, headers=me["headers"])).json()["profile_percent"] == 100
    assert (await _approve(client, me)).json()["profile_percent"] == 100
    # A later save in the builder changes what changed, and nothing beside it.
    draft["education"][0]["grade"] = "8.4"
    draft["experience"][0]["description"] = "Looked after the store reports."
    draft["contacts"]["phone"] = typed["phone"]
    await _fill(client, me, **draft)
    assert (await client.post(BUILDER + "/push", headers=me["headers"])).status_code == 200
    after = await _details(client, me)
    assert {key: after[key] for key in TYPED} == {key: typed[key] for key in TYPED}


async def test_job_preferences_said_first_survive_the_resume(
    client: Any, mint_token: Any, s3: Any
) -> None:
    """They are open before there is a profile (2026-12-29)."""
    me = await _onboarded(client, mint_token, answers=False)
    said = {
        "work_modes": ["HYBRID"],
        "preferred_locations": ["Nagpur"],
        "preferred_salary": 600000,
    }
    url = DETAILS.replace("/details", "/preferences")
    assert (await client.put(url, json=said, headers=me["headers"])).status_code == 200
    await _use(client, me, {"experience": [JOB]})
    kept = (await client.get(url, headers=me["headers"])).json()
    assert {key: kept[key] for key in said} == said
