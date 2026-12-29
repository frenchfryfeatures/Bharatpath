"""What staff see of the new onboarding (A9, 2026-12-28): who approved a resume
and has not paid, how far each week's students got, and the student's page."""

from typing import Any

import pytest

from tests.integration.test_admin_console import ADMIN, _staff
from tests.integration.test_candidate_marketplace import _subscribe
from tests.integration.test_onboarding_approval import _approve
from tests.integration.test_resume_builder import BUILDER, LEADS, _fill, _find, _onboarded
from tests.integration.test_resume_builder import s3 as s3
from tests.integration.test_work_and_study_records import _built

pytestmark = pytest.mark.integration

WORK = {"job_title": "Cashier", "company": "Shop", "description": "Handled billing."}


async def _summary(client: Any, staff: Any) -> dict[str, int]:
    body: dict[str, int] = (await client.get(f"{LEADS}/summary", headers=staff["headers"])).json()
    return body


async def _journey(client: Any, staff: Any) -> dict[str, int]:
    body = (await client.get(f"{ADMIN}/analytics/people", headers=staff["headers"])).json()
    return {step["key"]: step["count"] for step in body["journey"]}


async def test_an_approved_resume_is_somebody_to_call_until_they_pay(
    client: Any, mint_token: Any, s3: Any
) -> None:
    staff = await _staff(mint_token)
    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me, experience=[WORK])
    assert await _find(client, LEADS, staff["headers"], str(me["id"]), stage="RESUME_READY") is None
    before = await _summary(client, staff)
    assert (await _approve(client, me)).status_code == 200
    # In the list nobody filters too: it is what the sales team opens.
    for query in ({"stage": "RESUME_READY"}, {}):
        row = await _find(client, LEADS, staff["headers"], str(me["id"]), **query)
        assert row is not None and row["stage"] == "RESUME_READY"
    after = await _summary(client, staff)
    assert after["resume_ready"] == before["resume_ready"] + 1
    assert after["signed_up"] == before["signed_up"] - 1
    await _subscribe(me["id"])
    row = await _find(client, LEADS, staff["headers"], str(me["id"]), stage="PAID")
    assert row is not None and row["stage"] == "PAID"
    assert (await _summary(client, staff))["resume_ready"] == before["resume_ready"]


async def test_a_download_still_says_so(client: Any, mint_token: Any, s3: Any) -> None:
    staff = await _staff(mint_token)
    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me, experience=[WORK])
    await client.post(f"{BUILDER}/download", headers=me["headers"])
    assert (await _approve(client, me)).status_code == 200
    row = await _find(client, LEADS, staff["headers"], str(me["id"]), stage="RESUME_DOWNLOADED")
    assert row is not None


async def test_the_weekly_table_counts_them(client: Any, mint_token: Any, s3: Any) -> None:
    staff = await _staff(mint_token)

    async def ready() -> tuple[int, int]:
        body = (
            await client.get(f"{ADMIN}/analytics/strips/leads", headers=staff["headers"])
        ).json()
        weeks = body["cohorts"]
        stages = ("signed_up", "resume_ready")
        found = [sum(week[stage] for week in weeks) for stage in stages]
        return found[0], found[1]

    before = await ready()
    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me, experience=[WORK])
    assert (await _approve(client, me)).status_code == 200
    assert await ready() == (before[0] + 1, before[1] + 1)


async def test_the_funnel_follows_the_new_order(client: Any, mint_token: Any, s3: Any) -> None:
    staff = await _staff(mint_token)
    start = await _journey(client, staff)
    order = ["signed_up", "resume_in", "approved", "paid", "profile_complete"]
    assert list(start)[: len(order)] == order

    def moved(now: dict[str, int]) -> list[int]:
        return [now[step] - start[step] for step in order]

    me = await _onboarded(client, mint_token, answers=False)
    assert moved(await _journey(client, staff)) == [1, 0, 0, 0, 0]
    await _fill(client, me, experience=[WORK])
    assert moved(await _journey(client, staff)) == [1, 1, 0, 0, 0]
    assert (await _approve(client, me)).status_code == 200
    assert moved(await _journey(client, staff)) == [1, 1, 1, 0, 0]


async def test_the_students_page_opens_whatever_else_they_saved(
    client: Any, mint_token: Any, s3: Any
) -> None:
    """Preferences, the work profile and the name check are kept beside the
    answers. The page read them as answers and was a 500."""
    staff = await _staff(mint_token)
    me = await _onboarded(client, mint_token)
    from tests.integration.test_onboarding_approval_cases import _sql

    await _sql(
        "UPDATE candidate_profiles SET career = career ||"
        ' \'{"work_profile": {}, "preferences": {}, "name_checks": 2, "later": 1}\'::jsonb'
        " WHERE user_id = :u",
        u=me["id"],
    )
    page = await client.get(f"{ADMIN}/candidates/{me['id']}/onboarding", headers=staff["headers"])
    assert page.status_code == 200, page.text
    career = page.json()["career"]
    assert career["details"]["phone"] and "name_checks" not in career and "later" not in career


async def _page(client: Any, staff: Any, me: Any) -> Any:
    page = await client.get(f"{ADMIN}/candidates/{me['id']}/onboarding", headers=staff["headers"])
    assert page.status_code == 200, page.text
    return page.json()


async def test_staff_are_given_the_private_answers_of_every_job_and_study(
    client: Any, mint_token: Any, s3: Any
) -> None:
    """Only the latest job's were on the page until 2026-12-29."""
    staff = await _staff(mint_token)
    me, draft = await _built(client, mint_token)
    # Nothing is approved, so there is no job to put them beside.
    assert (await _page(client, staff, me))["private_answers"] is None
    assert (await _approve(client, me)).status_code == 200
    page = await _page(client, staff, me)
    beside = page["private_answers"]
    work = [job["company"] for job in page["career"]["professional"]["experience"]]
    assert [job["company_name"] for job in beside["records"]["jobs"]] == [
        name for name in work if name in {each["company_name"] for each in draft["records"]["jobs"]}
    ]
    said = {job["company_name"]: job["annual_salary"] for job in draft["records"]["jobs"]}
    assert sorted(said.values()) == [212_345, 845_321]
    for job in beside["records"]["jobs"]:
        assert job["annual_salary"] == said[job["company_name"]]
    types = {study["institution"]: study["course_type"] for study in draft["records"]["education"]}
    assert len(set(types.values())) == 2
    for study in beside["records"]["education"]:
        assert study["course_type"] == types[study["institution"]]
    about = beside["records"]["jobs"][beside["about_job"]]
    assert about["company_name"] == page["career"]["details"]["company_name"]


async def test_a_salary_nothing_places_is_put_beside_no_job_on_the_staff_page(
    client: Any, mint_token: Any, s3: Any
) -> None:
    from tests.integration.test_onboarding_approval_cases import _sql

    staff = await _staff(mint_token)
    me = await _onboarded(client, mint_token)
    await _fill(
        client, me, experience=[{**WORK, "job_title": title} for title in ("Lead", "Clerk")]
    )
    assert (await _approve(client, me)).status_code == 200
    # A profile from before each job had its own answers.
    await _sql(
        "UPDATE candidate_profiles SET career = jsonb_set(career - 'records', '{details}',"
        ' (career->\'details\') || \'{"work_status": "EXPERIENCED", "company_name": "Shop",'
        ' "job_title": "", "employment_start": "2020-01", "currently_employed": "NO",'
        ' "annual_salary": 731234}\'::jsonb) WHERE user_id = :u',
        u=me["id"],
    )
    page = await _page(client, staff, me)
    beside = page["private_answers"]
    assert page["career"]["details"]["annual_salary"] == 731_234
    assert beside["about_job"] is None
    assert [job["annual_salary"] for job in beside["records"]["jobs"]] == [None, None]
