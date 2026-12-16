"""The company career-site boards ship with the code (migration 0042).

A freshly migrated database used to hold no boards, so nobody saw a company
listing until staff typed the boards into the admin tool, once per environment.
Migration `0042_external_job_sources` seeds them from
`backend/data/0042_external_job_sources.json`, the way 0037 seeds the
government directory.

These tests pin what that migration builds, without a database: the data file,
and the rows `seed_rows()` makes from it. They compare against the app's own
`source_key`, `company_key` and `SourceInput`, because a seeded row has to be the
row the admin tool would have made. The migration itself must not import them
(app code changes later; an applied migration must not), so the equality lives
here, in the tests, and not there.

If one of the equality tests below fails after someone changes `company_key` or
`source_key` on purpose, the seeded rows are history and were right when written:
change the expectation knowingly, never the migration.
"""

import importlib.util
import json
import re
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

from app.modules.external_jobs import domain, service
from app.modules.external_jobs.schemas import SourceInput

BACKEND = Path(__file__).resolve().parents[2]
REVISION = "0042_external_job_sources"
MIGRATION = BACKEND / "alembic" / "versions" / f"{REVISION}.py"
DATA = BACKEND / "data" / f"{REVISION}.json"

#: The only fields a board in the data file may have. A closed list is how "no age or
#: gender field" is proved here: nothing outside it can be added without failing.
ENTRY_FIELDS = {"provider", "company", "board", "workday_host", "enabled"}
#: The only columns the migration writes. Not `blocked`, `blocked_by` or
#: `employer_match_override`: the system recomputes the first two against the employers
#: approved on that environment, and the last one is staff's decision to make.
ROW_COLUMNS = {"id", "key", "config", "enabled", "version", "company_key", "website"}


def load_migration() -> ModuleType:
    assert MIGRATION.is_file(), f"migration {REVISION} does not exist yet"
    spec = importlib.util.spec_from_file_location("migration_0042_external_job_sources", MIGRATION)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def entries() -> list[dict[str, Any]]:
    assert DATA.is_file(), f"data file {DATA.name} does not exist yet"
    loaded = json.loads(DATA.read_text(encoding="utf-8"))
    assert isinstance(loaded, list)
    return [dict(entry) for entry in loaded]


def source_input(entry: dict[str, Any]) -> SourceInput:
    return SourceInput(
        provider=entry["provider"],
        company=entry["company"],
        board=entry["board"],
        workday_host=entry["workday_host"],
    )


def test_the_data_file_lists_sixty_greenhouse_boards_on_and_forty_workday_boards_off() -> None:
    rows = entries()
    assert len(rows) == 100
    greenhouse = [row for row in rows if row["provider"] == "greenhouse"]
    workday = [row for row in rows if row["provider"] == "workday"]
    assert (len(greenhouse), len(workday)) == (60, 40)
    assert all(row["enabled"] is True and row["workday_host"] is None for row in greenhouse)
    # Workday could not be read from the dev machine (HTTP 429): paused until someone has
    # read one real board from the server and switches them on in the admin tool.
    assert all(row["enabled"] is False and row["workday_host"] for row in workday)


def test_every_entry_has_exactly_the_agreed_fields() -> None:
    for row in entries():
        assert set(row) == ENTRY_FIELDS, row["company"]


def test_every_entry_is_a_valid_source() -> None:
    for row in entries():
        source_input(row)  # raises on a bad board name, host or provider


def test_company_names_are_unique() -> None:
    names = [row["company"] for row in entries()]
    assert len(set(names)) == len(names)


def test_keys_are_unique_and_are_what_source_key_gives() -> None:
    built = load_migration().seed_rows()
    keys = [row["key"] for row in built]
    assert len(set(keys)) == len(keys) == 100
    for entry, row in zip(entries(), built, strict=True):
        assert row["key"] == service.source_key(source_input(entry)), entry["company"]


def test_a_key_is_lower_case_and_has_the_shape_the_admin_tool_gives() -> None:
    keys = {row["key"] for row in load_migration().seed_rows()}
    # Greenhouse has no host, so the middle part is empty.
    assert "greenhouse::adyen" in keys
    assert "greenhouse::quince-careers" in keys
    # `source_key` lower-cases the board, so a Workday board named EXTERNAL_CAREERS is
    # keyed `external_careers`; the board keeps its case in the config, below.
    assert "workday:boeing.wd1.myworkdayjobs.com:external_careers" in keys
    assert all(key == key.lower() for key in keys)


def test_the_config_document_is_what_the_admin_tool_stores() -> None:
    built = load_migration().seed_rows()
    for entry, row in zip(entries(), built, strict=True):
        expected = source_input(entry).model_dump(mode="json")
        assert row["config"] == expected, entry["company"]
        assert row["config"]["publish_description"] is True
        assert row["website"] is None
    boeing = next(row for row in built if "boeing" in row["key"])
    assert boeing["config"]["board"] == "EXTERNAL_CAREERS"


def test_company_key_is_the_one_the_app_computes() -> None:
    built = load_migration().seed_rows()
    for entry, row in zip(entries(), built, strict=True):
        assert row["company_key"] == domain.company_key(entry["company"]), entry["company"]


@pytest.mark.parametrize(
    "name",
    [
        "Mondelēz International",
        "AT&T",
        "Johnson & Johnson",
        "The Trade Desk",
        "DoorDash India",
        "WPP Media",
        "Meesho India Pvt. Ltd.",
        "Bank of India",
        "Tata Motors",
        "Cleo",
    ],
)
def test_the_migrations_own_company_key_agrees_with_the_apps(name: str) -> None:
    """The migration carries its own copy so it never depends on code that can change."""
    assert load_migration().company_key(name) == domain.company_key(name)


def test_enabled_and_version_are_what_the_admin_tool_leaves() -> None:
    """Created paused at version 1; switching a board on is a change, so version 2."""
    built = load_migration().seed_rows()
    for entry, row in zip(entries(), built, strict=True):
        assert row["enabled"] is entry["enabled"]
        assert row["version"] == (2 if entry["enabled"] else 1), entry["company"]


def test_a_row_is_never_blocked_and_carries_no_staff_decision() -> None:
    migration = load_migration()
    for row in migration.seed_rows():
        assert set(row) == ROW_COLUMNS
    # Autodesk had an override locally. It is not seeded: every board stays automatic, and
    # a column that is not written is left at its default (no override, not blocked).
    text = DATA.read_text(encoding="utf-8").lower()
    for word in ("blocked", "employer_match", "override"):
        assert word not in text


def test_no_age_or_gender_field_anywhere() -> None:
    """Invariant 5: nothing in the data, the config or the written columns."""
    for row in entries():
        assert set(row) == ENTRY_FIELDS
    allowed = set(SourceInput.model_fields)
    for row in load_migration().seed_rows():
        assert set(row["config"]) == allowed
        assert set(row) == ROW_COLUMNS
    # The repository's own checker (CI, and tests/invariants) reads this file with every
    # other .json. Assert that it does, rather than repeat its patterns here: naming them
    # would itself trip it.
    checker = importlib.util.spec_from_file_location(
        "invariant_five_checker", BACKEND / "scripts" / "check_no_age_fields.py"
    )
    assert checker is not None and checker.loader is not None
    module = importlib.util.module_from_spec(checker)
    checker.loader.exec_module(module)
    assert DATA in module.iter_files()
    text = DATA.read_text(encoding="utf-8")
    assert re.search(r"gender|\bsex\b", text, re.IGNORECASE) is None


def test_the_revision_follows_the_data_file_convention() -> None:
    migration = load_migration()
    assert migration.revision == REVISION
    # `alembic_version.version_num` is VARCHAR(32).
    assert len(migration.revision) <= 32
    assert DATA.stem == migration.revision


def test_downgrade_removes_nothing() -> None:
    """Rows may have been edited or read from, so a downgrade leaves them: and runs
    without an Alembic context, which a statement through `op` would not."""
    assert load_migration().downgrade() is None
