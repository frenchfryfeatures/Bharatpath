"""What a student types under "Others" on any of their jobs and studies
(2026-12-29): never refused on the way to a resume, and reviewed by staff."""

import uuid
from typing import Any

import pytest

from app.modules.candidate import career_service
from app.modules.candidate.career import CareerDetails
from app.modules.candidate.records import CareerRecords, JobRecord
from tests.conftest import _seed_url, sessions
from tests.integration.test_admin_console import _staff
from tests.integration.test_career_lists import _lists, _ok
from tests.integration.test_onboarding_approval import _approve, _saved
from tests.integration.test_onboarding_approval_cases import _sql
from tests.integration.test_resume_builder import s3 as s3
from tests.integration.test_work_and_study_records import _built, _put

pytestmark = pytest.mark.integration
JOBS, STUDIES = "/api/v1/admin/taxonomy", "/api/v1/admin/education-taxonomy"


async def _add(client: Any, staff: Any, where: str, level: str, **extra: Any) -> Any:
    name = {"name": f"Listed {uuid.uuid4().hex}", **extra}
    added = await client.post(f"{where}/{level}", headers=staff["headers"], json=name)
    assert added.status_code == 201, added.text
    return added.json()


async def _approve_text(client: Any, staff: Any, where: str, typed: str) -> str:
    found = await client.get(f"{where}/others", params={"q": typed}, headers=staff["headers"])
    assert found.status_code == 200, found.text
    (row,) = found.json()["items"]
    done = await client.post(
        f"{where}/others/{row['id']}/resolve",
        headers=staff["headers"],
        json={"action": "approve", "version": row["version"]},
    )
    assert done.status_code == 200, done.text
    return str(done.json()["option_id"])


async def test_typing_an_option_that_is_in_the_list_takes_the_option_and_approves(
    client: Any, mint_token: Any, s3: Any
) -> None:
    staff = await _staff(mint_token)
    listed = await _add(client, staff, JOBS, "industry")
    me, draft = await _built(client, mint_token)
    said = draft["records"]
    for job in said["jobs"]:
        job |= {"industry": listed["name"], "taxonomy_others": {"industry": listed["name"]}}
    assert (await _put(client, me, draft, records=said)).status_code == 200
    assert (await _approve(client, me)).status_code == 200
    details = (await _saved(client, me))["details"]
    assert (details["industry_id"], details["taxonomy_others"]) == (listed["id"], {})
    jobs = (await _lists(client, me))["records"]["jobs"]
    assert [job["industry_id"] for job in jobs] == [listed["id"]] * 2


async def test_an_others_on_a_second_job_reaches_staff_review_and_is_corrected_after(
    client: Any, mint_token: Any, s3: Any
) -> None:
    staff = await _staff(mint_token)
    department = await _add(client, staff, JOBS, "department")
    level = await _add(client, staff, STUDIES, "qualification", level_rank=8)
    me, _ = await _built(client, mint_token)
    assert (await _approve(client, me)).status_code == 200
    lists = await _lists(client, me)
    category, course = f"Own words {uuid.uuid4().hex}", f"Own course {uuid.uuid4().hex}"
    lists["records"]["jobs"][1] |= {
        "department": department["name"],
        "department_id": department["id"],
        "role_category": category,
        "taxonomy_others": {"role_category": category},
    }
    lists["records"]["education"][1] |= {
        "highest_qualification": level["name"],
        "highest_qualification_id": level["id"],
        "course": course,
        "education_others": {"course": course},
    }
    before = (await _ok(client, me, lists))["profile"]["details"]
    category_id = await _approve_text(client, staff, JOBS, category)
    course_id = await _approve_text(client, staff, STUDIES, course)
    after = await _lists(client, me)
    job, study = after["records"]["jobs"][1], after["records"]["education"][1]
    assert (job["role_category_id"], job["department_id"]) == (category_id, department["id"])
    assert (study["course_id"], study["highest_qualification_id"]) == (course_id, level["id"])
    assert "role_category" not in job["taxonomy_others"] and study["education_others"] == {}
    # The latest job never said it.
    details = (await _saved(client, me))["details"]
    assert (details["role_category"], details["course"]) == (
        before["role_category"],
        before["course"],
    )
    # An option only an earlier job uses counts as used.
    async with sessions(_seed_url())() as session:
        from sqlalchemy import text

        for name, option in (("taxonomy_usage", category_id), ("education_usage", course_id)):
            level_name = "category" if name == "taxonomy_usage" else "course"
            used = await session.scalar(
                text(f"SELECT {name}(:level,CAST(:id AS uuid))"),
                {"level": level_name, "id": option},
            )
            assert used == 1


async def test_past_the_days_suggestions_an_answer_stays_as_typed(
    client: Any, mint_token: Any, s3: Any
) -> None:
    me, _ = await _built(client, mint_token)
    assert (await _approve(client, me)).status_code == 200
    await _sql(
        "INSERT INTO other_submissions (id,user_id,level,raw_text,normalized_text,parent_chain,"
        "context_key,status) SELECT gen_random_uuid(),:u,'industry','x'||n,'x'||n,'{}','k',"
        "'pending' FROM generate_series(1,40) n",
        u=str(me["id"]),
    )
    lists = await _lists(client, me)
    typed = f"Own words {uuid.uuid4().hex}"
    lists["records"]["jobs"][1] |= {"industry": typed, "taxonomy_others": {"industry": typed}}
    assert (await _ok(client, me, lists))["records"]["jobs"][1]["industry"] == typed


async def test_a_choice_that_is_gone_from_an_earlier_job_is_emptied_and_the_rest_stays() -> None:
    gone = JobRecord(
        company_name="Reliance", annual_salary=7, industry="Old", industry_id=uuid.uuid4()
    )
    async with sessions(_seed_url())() as session:
        after = await career_service.listed(
            session, CareerRecords(jobs=[gone]), CareerDetails(), uuid.uuid4()
        )
    assert (after.jobs[0].industry, after.jobs[0].annual_salary) == ("", 7)
