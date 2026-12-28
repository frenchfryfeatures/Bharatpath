"""The highest study is known by its level and not by where it stands (2026-12-29)."""

from typing import Any

import pytest

from app.modules.education_taxonomy.service import study_levels
from tests.conftest import _seed_url, sessions
from tests.fake_renderer import FakeRenderer
from tests.integration.test_education_prefill import ROWS, seed
from tests.integration.test_onboarding_approval import _approve, _saved
from tests.integration.test_resume_builder import BUILDER, DRAFT, _fill, _onboarded
from tests.integration.test_resume_builder import s3 as s3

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
