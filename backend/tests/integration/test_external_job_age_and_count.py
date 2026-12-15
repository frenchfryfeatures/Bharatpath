"""Company listings: nothing posted over three months ago is shown, the count behind the
candidate's filters equals what the feed lists, and several cities or skills filter company
listings the way they filter BharatPath's own jobs.

BharatPath employers' jobs have no age rule, and a test here says so.
"""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text

from app.modules.external_jobs.schemas import ImportedJob
from tests.conftest import _seed_url, sessions
from tests.integration.test_admin_console import _staff
from tests.integration.test_candidate_marketplace import _candidate, _employer, _job
from tests.integration.test_external_job_pipeline import ADMIN, PUBLIC, board, letters, load, shown

pytestmark = pytest.mark.integration

FEED = "/api/v1/candidate/job-feed"
COUNT = f"{FEED}/count"


def dated(
    external_id: str,
    title: str,
    *,
    days_ago: int | None,
    city: str = "Pune",
    skills: tuple[str, ...] = ("Python",),
    work_mode: str = "HYBRID",
) -> ImportedJob:
    link = f"https://careers.example.com/{uuid4().hex}"
    return ImportedJob(
        external_id=external_id,
        title=title,
        locations=[city],
        work_mode=work_mode,  # type: ignore[arg-type]
        skills=list(skills),
        posted_at=None if days_ago is None else datetime.now(UTC) - timedelta(days=days_ago),
        source_url=link,
        apply_url=link,
    )


async def first_seen(source_id: str, external_id: str, days_ago: int) -> None:
    """Make a listing look first read `days_ago` days back (the guard on `applications` does
    not cover this table)."""
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "UPDATE external_jobs SET first_seen_at = now() - make_interval(days => :d) "
                "WHERE source_id = :s AND external_id = :e"
            ),
            {"d": days_ago, "s": source_id, "e": external_id},
        )


async def job_id(source_id: str, external_id: str) -> str:
    async with sessions(_seed_url())() as session:
        found = await session.scalar(
            text("SELECT id FROM external_jobs WHERE source_id = :s AND external_id = :e"),
            {"s": source_id, "e": external_id},
        )
    return str(found)


async def feed_ids(client: Any, headers: dict[str, str], **params: Any) -> list[str]:
    """Everything the feed lists for these filters, read page by page."""
    seen: list[str] = []
    query: dict[str, Any] = {**params, "limit": 5}
    for _ in range(40):
        response = await client.get(FEED, headers=headers, params=query)
        assert response.status_code == 200, response.text
        page = response.json()
        seen.extend(row["id"] for row in page["items"])
        if not page["next_cursor"]:
            break
        query["cursor"] = page["next_cursor"]
    return seen


async def counted(client: Any, headers: dict[str, str], **params: Any) -> int:
    response = await client.get(COUNT, headers=headers, params=params)
    assert response.status_code == 200, response.text
    return int(response.json()["count"])


# -- the three-month rule ------------------------------------------------------


async def test_a_company_listing_posted_over_three_months_ago_is_not_shown(
    client: Any, mint_token: Any
) -> None:
    staff = await _staff(mint_token)
    candidate = await _candidate(mint_token, scored=False)
    tag = letters(uuid4().hex[:10])
    source = await board(client, staff["headers"], f"Aged Co {tag}")
    await load(
        source["id"],
        dated("recent", f"Recent role {tag}", days_ago=30),
        dated("edge", f"Nearly three months {tag}", days_ago=80),
        dated("old", f"Old role {tag}", days_ago=100),
        dated("unknown-new", f"Undated new role {tag}", days_ago=None),
        dated("unknown-old", f"Undated old role {tag}", days_ago=None),
    )
    # No posted date: the day it was first read stands in for it.
    await first_seen(source["id"], "unknown-old", 100)

    titles = {item["title"] for item in await shown(client, tag)}
    assert titles == {
        f"Recent role {tag}",
        f"Nearly three months {tag}",
        f"Undated new role {tag}",
    }

    old = await job_id(source["id"], "old")
    undated_old = await job_id(source["id"], "unknown-old")
    recent = await job_id(source["id"], "recent")
    for hidden in (old, undated_old):
        assert (await client.get(f"{PUBLIC}/{hidden}")).status_code == 404
        # Nobody can click through to a listing that is not shown.
        assert (await client.post(f"{PUBLIC}/{hidden}/apply-click")).status_code == 404
    assert (await client.get(f"{PUBLIC}/{recent}")).status_code == 200

    # The candidate's feed follows the same rule.
    listed = await feed_ids(client, candidate["headers"], q=tag)
    assert recent in listed and old not in listed and undated_old not in listed
    assert len(listed) == 3


async def test_staff_are_told_why_an_old_listing_is_not_shown(client: Any, mint_token: Any) -> None:
    staff = await _staff(mint_token)
    tag = letters(uuid4().hex[:10])
    source = await board(client, staff["headers"], f"Aged Staff Co {tag}")
    await load(
        source["id"],
        dated("recent", f"Recent role {tag}", days_ago=10),
        dated("old", f"Old role {tag}", days_ago=140),
    )

    page = await client.get(
        f"{ADMIN}/sources/{source['id']}/jobs", headers=staff["headers"], params={"status": "aged"}
    )
    assert page.status_code == 200, page.text
    body = page.json()
    assert [row["title"] for row in body["items"]] == [f"Old role {tag}"]
    assert "3 months" in body["items"][0]["status_note"]
    assert body["counts"] == {"live": 1, "aged": 1}


async def test_an_old_listing_does_not_hide_a_current_twin(client: Any, mint_token: Any) -> None:
    """Of two sources listing one job, the earlier wins -- but only while it is shown."""
    staff = await _staff(mint_token)
    tag = letters(uuid4().hex[:10])
    company = f"Twin Co {tag}"
    first = await board(client, staff["headers"], company)
    second = await board(client, staff["headers"], company)
    title = f"Shared role {tag}"
    await load(first["id"], dated("a", title, days_ago=120))
    await load(second["id"], dated("b", title, days_ago=5))

    assert [item["title"] for item in await shown(client, tag)] == [title]
    assert (await client.get(f"{PUBLIC}/{await job_id(second['id'], 'b')}")).status_code == 200


async def test_bharatpath_employers_jobs_have_no_age_rule(client: Any, mint_token: Any) -> None:
    """Their jobs are not read from anywhere: the rule is about company listings only."""
    tag = letters(uuid4().hex[:10])
    employer = await _employer(client, mint_token)
    native = await _job(client, employer, title=f"Own role {tag}")
    candidate = await _candidate(mint_token, scored=False)
    # Older than any company listing may be, and still listed.
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text("UPDATE jobs SET published_at = now() - interval '200 days' WHERE id = :i"),
            {"i": native["id"]},
        )
    assert native["id"] in await feed_ids(client, candidate["headers"], q=tag)


# -- the count behind the filters ----------------------------------------------


async def test_the_count_is_what_the_feed_lists(client: Any, mint_token: Any) -> None:
    staff = await _staff(mint_token)
    tag = letters(uuid4().hex[:10])
    employer = await _employer(client, mint_token)
    await _job(client, employer, title=f"Own pune role {tag}", location="Pune")
    await _job(client, employer, title=f"Own noida role {tag}", location="Noida")
    candidate = await _candidate(mint_token)
    source = await board(client, staff["headers"], f"Count Co {tag}")
    await load(
        source["id"],
        dated("p1", f"Company pune one {tag}", days_ago=3, city="Pune"),
        dated("p2", f"Company pune two {tag}", days_ago=4, city="Pune", work_mode="REMOTE"),
        dated("n1", f"Company noida {tag}", days_ago=5, city="Noida", skills=("Rust",)),
        dated("d1", f"Company delhi {tag}", days_ago=6, city="Delhi", skills=("Go",)),
        dated("old", f"Company too old {tag}", days_ago=150, city="Pune"),
    )
    headers = candidate["headers"]

    cases: list[tuple[dict[str, Any], int]] = [
        ({"q": tag}, 2 + 4),
        ({"q": tag, "location": "Pune"}, 1 + 2),
        ({"q": tag, "location": "Pune, Noida"}, 2 + 3),
        ({"q": tag, "location": "Pune,Noida,Delhi"}, 2 + 4),
        ({"q": tag, "work_mode": "REMOTE"}, 1),
        ({"q": tag, "skill": "rust"}, 1),
        ({"q": tag, "skill": "rust, go"}, 2),
        ({"q": tag, "location": "Mumbai"}, 0),
        # BharatPath's own jobs only: company listings are never "verified jobs".
        ({"q": tag, "eligible_only": "true"}, 2),
    ]
    for params, expected in cases:
        assert await counted(client, headers, **params) == expected, params
        # The number promised is the number delivered.
        assert len(await feed_ids(client, headers, **params)) == expected, params


async def test_the_count_leaves_out_jobs_already_applied_to_when_asked(
    client: Any, mint_token: Any
) -> None:
    tag = letters(uuid4().hex[:10])
    employer = await _employer(client, mint_token)
    applied = await _job(client, employer, title=f"Applied role {tag}")
    await _job(client, employer, title=f"Open role {tag}")
    candidate = await _candidate(mint_token)
    response = await client.post(
        "/api/v1/candidate/applications",
        headers=candidate["headers"],
        json={"job_id": applied["id"]},
    )
    assert response.status_code == 201, response.text

    assert await counted(client, candidate["headers"], q=tag) == 2
    assert await counted(client, candidate["headers"], q=tag, exclude_applied="true") == 1


async def test_the_count_is_for_paying_candidates_only(client: Any, mint_token: Any) -> None:
    assert (await client.get(COUNT)).status_code == 401
    lapsed = await _candidate(mint_token, subscribed=False)
    assert (await client.get(COUNT, headers=lapsed["headers"])).status_code == 402


async def test_the_count_asks_for_no_more_than_it_needs(client: Any, mint_token: Any) -> None:
    candidate = await _candidate(mint_token)
    response = await client.get(COUNT, headers=candidate["headers"], params={"q": "x" * 101})
    assert response.status_code == 422


def test_the_count_takes_the_filters_the_feed_takes() -> None:
    """Two routes, one list of filters: a number that answered a different question than
    the list below it would be worse than none."""
    from app.main import app

    paths = app.openapi()["paths"]

    def names(path: str) -> set[str]:
        return {p["name"] for p in paths[path]["get"].get("parameters", [])}

    # Paging and the order a list is read in change which jobs come first, never how many.
    assert names("/api/v1/candidate/job-feed/count") == names("/api/v1/candidate/job-feed") - {
        "cursor",
        "limit",
        "sort",
    }


# -- several cities and skills on company listings ------------------------------


async def test_company_listings_match_several_cities_and_skills(
    client: Any, mint_token: Any
) -> None:
    staff = await _staff(mint_token)
    tag = letters(uuid4().hex[:10])
    source = await board(client, staff["headers"], f"Multi Co {tag}")
    await load(
        source["id"],
        dated("a", f"Python in Pune {tag}", days_ago=2, city="Pune", skills=("Python",)),
        dated("b", f"Rust in Noida {tag}", days_ago=2, city="Noida", skills=("Rust",)),
        dated("c", f"Go in Delhi {tag}", days_ago=2, city="Delhi", skills=("Go",)),
    )
    candidate = await _candidate(mint_token, scored=False)

    async def listed(**params: Any) -> set[str]:
        ids = await feed_ids(client, candidate["headers"], q=tag, **params)
        return {str(UUID(i)) for i in ids}

    pune, noida, delhi = [await job_id(source["id"], key) for key in "abc"]
    assert await listed(location="Pune, Noida") == {pune, noida}
    assert await listed(location="India") == {pune, noida, delhi}
    assert await listed(skill="Python, Go") == {pune, delhi}
    assert await listed(location="Noida", skill="rust, python") == {noida}
