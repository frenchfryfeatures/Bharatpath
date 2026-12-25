"""The job list is the screen candidates open most, and every page of it used to unpack the
text of every company listing again. They are read once, then again only when one changes --
and a change has to show on the very next page."""

from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy import event
from sqlalchemy.engine import Engine

from app.settings import get_settings
from tests.integration.test_admin_console import _staff
from tests.integration.test_candidate_marketplace import _candidate
from tests.integration.test_external_job_age_and_count import (
    COUNT,
    FEED,
    counted,
    dated,
    feed_ids,
    job_id,
)
from tests.integration.test_external_job_pipeline import ADMIN, board, letters, load

pytestmark = pytest.mark.integration


@pytest.fixture(autouse=True)
def the_ranking_production_runs(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "job_ranking_v2", True)


@pytest.fixture
def full_reads() -> Iterator[list[str]]:
    """Every statement that fetched the text of company listings."""
    seen: list[str] = []

    def note(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        if "external_jobs.payload, " in statement:
            seen.append(statement)

    event.listen(Engine, "before_cursor_execute", note)
    yield seen
    event.remove(Engine, "before_cursor_execute", note)


async def test_listings_are_not_read_again_while_none_has_changed(
    client: Any, mint_token: Any, full_reads: list[str]
) -> None:
    staff = await _staff(mint_token)
    candidate = await _candidate(mint_token, scored=False)
    tag = letters(uuid4().hex[:10])
    source = await board(client, staff["headers"], f"Reads Co {tag}")
    await load(source["id"], dated("1", f"Nurse {tag}", days_ago=3))
    await client.get(FEED, headers=candidate["headers"], params={"q": tag})
    assert full_reads, "the first page has to read them"
    full_reads.clear()

    for path, params in (
        (FEED, {"q": tag}),
        (FEED, {"limit": 5}),
        (FEED, {"q": tag, "location": "Pune", "work_mode": "HYBRID"}),
        (COUNT, {"q": tag}),
    ):
        response = await client.get(path, headers=candidate["headers"], params=params)
        assert response.status_code == 200, response.text

    assert full_reads == []


async def test_what_staff_change_shows_on_the_next_page(client: Any, mint_token: Any) -> None:
    staff = (await _staff(mint_token))["headers"]
    me = (await _candidate(mint_token, scored=False))["headers"]
    tag = letters(uuid4().hex[:10])
    source = await board(client, staff, f"Reads Co {tag}")
    postings = (
        dated("1", f"Nurse {tag}", days_ago=3),
        dated("2", f"Welder {tag}", days_ago=3, city="Noida"),
    )
    await load(source["id"], *postings)
    nurse, welder = await job_id(source["id"], "1"), await job_id(source["id"], "2")
    assert set(await feed_ids(client, me, q=tag)) == {nurse, welder}

    at = f"{ADMIN}/sources/{source['id']}"

    async def enabled(value: bool) -> None:
        done = await client.patch(at, headers=staff, json={"enabled": value})
        assert done.status_code == 200, done.text

    assert (await client.delete(f"{at}/jobs/{nurse}", headers=staff)).status_code == 204
    assert await feed_ids(client, me, q=tag) == [welder]
    assert await counted(client, me, q=tag) == 1

    await enabled(False)
    assert await feed_ids(client, me, q=tag) == []

    # Pausing a board closes its listings until it is read again.
    await enabled(True)
    await load(source["id"], *postings)
    assert await feed_ids(client, me, q=tag) == [welder]
    assert await feed_ids(client, me, q=tag, location="Pune") == []
    assert await feed_ids(client, me, q=tag, location="Pune, Noida") == [welder]

    # The nightly read no longer finds it on the company's site.
    await load(source["id"], dated("3", f"Fitter {tag}", days_ago=1))
    assert await feed_ids(client, me, q=tag) == [await job_id(source["id"], "3")]
