"""Students approve the document they reviewed. Only active access permits confirmation."""

from typing import Any

import pytest
from sqlalchemy import text

from app.modules.candidate.career import CareerDetails
from app.modules.education_taxonomy.service import match_education
from app.modules.resume_builder import rendering
from tests.conftest import _seed_url, sessions
from tests.integration.test_candidate_marketplace import _candidate, _subscribe
from tests.integration.test_draft_source import _open
from tests.integration.test_education_prefill import ROWS, seed
from tests.integration.test_resume_builder import (
    BUILDER,
    DETAILS,
    DRAFT,
    _fill,
    _onboarded,
    _parsed,
    _read_version,
)
from tests.integration.test_resume_builder import s3 as s3
from tests.integration.test_resume_history import _file
from tests.integration.test_student_onboarding import STATE, _state

pytestmark = pytest.mark.integration
APPROVE = STATE + "/approve"
FINISH = STATE + "/finish"


async def _upload(me: Any, doc: dict[str, Any] | None) -> tuple[str, str]:
    fid = await _file(me["id"], name="original.pdf", minutes_ago=1)
    vid = await _read_version(me["id"], document=doc)
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text("UPDATE resume_versions SET resume_file_id=:f,source='UPLOAD' WHERE id=:v"),
            {"v": vid, "f": fid},
        )
    return vid, fid


async def _approve(client: Any, me: Any, **fields: Any) -> Any:
    return await client.post(APPROVE, headers=me["headers"], json={"details": {}, **fields})


async def _saved(client: Any, me: Any) -> Any:
    return (await client.get(DETAILS, headers=me["headers"])).json()


async def test_original_bytes_even_without_renderer_then_edit_restore_and_replace(
    client: Any, mint_token: Any, s3: Any, monkeypatch: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    vid, fid = await _upload(
        me,
        {
            "location": "Delhi",
            "skills": ["Python"],
            "experience": [{"company": "First", "job_title": "Tester", "is_current": True}],
            "education": [{"institution": "School A"}],
        },
    )
    key = f"resumes/{me['id']}/{fid}"
    s3.objects[key] = b"%PDF-original"
    draft = (await _open(client, me, vid)).json()["draft"]
    with monkeypatch.context() as patch:
        patch.setattr(rendering, "pdf", lambda *args, **kwargs: pytest.fail("must keep the file"))
        result = await _approve(client, me, expected_updated_at=draft["updated_at"])
        assert result.status_code == 200 and result.json()["next_step"] == "PAYMENT"
        assert result.json()["profile_percent"] < 100
        assert (await _saved(client, me))["resume_version_id"] == vid
        assert s3.objects == {key: b"%PDF-original"}
    edited = await _fill(client, me, location="Mumbai")
    stale = await _approve(client, me, expected_updated_at=draft["updated_at"])
    assert stale.status_code == 409
    for _ in range(2):
        approved = await _approve(client, me, expected_updated_at=edited["updated_at"])
        assert approved.status_code == 200
        saved = await _saved(client, me)
        assert saved["details"]["current_city"] == "Mumbai"
        assert (await _parsed(saved["resume_version_id"]))[0] == "BUILDER"
    assert len(s3.objects) == 2
    assert (await _open(client, me, vid, replace=True)).status_code == 200
    assert (await _approve(client, me)).status_code == 200
    restored = await _saved(client, me)
    assert restored["resume_version_id"] not in (vid, saved["resume_version_id"])
    assert restored["resume_file_id"] == fid
    assert restored["details"]["current_city"] == "Delhi"
    second, other_file = await _upload(me, None)
    assert (await _approve(client, me, resume_version_id=second)).status_code == 200
    now = await _saved(client, me)
    assert now["resume_file_id"] == other_file
    for field in ("company_name", "institution", "key_skills", "current_city", "job_title"):
        assert not now["details"][field]
    after = (await client.get(DRAFT, headers=me["headers"])).json()["content"]
    assert "First" not in str(after) and "School A" not in str(after)
    await _state(client, me, "PAYMENT", "SAVED")


async def test_a_project_alone_can_be_saved_from_the_builder_too(
    client: Any, mint_token: Any, s3: Any
) -> None:
    """One minimum in both places since 2026-12-29."""
    me = await _onboarded(client, mint_token, answers=False)
    version = await _read_version(me["id"], document={"projects": [{"name": "Community map"}]})
    assert (await _open(client, me, version)).json()["readable"]
    pushed = await client.post(BUILDER + "/push", headers=me["headers"])
    assert pushed.status_code in (200, 201), pushed.text


@pytest.mark.parametrize(
    "doc",
    [
        {"projects": [{"name": "Community map"}]},
        {"experience": [{"job_title": "Intern", "employment_type": "Internship"}]},
        {"experience": [{"job_title": "Analyst"}]},
        {"skills": ["SQL"]},
        {"education": [{"institution": "ABC"}]},
    ],
)
async def test_new_pdf_minimum_and_finish_after_profile_edit(
    client: Any, mint_token: Any, s3: Any, doc: dict[str, Any]
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    version = await _read_version(me["id"], document=doc)
    assert (await _open(client, me, version)).json()["readable"]
    approved = await _approve(client, me)
    assert approved.status_code == 200
    old = await _saved(client, me)
    assert old["resume_file_id"] and (await _parsed(old["resume_version_id"]))[0] == "BUILDER"
    assert (await client.post(FINISH, headers=me["headers"])).status_code == 402
    assert (await _parsed(old["resume_version_id"]))[2] is None
    change = await client.put(
        "/api/v1/candidate/profile/location", headers=me["headers"], json={"city": "Pune"}
    )
    assert change.status_code == 200
    new = await _saved(client, me)
    vid = new["resume_version_id"]
    assert vid != old["resume_version_id"]
    await _state(client, me, "PAYMENT", "SAVED")
    await _subscribe(me["id"])
    assert (await _state(client, me, "HOME", "SAVED"))["score_due"]
    for _ in range(2):
        done = await client.post(FINISH, headers=me["headers"])
        assert done.status_code == 200 and not done.json()["score_due"]
    assert (await _parsed(vid))[2] and (await _parsed(old["resume_version_id"]))[2] is None
    async with sessions(_seed_url())() as session:
        assert (
            await session.scalar(
                text(
                    "SELECT count(*) FROM resume_versions"
                    " WHERE user_id=:u AND confirmed_at IS NOT NULL"
                ),
                {"u": me["id"]},
            )
        ) == 1


async def test_no_empty_pdf_and_no_other_students_file(client: Any, mint_token: Any) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me)
    empty = await _approve(client, me)
    assert empty.status_code == 422 and empty.json()["code"] == "resume_details_missing"
    other = await _onboarded(client, mint_token, answers=False)
    vid, _ = await _upload(other, None)
    assert (await _approve(client, me, resume_version_id=vid)).status_code == 404
    await _state(client, me, "RESUME", "NONE")


@pytest.mark.parametrize("end", ["2024-01", "2023-01"])
async def test_review_survives_unusable_details_and_a_conflicting_city(
    client: Any, mint_token: Any, s3: Any, end: str
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    vid, _ = await _upload(
        me,
        {
            "full_name": "Priya 123",
            "contacts": {"phone": "+919876543210 +919876543211"},
            "experience": [{"company": "Acme", "start_date": "2024-01", "end_date": end}],
            "education": [{"institution": "College", "start_date": "2010", "end_date": "2019"}],
            "skills": ["x" * 90] + [f"Skill {i}" for i in range(120)],
        },
    )
    assert (await _open(client, me, vid)).status_code == 200
    await _fill(client, me, location="Mumbai")
    changed = await client.put(
        "/api/v1/candidate/profile/location", headers=me["headers"], json={"city": "Delhi"}
    )
    assert changed.status_code == 200
    res = await _approve(client, me, details={"phone": "+919876543212", "course_type": "FULL_TIME"})
    assert res.status_code == 200
    saved = await _saved(client, me)
    d = saved["details"]
    assert d["current_city"] == "Mumbai" and d["phone"] == "+919876543212"
    assert d["course_type"] == "FULL_TIME" and not d["passing_year"]
    # A job may end in the month it began (2026-12-29), and never before it.
    assert d["employment_end"] == ("2024-01" if end == "2024-01" else "")
    assert len(d["key_skills"]) == 100 and d["key_skills"][0] == "Skill 0"
    assert not saved["draft_conflicts"]
    assert (await client.get("/api/v1/candidate/profile", headers=me["headers"])).json()[
        "full_name"
    ] == "Priya Sharma"


async def test_unnamed_account_and_finish_for_member_without_approval(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _candidate(mint_token, scored=False, subscribed=False)
    await _fill(client, me, full_name="", skills=["SQL"])
    assert (await _approve(client, me)).status_code == 422
    await _fill(client, me, full_name="Priya Sharma")
    await _subscribe(me["id"])
    assert (await client.post(FINISH, headers=me["headers"])).status_code == 200
    assert not (await _saved(client, me))["resume_version_id"]
    approved = await _approve(client, me, details={"phone": "+919876543212"})
    assert approved.status_code == 200 and not approved.json()["score_due"]
    saved = await _saved(client, me)
    assert (await _parsed(saved["resume_version_id"]))[2]
    assert saved["details"]["phone"] == "+919876543212"
    assert "full_name" not in {x["key"] for x in approved.json()["missing_fields"]}


async def test_first_approval_keeps_previously_completed_answers(
    client: Any, mint_token: Any
) -> None:
    me = await _onboarded(client, mint_token)
    vid, _ = await _upload(
        me,
        {
            "experience": [{"company": "Reliance Retail"}],
            "education": [{"institution": "Fergusson College"}],
        },
    )
    assert (await _open(client, me, vid)).status_code == 200
    result = await _approve(client, me)
    assert result.status_code == 200
    assert result.json()["profile_percent"] == 100 and not result.json()["missing_fields"]
    saved = await _saved(client, me)
    assert saved["details"]["job_title"] == "Data Analyst"
    assert saved["details"]["starting_year"] == 2018


async def test_pasted_text_becomes_a_pdf_and_a_later_save_needs_no_second_check(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    pasted = await _read_version(me["id"], document={"skills": ["SQL"]})
    assert (await _open(client, me, pasted)).json()["readable"]
    assert (await _approve(client, me)).status_code == 200
    first = await _saved(client, me)
    assert first["resume_file_id"] and len(s3.objects) == 1
    # They go on editing in the builder before they pay, and save it there.
    await _fill(client, me, full_name="Priya Sharma", skills=["SQL", "Python"])
    await _state(client, me, "REVIEW", "SAVED")
    assert (await client.post(BUILDER + "/push", headers=me["headers"])).status_code == 200
    second = await _saved(client, me)
    assert second["resume_version_id"] != first["resume_version_id"]
    await _state(client, me, "PAYMENT", "SAVED")
    await _subscribe(me["id"])
    assert (await client.post(FINISH, headers=me["headers"])).status_code == 200
    assert (await _parsed(second["resume_version_id"]))[2]
    assert (await _parsed(first["resume_version_id"]))[2] is None


async def test_nothing_is_saved_when_the_pdf_cannot_be_drawn(
    client: Any, mint_token: Any, s3: Any, monkeypatch: Any
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me, skills=["SQL"], location="Pune")

    async def down(*args: Any, **kwargs: Any) -> bytes:
        raise rendering.ResumeRendererUnavailableError()

    with monkeypatch.context() as patch:
        patch.setattr(rendering, "pdf", down)
        assert (await _approve(client, me)).status_code == 503
    saved = await _saved(client, me)
    assert not saved["resume_version_id"] and not saved["details"]["current_city"]
    assert not s3.objects
    assert (await _approve(client, me)).json()["next_step"] == "PAYMENT"


@pytest.mark.parametrize("status", ["FRESHER", "EXPERIENCED"])
async def test_the_student_says_whether_a_placement_was_work(
    client: Any, mint_token: Any, s3: Any, status: str
) -> None:
    me = await _onboarded(client, mint_token, answers=False)
    vid, _ = await _upload(
        me,
        {"experience": [{"company": "Acme", "job_title": "Intern", "start_date": "2024-01"}]},
    )
    assert (await _open(client, me, vid)).status_code == 200
    details = {"work_status": status, "gender": "FEMALE", "job_title": "Not from here"}
    assert (await _approve(client, me, details=details)).status_code == 200
    saved = (await _saved(client, me))["details"]
    assert saved["work_status"] == status and saved["gender"] == "FEMALE"
    assert saved["company_name"] == ("Acme" if status == "EXPERIENCED" else "")
    assert saved["job_title"] == ("Intern" if status == "EXPERIENCED" else "")


async def test_degree_chips_against_the_catalogue() -> None:
    chips = (
        "B.Tech / B.E.",
        "B.Sc",
        "B.Com",
        "BCA",
        "BBA",
        "B.A.",
        "M.Tech",
        "MBA",
        "MCA",
        "M.Sc",
        "PhD",
        "Diploma",
        "12th",
    )
    async with sessions(_seed_url())() as session, session.begin():
        await seed(session, ROWS)
    async with sessions(_seed_url())() as session:
        for degree in chips:
            answer = await match_education(session, CareerDetails(highest_qualification=degree))
            assert answer.highest_qualification_id, degree
        other = await match_education(session, CareerDetails(highest_qualification="Other"))
        assert not other.highest_qualification_id
