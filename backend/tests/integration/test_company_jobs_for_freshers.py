"""Most company listings are senior roles that state no years of experience, and hardly any names
the skills it needs. A fresher's list opened with "Staff Backend Engineer" and "Senior Data
Engineer", each marked "Low match"; the first entry-level job was number 45 (2026-12-23).

So a title that says senior is read as an experience ask, and a listing that names no skills is
not called a low match: nothing was compared.
"""

from typing import Any
from uuid import uuid4

import pytest

from app.settings import get_settings
from tests.integration.test_admin_console import _staff
from tests.integration.test_candidate_marketplace import _candidate
from tests.integration.test_external_job_age_and_count import FEED, dated
from tests.integration.test_external_job_pipeline import board, letters, load

pytestmark = pytest.mark.integration


@pytest.fixture(autouse=True)
def the_ranking_production_runs(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "job_ranking_v2", True)


async def listed(client: Any, mint_token: Any, tag: str, **career: Any) -> list[dict[str, Any]]:
    """The company listings for `tag`, in the order this candidate reads them."""
    headers = (await _candidate(mint_token, scored=False))["headers"]
    saved = await client.put(
        "/api/v1/candidate/profile/details",
        headers=headers,
        json={"details": {"key_skills": ["Welding"], **career}, "complete": False},
    )
    assert saved.status_code == 200, saved.text
    page = await client.get(FEED, headers=headers, params={"q": tag, "limit": 20})
    assert page.status_code == 200, page.text
    rows: list[dict[str, Any]] = page.json()["items"]
    return rows


async def test_senior_roles_come_last_for_a_fresher_and_nothing_is_hidden(
    client: Any, mint_token: Any
) -> None:
    staff = (await _staff(mint_token))["headers"]
    tag = letters(uuid4().hex[:10])
    source = await board(client, staff, f"Freshers Co {tag}")
    await load(
        source["id"],
        dated("1", f"Senior Welder {tag}", days_ago=0, skills=()),
        dated("2", f"Staff Welder {tag}", days_ago=0, skills=()),
        dated("3", f"Welder {tag}", days_ago=60, skills=()),
    )

    fresher = await listed(client, mint_token, tag, work_status="FRESHER")
    assert fresher[0]["title"] == f"Welder {tag}"
    assert len(fresher) == 3

    experienced = await listed(
        client, mint_token, tag, work_status="EXPERIENCED", experience_years=6
    )
    assert experienced[-1]["title"] == f"Welder {tag}", "newest first, as before"


async def test_a_listing_that_names_no_skills_is_not_called_a_low_match(
    client: Any, mint_token: Any
) -> None:
    staff = (await _staff(mint_token))["headers"]
    tag = letters(uuid4().hex[:10])
    source = await board(client, staff, f"Labels Co {tag}")
    await load(
        source["id"],
        dated("1", f"Welder silent {tag}", days_ago=1, skills=()),
        dated("2", f"Welder {tag}", days_ago=1, skills=("Welding",)),
        dated("3", f"Welder other {tag}", days_ago=1, skills=("Tally", "Payroll", "GST")),
    )
    rows = await listed(
        client,
        mint_token,
        tag,
        work_status="EXPERIENCED",
        experience_years=1,
        job_title="Welder",
        preferred_locations=["Pune"],
    )
    label = {row["title"].replace(tag, "").strip(): row.get("match_band") for row in rows}
    assert label["Welder silent"] is None
    assert label["Welder"] in ("Medium", "High"), "a match we did find is still said"
    assert label["Welder other"] == "Low", "and so is a miss, when the listing names its skills"
