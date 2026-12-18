"""How the candidate's job feed is ordered, and the three orders a candidate can ask for.

`relevant` (the default) is the job engine: BharatPath's own jobs ranked for the candidate,
company listings slotted in newest first (they were in random id order before 2026-12-15).
`newest` is by posted date, `deadline` is closing soonest first; both are one order across
BharatPath's jobs and company listings together, paged without a repeat or a gap.
"""

from datetime import UTC, date, datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy import text

from app.modules.external_jobs.schemas import ImportedJob
from tests.conftest import _seed_url, sessions
from tests.integration.test_admin_console import _staff
from tests.integration.test_candidate_marketplace import _candidate, _employer, _job
from tests.integration.test_external_job_pipeline import board, letters, load

pytestmark = pytest.mark.integration

FEED = "/api/v1/candidate/job-feed"
COUNT = f"{FEED}/count"
IST = timezone(timedelta(hours=5, minutes=30))


def listed(
    external_id: str,
    title: str,
    *,
    minutes_ago: int,
    closes_in_days: int | None = None,
) -> ImportedJob:
    link = f"https://careers.example.com/{uuid4().hex}"
    now = datetime.now(UTC)
    return ImportedJob(
        external_id=external_id,
        title=title,
        locations=["Pune"],
        posted_at=now - timedelta(minutes=minutes_ago),
        valid_through=None if closes_in_days is None else now + timedelta(days=closes_in_days),
        source_url=link,
        apply_url=link,
    )


async def native(
    client: Any,
    employer: dict[str, Any],
    title: str,
    tag: str,
    *,
    minutes_ago: int,
    closes_in_days: int | None = None,
) -> str:
    """A published BharatPath job, posted `minutes_ago` minutes back, closing in N days (a
    negative number is a deadline already gone)."""
    overrides: dict[str, Any] = {"title": title, "skills": [tag]}
    if closes_in_days is not None:
        closes = datetime.now(IST).date() + timedelta(days=closes_in_days)
        overrides["details"] = {"application": {"deadline": closes.isoformat()}}
    created = await _job(client, employer, **overrides)
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text("UPDATE jobs SET published_at = now() - make_interval(mins => :m) WHERE id = :i"),
            {"m": minutes_ago, "i": created["id"]},
        )
    return str(created["id"])


async def read(
    client: Any, headers: dict[str, str], *, size: int = 50, **params: Any
) -> list[dict[str, Any]]:
    """Everything the feed lists for these parameters, page by page."""
    rows: list[dict[str, Any]] = []
    query: dict[str, Any] = {**params, "limit": size}
    for _ in range(60):
        response = await client.get(FEED, headers=headers, params=query)
        assert response.status_code == 200, response.text
        page = response.json()
        rows.extend(page["items"])
        if not page["next_cursor"]:
            break
        query["cursor"] = page["next_cursor"]
    return rows


def titles(rows: list[dict[str, Any]]) -> list[str]:
    return [row["title"] for row in rows]


async def mixed(client: Any, mint_token: Any) -> dict[str, Any]:
    """Four of BharatPath's jobs and four company listings, posted at interleaved times."""
    staff = await _staff(mint_token)
    employer = await _employer(client, mint_token)
    candidate = await _candidate(mint_token)
    tag = letters(uuid4().hex[:10])
    source = await board(client, staff["headers"], f"Sort Co {tag}")
    own = {
        "M05": await native(client, employer, f"M05 {tag}", tag, minutes_ago=5),
        "M65": await native(client, employer, f"M65 {tag}", tag, minutes_ago=65),
        "M125": await native(client, employer, f"M125 {tag}", tag, minutes_ago=125),
        "M185": await native(client, employer, f"M185 {tag}", tag, minutes_ago=185),
    }
    await load(
        source["id"],
        listed("c35", f"C35 {tag}", minutes_ago=35),
        listed("c95", f"C95 {tag}", minutes_ago=95),
        listed("c155", f"C155 {tag}", minutes_ago=155),
        listed("c215", f"C215 {tag}", minutes_ago=215),
    )
    return {"tag": tag, "headers": candidate["headers"], "own": own, "source": source}


# -- what the engine does and does not rank ----------------------------------------


async def test_company_listings_in_the_default_order_come_newest_first(
    client: Any, mint_token: Any
) -> None:
    staff = await _staff(mint_token)
    candidate = await _candidate(mint_token)
    tag = letters(uuid4().hex[:10])
    source = await board(client, staff["headers"], f"Order Co {tag}")
    ages = [700, 20, 4000, 90, 1500, 5, 300, 2500]
    await load(
        source["id"],
        *[listed(f"e{n}", f"A{n:05d} {tag}", minutes_ago=n) for n in ages],
    )
    rows = await read(client, candidate["headers"], q=tag)
    # Not in id order: a random uuid sorts them in no order at all.
    assert titles(rows) == [f"A{n:05d} {tag}" for n in sorted(ages)]


async def test_relevant_is_the_default_and_names_itself(client: Any, mint_token: Any) -> None:
    data = await mixed(client, mint_token)
    plain = await read(client, data["headers"], q=data["tag"])
    named = await read(client, data["headers"], q=data["tag"], sort="relevant")
    assert titles(plain) == titles(named)
    assert len(plain) == 8


# -- newest -----------------------------------------------------------------------


async def test_newest_is_one_order_across_both_sources_whatever_the_page_size(
    client: Any, mint_token: Any
) -> None:
    data = await mixed(client, mint_token)
    tag = data["tag"]
    expected = [
        f"{kind} {tag}" for kind in ("M05", "C35", "M65", "C95", "M125", "C155", "M185", "C215")
    ]
    one_page = await read(client, data["headers"], q=tag, sort="newest")
    assert titles(one_page) == expected
    for size in (1, 2, 3, 5):
        paged = await read(client, data["headers"], size=size, q=tag, sort="newest")
        assert titles(paged) == expected, f"page size {size}"


async def test_newest_with_only_bharatpaths_jobs_leaves_company_listings_out(
    client: Any, mint_token: Any
) -> None:
    data = await mixed(client, mint_token)
    tag = data["tag"]
    rows = await read(client, data["headers"], q=tag, sort="newest", eligible_only="true")
    assert titles(rows) == [f"{kind} {tag}" for kind in ("M05", "M65", "M125", "M185")]


# -- deadline ---------------------------------------------------------------------


@pytest.mark.usefixtures("both_ranking_policies")
async def test_deadline_puts_what_closes_first_first_across_both_sources(
    client: Any, mint_token: Any
) -> None:
    staff = await _staff(mint_token)
    employer = await _employer(client, mint_token)
    candidate = await _candidate(mint_token)
    tag = letters(uuid4().hex[:10])
    source = await board(client, staff["headers"], f"Deadline Co {tag}")
    await native(client, employer, f"M3d {tag}", tag, minutes_ago=300, closes_in_days=3)
    await native(client, employer, f"M20d {tag}", tag, minutes_ago=400, closes_in_days=20)
    await native(client, employer, f"Mopen {tag}", tag, minutes_ago=10)
    await native(client, employer, f"Mgone {tag}", tag, minutes_ago=20, closes_in_days=-3)
    await load(
        source["id"],
        listed("c1", f"C1d {tag}", minutes_ago=500, closes_in_days=1),
        listed("c10", f"C10d {tag}", minutes_ago=600, closes_in_days=10),
        listed("cn1", f"Copen20 {tag}", minutes_ago=20),
        listed("cn2", f"Copen40 {tag}", minutes_ago=40),
    )
    expected = [
        f"C1d {tag}",
        f"M3d {tag}",
        f"C10d {tag}",
        f"M20d {tag}",
        # No deadline: after every job that has one, newest first.
        f"Mopen {tag}",
        f"Copen20 {tag}",
        f"Copen40 {tag}",
        # A deadline already gone: last, so it never crowds out what can still be applied to.
        f"Mgone {tag}",
    ]
    from app.settings import get_settings

    if get_settings().job_ranking_v2:
        expected.remove(f"Mgone {tag}")
    for size in (50, 3, 1):
        rows = await read(client, candidate["headers"], size=size, q=tag, sort="deadline")
        assert titles(rows) == expected, f"page size {size}"

    rows = await read(client, candidate["headers"], q=tag, sort="deadline")
    by_title = {row["title"]: row for row in rows}
    today = datetime.now(IST).date()
    # Cards can say when a job closes: BharatPath's in `deadline`, a company's in `valid_through`.
    assert by_title[f"M3d {tag}"]["deadline"] == (today + timedelta(days=3)).isoformat()
    assert by_title[f"Mopen {tag}"]["deadline"] is None
    closes = datetime.fromisoformat(by_title[f"C1d {tag}"]["valid_through"])
    assert closes.astimezone(IST).date() == today + timedelta(days=1)


# -- cursors and parameters --------------------------------------------------------


async def test_a_cursor_belongs_to_the_order_it_came_from(client: Any, mint_token: Any) -> None:
    data = await mixed(client, mint_token)
    first = await client.get(
        FEED, headers=data["headers"], params={"q": data["tag"], "sort": "newest", "limit": 2}
    )
    cursor = first.json()["next_cursor"]
    assert cursor
    for other in ("deadline", "relevant"):
        refused = await client.get(
            FEED,
            headers=data["headers"],
            params={"q": data["tag"], "sort": other, "limit": 2, "cursor": cursor},
        )
        assert refused.status_code == 422, other
        assert refused.json()["code"] == "invalid_cursor"


async def test_an_unknown_order_is_refused(client: Any, mint_token: Any) -> None:
    candidate = await _candidate(mint_token, scored=False)
    response = await client.get(FEED, headers=candidate["headers"], params={"sort": "random"})
    assert response.status_code == 422


async def test_no_order_loses_or_repeats_a_job(client: Any, mint_token: Any) -> None:
    data = await mixed(client, mint_token)
    for sort in ("relevant", "newest", "deadline"):
        everything = await read(client, data["headers"], q=data["tag"], sort=sort)
        ids = [row["id"] for row in everything]
        assert len(ids) == len(set(ids)) == 8, sort
        for size in (1, 3):
            paged = await read(client, data["headers"], size=size, q=data["tag"], sort=sort)
            assert sorted(row["id"] for row in paged) == sorted(ids), (sort, size)


async def test_the_order_does_not_change_the_count(client: Any, mint_token: Any) -> None:
    data = await mixed(client, mint_token)
    counts = {
        (await client.get(COUNT, headers=data["headers"], params={"q": data["tag"]})).json()[
            "count"
        ]
    }
    assert counts == {8}


def test_a_deadline_is_a_calendar_day_in_india() -> None:
    from app.modules.jobs.domain import deadline_bucket

    today = date(2026, 12, 15)
    assert deadline_bucket(today, today=today) == 0
    assert deadline_bucket(date(2027, 1, 1), today=today) == 0
    assert deadline_bucket(None, today=today) == 1
    assert deadline_bucket(date(2026, 12, 14), today=today) == 2
