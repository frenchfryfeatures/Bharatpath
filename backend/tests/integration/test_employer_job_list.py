"""The employer's job list: filters, sorts, and both holding across pages.

Each organisation is its own tenant, so a test sees only the jobs it made.
"""

from __future__ import annotations

from typing import Any

import pytest

from tests.integration.test_candidate_marketplace import _apply, _candidate, _employer, _job
from tests.integration.test_jobs import JOBS, _draft, _organisation
from tests.integration.test_pipeline import _walk

pytestmark = pytest.mark.integration

LOCATIONS = f"{JOBS}/locations"


async def _ids(client: Any, headers: dict[str, str], **params: Any) -> list[str]:
    response = await client.get(JOBS, params=params, headers=headers)
    assert response.status_code == 200, response.text
    return [job["id"] for job in response.json()["items"]]


async def _paged(client: Any, headers: dict[str, str], **params: Any) -> list[str]:
    """Every id, read two at a time."""
    seen: list[str] = []
    cursor: str | None = None
    for _ in range(20):
        page = await client.get(
            JOBS,
            params={**params, "limit": 2, **({"cursor": cursor} if cursor else {})},
            headers=headers,
        )
        assert page.status_code == 200, page.text
        seen += [job["id"] for job in page.json()["items"]]
        cursor = page.json()["next_cursor"]
        if cursor is None:
            return seen
    raise AssertionError("the cursor never ran out")


async def test_the_list_filters_by_a_whole_location_whatever_its_case(
    client: Any, mint_token: Any
) -> None:
    owner = await _organisation(client, mint_token)
    headers = owner["headers"]
    pune = await _draft(client, headers, location="Pune")
    shouted = await _draft(client, headers, location="PUNE ")
    await _draft(client, headers, location="Pune Cantonment")
    await _draft(client, headers, location=None)

    assert set(await _ids(client, headers, location="pune")) == {pune["id"], shouted["id"]}


async def test_the_locations_are_this_organisations_own_each_named_once(
    client: Any, mint_token: Any
) -> None:
    other = await _organisation(client, mint_token)
    await _draft(client, other["headers"], location="Surat")

    owner = await _organisation(client, mint_token)
    for place in ("Pune", "noida", "NOIDA", None, "  "):
        await _draft(client, owner["headers"], location=place)

    response = await client.get(LOCATIONS, headers=owner["headers"])
    assert response.status_code == 200, response.text
    assert [place.lower() for place in response.json()["items"]] == ["noida", "pune"]


async def test_the_list_splits_jobs_with_and_without_applicants(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    busy = await _job(client, employer, title="Busy Welder")
    quiet = await _job(client, employer, title="Quiet Welder")
    await _apply(client, await _candidate(mint_token), busy)
    headers = employer["headers"]

    assert await _ids(client, headers, has_applicants=True) == [busy["id"]]
    assert await _ids(client, headers, has_applicants=False) == [quiet["id"]]
    # Filters combine.
    assert await _ids(client, headers, has_applicants=False, q="busy") == []


async def test_sorting_by_title_ignores_case_and_puts_untitled_drafts_last(
    client: Any, mint_token: Any
) -> None:
    owner = await _organisation(client, mint_token)
    headers = owner["headers"]
    beta = await _draft(client, headers, title="beta role")
    alpha = await _draft(client, headers, title="Alpha role")
    gamma = await _draft(client, headers, title="Gamma role")
    untitled = await client.post(
        JOBS,
        json={
            "partial": True,
            "title": "",
            "description": "",
            "salary_min_minor": 0,
            "salary_max_minor": 0,
            "missing_pay": ["min", "max"],
        },
        headers=headers,
    )
    assert untitled.status_code == 201, untitled.text
    last = untitled.json()["id"]

    a_to_z = [alpha["id"], beta["id"], gamma["id"], last]
    z_to_a = [gamma["id"], beta["id"], alpha["id"], last]
    assert await _paged(client, headers, sort="title") == a_to_z
    assert await _paged(client, headers, sort="title", order="desc") == z_to_a


async def test_sorting_by_pay_compares_by_the_year_and_puts_no_figure_last(
    client: Any, mint_token: Any
) -> None:
    owner = await _organisation(client, mint_token)
    headers = owner["headers"]

    async def paid(minor: int, **compensation: str) -> str:
        job = await _draft(
            client,
            headers,
            salary_min_minor=minor,
            salary_max_minor=minor,
            details={"compensation": compensation},
        )
        return str(job["id"])

    # By the year: 6,00,000 / 7,00,000 / 2,60,000.
    monthly = await paid(5_000_000, period="MONTHLY")
    annual = await paid(70_000_000, period="ANNUAL")
    daily = await paid(100_000, period="DAILY")
    incentive = await paid(900_000_000, period="ANNUAL", salary_type="INCENTIVE_ONLY")

    assert await _paged(client, headers, sort="pay") == [annual, monthly, daily, incentive]
    assert await _paged(client, headers, sort="pay", order="asc") == [
        daily,
        monthly,
        annual,
        incentive,
    ]


async def test_sorting_by_applicants_counts_every_job_not_one_page(
    client: Any, mint_token: Any
) -> None:
    """The oldest job has the most applicants, so a sort of the loaded page
    alone would never bring it to the top."""
    employer = await _employer(client, mint_token)
    two = await _job(client, employer)
    one = await _job(client, employer)
    none_older = await _job(client, employer)
    none_newer = await _job(client, employer)
    for job in (two, two, one):
        applied = await _apply(client, await _candidate(mint_token), job)
        assert applied.status_code == 201, applied.text
    headers = employer["headers"]

    most = [two["id"], one["id"], none_newer["id"], none_older["id"]]
    fewest = [none_newer["id"], none_older["id"], one["id"], two["id"]]
    assert await _paged(client, headers, sort="applicants") == most
    assert await _paged(client, headers, sort="applicants", order="asc") == fewest


async def test_oldest_first_is_newest_first_turned_round(client: Any, mint_token: Any) -> None:
    owner = await _organisation(client, mint_token)
    headers = owner["headers"]
    made = [(await _draft(client, headers))["id"] for _ in range(3)]

    assert await _paged(client, headers) == list(reversed(made))
    assert await _paged(client, headers, order="asc") == made


async def test_a_cursor_belongs_to_the_sort_it_was_issued_under(
    client: Any, mint_token: Any
) -> None:
    owner = await _organisation(client, mint_token)
    headers = owner["headers"]
    for _ in range(3):
        await _draft(client, headers)
    first = await client.get(JOBS, params={"limit": 1, "sort": "title"}, headers=headers)
    cursor = first.json()["next_cursor"]

    for params in ({"sort": "pay"}, {"sort": "title", "order": "desc"}, {}):
        response = await client.get(JOBS, params={**params, "cursor": cursor}, headers=headers)
        assert response.status_code == 422, response.text
        assert response.json()["code"] == "invalid_cursor"


async def test_an_opened_job_says_where_its_applications_stand(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    job = await _job(client, employer)
    filed = []
    for _ in range(3):
        applied = await _apply(client, await _candidate(mint_token), job)
        assert applied.status_code == 201, applied.text
        filed.append({"employer": employer, "id": applied.json()["id"]})
    await _walk(client, filed[0], "SHORTLISTED")
    await _walk(client, filed[1], "REJECTED")

    opened = await client.get(f"{JOBS}/{job['id']}", headers=employer["headers"])
    assert opened.status_code == 200, opened.text
    counts = opened.json()["application_counts"]
    assert counts["total"] == 3
    assert counts["by_stage"]["SUBMITTED"] == 1
    assert counts["by_stage"]["SHORTLISTED"] == 1
    assert counts["by_stage"]["REJECTED"] == 1
    assert counts["by_stage"]["VIEWED"] == 0
