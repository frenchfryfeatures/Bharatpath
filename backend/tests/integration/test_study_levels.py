"""The highest study is known by its level and not by where it stands (2026-12-29)."""

import uuid
from typing import Any

import pytest

from app.modules.education_taxonomy.service import study_levels
from app.modules.resume import service as resume_service
from tests.conftest import _seed_url, sessions
from tests.fake_renderer import FakeRenderer
from tests.integration.test_admin_console import _staff
from tests.integration.test_education_prefill import ROWS, seed
from tests.integration.test_onboarding_approval import _approve, _saved
from tests.integration.test_resume_builder import BUILDER, DRAFT, _fill, _onboarded
from tests.integration.test_resume_builder import s3 as s3
from tests.integration.test_work_and_study_records import _put

pytestmark = pytest.mark.integration

BCOM = {"qualification": "B.Com", "institution": "Fergusson", "start_date": "2018"}
MCOM = {"qualification": "M.Com", "institution": "Symbiosis", "start_date": "2021"}


async def _levels(*names: str, chosen: list[str] | None = None) -> list[str]:
    async with sessions(_seed_url())() as session, session.begin():
        await seed(session, ROWS)
    async with sessions(_seed_url())() as session:
        return await study_levels(
            session, [{"qualification": name} for name in names], chosen or []
        )


async def test_a_level_is_read_from_the_words_of_the_resume() -> None:
    assert await _levels("B.Com", "Master of Commerce", "Ph.D in Physics", "HSC", "Wood work") == [
        "Graduation (Bachelors)",
        "Post Graduation (Masters)",
        "Doctorate / PhD",
        "12th Pass",
        "",
    ]


async def test_what_the_student_chose_from_the_list_wins() -> None:
    chosen = ["Post Graduation (Masters)", "", "Their own words"]
    assert await _levels("Fine arts", "B.Com", "B.Tech", chosen=chosen) == [
        "Post Graduation (Masters)",
        "Graduation (Bachelors)",
        "Graduation (Bachelors)",
    ]


async def test_an_mcom_added_above_a_bcom_with_no_records_is_the_highest(
    client: Any, mint_token: Any, s3: Any, fake_renderer: FakeRenderer
) -> None:
    async with sessions(_seed_url())() as session, session.begin():
        await seed(session, ROWS)
    me = await _onboarded(client, mint_token, answers=False)
    jobs = [
        {"company": "Old shop", "job_title": "Clerk", "start_date": "2015-01"},
        {"company": "Bank", "job_title": "Teller", "start_date": "2020-01", "is_current": True},
    ]
    draft = await _fill(client, me, education=[BCOM, MCOM], experience=jobs)
    approved = await _approve(client, me)
    assert approved.status_code == 200, approved.text
    details = (await _saved(client, me))["details"]
    assert details["institution"] == "Symbiosis"
    assert details["highest_qualification"] == "Post Graduation (Masters)"
    assert details["company_name"] == "Bank"

    def drawn() -> tuple[list[str], list[str]]:
        view = fake_renderer.last["view"]
        return (
            [row["institution"] for row in view["education"]],
            [row["company"] for row in view["experience"]],
        )

    in_order = (["Symbiosis", "Fergusson"], ["Bank", "Old shop"])
    assert drawn() == in_order
    # The draft keeps the order it was typed in, and every drawing is the same.
    stored = (await client.get(DRAFT, headers=me["headers"])).json()["content"]
    assert [row["institution"] for row in stored["education"]] == ["Fergusson", "Symbiosis"]
    assert stored["experience"] == draft["content"]["experience"]
    for draw in (
        client.post(
            BUILDER + "/preview",
            json={"template_key": "modern", "content": stored},
            headers=me["headers"],
        ),
        client.post(BUILDER + "/download", headers=me["headers"]),
    ):
        fake_renderer.calls.clear()
        response = await draw
        assert response.status_code == 200, response.text
        assert drawn() == in_order


async def _read_by_everyone(client: Any, mint_token: Any, me: Any) -> list[tuple[Any, list[str]]]:
    """The studies and their headings as staff, an employer and the student get them."""
    staff = await _staff(mint_token)
    vid = (await _saved(client, me))["resume_version_id"]
    base = f"/api/v1/admin/candidates/{me['id']}"
    resume = (await client.get(f"{base}/resume", headers=staff["headers"])).json()["latest"]
    onboarding = (await client.get(f"{base}/onboarding", headers=staff["headers"])).json()
    async with sessions(_seed_url())() as session:
        shared = await resume_service.discovery_resume(
            session, user_id=uuid.UUID(str(me["id"])), assessed_id=uuid.UUID(vid)
        ) or await resume_service.submitted_resume(
            session, user_id=uuid.UUID(str(me["id"])), resume_version_id=uuid.UUID(vid)
        )
    assert shared is not None
    employer = shared.model_dump(mode="json")
    own = (
        await client.get(f"/api/v1/candidate/resume/versions/{vid}", headers=me["headers"])
    ).json()
    return [
        (resume["structured_resume"]["education"], resume["study_levels"]),
        (onboarding["career"]["professional"]["education"], onboarding["study_levels"]),
        (employer["structured_resume"]["education"], employer["study_levels"]),
        (own["structured_resume"]["education"], own["study_levels"]),
    ]


async def test_a_bcom_under_an_mcom_reads_masters_then_bachelors(
    client: Any, mint_token: Any, s3: Any
) -> None:
    await _levels()
    me = await _onboarded(client, mint_token)
    await _fill(client, me, education=[BCOM, MCOM])
    assert (await _approve(client, me)).status_code == 200
    *others, (own, headings) = await _read_by_everyone(client, mint_token, me)
    for studies, levels in others:
        assert [study["qualification"] for study in studies] == ["M.Com", "B.Com"]
        assert levels == ["Master\u2019s degree", "Bachelor\u2019s degree"]
    # Their own stays as it is stored, because a point names an entry by its place.
    assert [study["qualification"] for study in own] == ["B.Com", "M.Com"]
    assert headings == ["Bachelor\u2019s degree", "Master\u2019s degree"]


async def test_a_level_only_the_private_record_knows_is_not_sent(
    client: Any, mint_token: Any, s3: Any
) -> None:
    await _levels()
    me = await _onboarded(client, mint_token)
    own_words = {"qualification": "Wood work", "institution": "Symbiosis"}
    record = {"institution": "Symbiosis", "highest_qualification": "Doctorate / PhD"}
    await _fill(client, me, education=[own_words])
    draft = (await client.get(DRAFT, headers=me["headers"])).json()
    said = {"jobs": [], "education": [record]}
    assert (await _put(client, me, draft, records=said)).status_code == 200
    assert (await _approve(client, me)).status_code == 200
    for _, levels in await _read_by_everyone(client, mint_token, me):
        assert levels == [""]
