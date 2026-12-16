"""Migration 0042 against a real database.

The unit tests pin the rows. These prove what only Postgres can: that seeding is
idempotent, that it never overwrites a row staff have touched, and that a seeded
row is the same row the admin tool's own import makes.

The test database is migrated to head before the suite runs, so the hundred boards
are already in it. Each test starts from a known state (`seeded`) and puts the
boards back as it found them.
"""

from collections.abc import AsyncIterator
from typing import Any
from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from tests.conftest import _seed_url, sessions
from tests.integration.test_admin_console import _staff
from tests.unit.test_external_job_sources_seed import load_migration

pytestmark = pytest.mark.integration

ADMIN = "/api/v1/admin/external-jobs"
COLUMNS = (
    "key, config, enabled, version, company_key, website, blocked, blocked_by, "
    "employer_match_override"
)


async def _seed() -> int:
    """Run the migration's insert as the migrator, as `alembic upgrade` does."""
    migration = load_migration()
    async with sessions(_seed_url())() as session, session.begin():
        return int(await session.run_sync(lambda sync: migration.seed(sync.connection())))


async def _all_seeded_keys() -> list[str]:
    return [row["key"] for row in load_migration().seed_rows()]


async def _rows(keys: list[str]) -> list[tuple[Any, ...]]:
    async with sessions(_seed_url())() as session:
        result = await session.execute(
            text(f"SELECT {COLUMNS} FROM external_job_sources WHERE key = ANY(:keys) ORDER BY key"),
            {"keys": keys},
        )
        return [tuple(row) for row in result.all()]


async def _delete(keys: list[str]) -> None:
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text("DELETE FROM external_job_sources WHERE lower(key) = ANY(:keys)"),
            {"keys": [key.lower() for key in keys]},
        )


@pytest.fixture
async def seeded() -> AsyncIterator[list[str]]:
    """The hundred boards present, exactly as the migration writes them."""
    keys = await _all_seeded_keys()
    await _delete(keys)
    assert await _seed() == 100
    yield keys
    await _delete(keys)
    await _seed()


async def test_a_database_with_none_of_the_boards_receives_all_hundred(
    seeded: list[str],
) -> None:
    rows = await _rows(seeded)
    assert len(rows) == 100
    by_key = {row[0]: row for row in rows}
    # (key, config, enabled, version, company_key, website, blocked, blocked_by, override)
    adyen = by_key["greenhouse::adyen"]
    assert adyen[2:] == (True, 2, "adyen", None, False, None, None)
    assert adyen[1]["publish_description"] is True
    boeing = by_key["workday:boeing.wd1.myworkdayjobs.com:external_careers"]
    assert boeing[2:] == (False, 1, "boeing", None, False, None, None)
    assert sum(1 for row in rows if row[2]) == 60
    assert sum(1 for row in rows if not row[2]) == 40


async def test_seeding_twice_inserts_nothing_the_second_time(seeded: list[str]) -> None:
    before = await _rows(seeded)
    assert await _seed() == 0
    assert await _seed() == 0
    assert await _rows(seeded) == before


async def test_an_existing_row_with_the_same_key_is_left_untouched(seeded: list[str]) -> None:
    """Staff may have paused, edited, re-enabled or overruled a board: none of it is undone."""
    edited = {
        "greenhouse::adyen": (
            "enabled = false, version = 9, employer_match_override = 'same', "
            "blocked = true, blocked_by = 'Approved employer', website = 'https://example.com', "
            "config = config || '{\"publish_description\": false}'::jsonb"
        ),
        "workday:boeing.wd1.myworkdayjobs.com:external_careers": (
            "enabled = true, version = 4, employer_match_override = 'different'"
        ),
    }
    async with sessions(_seed_url())() as session, session.begin():
        for key, change in edited.items():
            await session.execute(
                text(f"UPDATE external_job_sources SET {change} WHERE key = :key"), {"key": key}
            )
    before = await _rows(seeded)

    assert await _seed() == 0

    assert await _rows(seeded) == before
    by_key = {row[0]: row for row in await _rows(list(edited))}
    assert by_key["greenhouse::adyen"][2:] == (
        False,
        9,
        "adyen",
        "https://example.com",
        True,
        "Approved employer",
        "same",
    )
    assert by_key["greenhouse::adyen"][1]["publish_description"] is False


async def test_a_board_stored_under_other_capitals_still_counts_as_taken(
    seeded: list[str],
) -> None:
    """The admin tool finds a board by `lower(key)`, so the seed must too: an older row
    keyed `Greenhouse::Stripe` is the board, and no second one is added beside it."""
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "UPDATE external_job_sources SET key = 'Greenhouse::Stripe', enabled = false "
                "WHERE key = 'greenhouse::stripe'"
            )
        )
    try:
        assert await _seed() == 0
        async with sessions(_seed_url())() as session:
            found = (
                await session.execute(
                    text("SELECT key, enabled FROM external_job_sources WHERE lower(key) = :k"),
                    {"k": "greenhouse::stripe"},
                )
            ).all()
        assert [tuple(row) for row in found] == [("Greenhouse::Stripe", False)]
    finally:
        await _delete(["greenhouse::stripe"])
        await _seed()


async def test_seeded_rows_are_what_the_admin_tools_own_import_makes(
    client: Any, mint_token: Any
) -> None:
    """Import a Greenhouse and a Workday board through the real admin route, then build
    the same two from the migration's data: every column must agree."""
    staff = await _staff(mint_token)
    tag = uuid4().hex[:8].translate(str.maketrans("0123456789", "ghijklmnop"))
    gh_board, wd_board = f"Zz{tag}", f"ZZ_{tag}"
    host = f"zzco{tag}.wd5.myworkdayjobs.com"
    made = [f"greenhouse::{gh_board.lower()}", f"workday:{host}:{wd_board.lower()}"]
    try:
        response = await client.post(
            f"{ADMIN}/sources/import",
            headers=staff["headers"],
            json={
                "enable_greenhouse": True,
                "sites": [
                    {
                        "company": f"Zzco {tag} Pvt Ltd",
                        "url": f"https://job-boards.greenhouse.io/{gh_board}",
                    },
                    {"company": f"Zzco {tag} Wd", "url": f"https://{host}/en-US/{wd_board}"},
                ],
            },
        )
        assert response.status_code == 200, response.text
        assert response.json() == {"created": 2, "existing": 0, "enabled": 1, "blocked": 0}
        app_made = {row[0]: row for row in await _rows(made)}
        assert set(app_made) == set(made)

        migration = load_migration()
        gh = migration.build_row(
            {
                "provider": "greenhouse",
                "company": f"Zzco {tag} Pvt Ltd",
                "board": gh_board,
                "workday_host": None,
                "enabled": True,
            }
        )
        wd = migration.build_row(
            {
                "provider": "workday",
                "company": f"Zzco {tag} Wd",
                "board": wd_board,
                "workday_host": host,
                "enabled": False,
            }
        )
        for built in (gh, wd):
            made_row = app_made[built["key"]]
            assert made_row[1] == built["config"]
            assert made_row[2] == built["enabled"]
            assert made_row[3] == built["version"]
            assert made_row[4] == built["company_key"]
            assert made_row[5] == built["website"]
            # What the migration leaves unwritten is what the tool leaves at creation.
            assert made_row[6:] == (False, None, None)
    finally:
        await _delete(made)


async def test_downgrade_leaves_every_board_in_place(seeded: list[str]) -> None:
    load_migration().downgrade()
    assert len(await _rows(seeded)) == 100


async def test_only_a_board_key_conflict_can_skip_a_missing_board() -> None:
    """An unrelated ID collision must fail deployment instead of silently losing a board."""
    migration = load_migration()
    first = migration.seed_rows()[0]
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "CREATE TEMP TABLE external_job_sources "
                "(LIKE public.external_job_sources INCLUDING ALL) ON COMMIT DROP"
            )
        )
        await session.execute(
            text(
                "INSERT INTO external_job_sources (id, key, config, enabled, version) "
                "VALUES (:id, 'greenhouse::other', '{}', false, 1)"
            ),
            {"id": first["id"]},
        )
        with pytest.raises(IntegrityError, match="duplicate key"):
            async with session.begin_nested():
                await session.run_sync(lambda sync: migration.seed(sync.connection()))
