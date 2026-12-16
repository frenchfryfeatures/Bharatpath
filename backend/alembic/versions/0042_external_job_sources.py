"""Seed the company career-site boards, so every environment gets them from a deploy.

Until now a freshly migrated database held no boards and therefore no company
listings: staff had to type each board into the admin tool, once per environment,
and the three environments drifted. The boards are data that ships with the code
now, as the government directory does (0037).

What it does
------------
Inserts the hundred boards in `backend/data/0042_external_job_sources.json` into
`external_job_sources`, each built exactly as the admin tool builds one
(`service.create_source`, `service.source_key`, `domain.company_key`):

* `key` is `provider:host:board`, lower-cased -- `greenhouse::adyen`,
  `workday:boeing.wd1.myworkdayjobs.com:external_careers`. The board keeps its own
  capitals in `config`, where the career site's URL is built from it.
* `config` is the `SourceInput` document, `publish_description` true.
* `company_key` is the comparable name the employer check matches on.
* `enabled` and `version`: a board the tool creates is paused at version 1, and
  switching it on is a change, so version 2. Greenhouse boards (60) are on; the
  Workday boards (40) are paused until someone has read one real board from a
  server -- the Windows dev machine got HTTP 429 -- and switches them on in the
  admin tool.

What it never does
------------------
* **Never updates or overwrites a row.** Staff may have paused, edited, re-enabled
  or overruled a board; a board whose key is already present, in any capitals, is
  left exactly as it is (the tool finds boards by `lower(key)`, so this does too).
* **Never writes `blocked`, `blocked_by` or `employer_match_override`.** The system
  recomputes the first two against the employers approved on *that* environment
  (every 120 seconds, and before the nightly read), so a company that is onboarded
  there stays hidden; the last is staff's decision and starts automatic.
* **Never seeds listings.** They are read from the companies by Celery Beat
  nightly (queue `ingest`), or by "Sync all enabled" on the admin External jobs
  page. Nothing shows right after this runs.

Frozen on purpose
-----------------
Nothing here imports application code: an applied migration must keep doing what it
did when it was written, whatever `domain.company_key` later becomes. The key logic
is copied below, and `tests/unit/test_external_job_sources_seed.py` holds the copy
equal to the app's today.

More boards later are a NEW migration with a NEW numbered data file, never an edit
to this one: UAT and PROD receive them through the same `alembic upgrade head`.

Downgrade removes nothing: rows may have been edited or read from since, and the
insert is idempotent, so running upgrade again adds only what is missing.
"""

import json
import re
import unicodedata
from pathlib import Path
from typing import Any
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from alembic import op

revision = "0042_external_job_sources"
down_revision = "0041_merge_resume_builder_uat"
branch_labels = None
depends_on = None

SEED = Path(__file__).resolve().parents[2] / "data" / "0042_external_job_sources.json"

# -- copied from `app.modules.external_jobs.domain`, as of 2026-12-15 ---------------------
_LEGAL_FORM_WORDS = frozenset(
    {
        "pvt",
        "private",
        "ltd",
        "limited",
        "llp",
        "inc",
        "incorporated",
        "corp",
        "corporation",
        "llc",
        "plc",
        "gmbh",
        "pte",
        "opc",
        "co",
        "company",
    }
)
_BEFORE_INDIA_KEPT = frozenset({"of", "the", "and", "in", "for", "bank"})


def _fold(text: str) -> str:
    """Lower-case, accent-free text with every run of non-alphanumerics as one space."""
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", ascii_text.casefold().replace("&", " and ")).strip()


def company_key(name: str) -> str:
    """The identity two spellings of one company share ("Meesho India Pvt. Ltd." = "MEESHO")."""
    tokens = _fold(name).split()
    if tokens and tokens[0] == "the":
        tokens = tokens[1:]
    while tokens and tokens[-1] in _LEGAL_FORM_WORDS:
        tokens.pop()
    if len(tokens) > 1 and tokens[-1] == "india" and tokens[-2] not in _BEFORE_INDIA_KEPT:
        tokens.pop()
        while tokens and tokens[-1] in _LEGAL_FORM_WORDS:
            tokens.pop()
    return "".join(tokens)


def source_key(provider: str, workday_host: str | None, board: str) -> str:
    """A board's identity. Lower-cased, so `Meesho` and `meesho` are one board."""
    return f"{provider}:{(workday_host or '').lower()}:{board.lower()}"


# -- the rows -----------------------------------------------------------------------------


def build_row(entry: dict[str, Any]) -> dict[str, Any]:
    """One `external_job_sources` row, as the admin tool leaves one."""
    company = str(entry["company"]).strip()
    enabled = bool(entry["enabled"])
    key = source_key(entry["provider"], entry["workday_host"], entry["board"])
    return {
        # Fixed from the key, so a board has the same id on every environment.
        "id": uuid5(NAMESPACE_URL, f"bharatpath:external-job-source:{key}"),
        "key": key,
        "config": {
            "provider": entry["provider"],
            "company": company,
            "board": entry["board"],
            "workday_host": entry["workday_host"],
            "india_facet": None,
            "publish_description": True,
            "website": None,
        },
        "enabled": enabled,
        # Created at 1; switching a board on is a change.
        "version": 2 if enabled else 1,
        "company_key": company_key(company),
        "website": None,
    }


def seed_rows() -> list[dict[str, Any]]:
    return [build_row(entry) for entry in json.loads(SEED.read_text(encoding="utf-8"))]


_INSERT = sa.text(
    """
    INSERT INTO external_job_sources (id, key, config, enabled, version, company_key, website)
    SELECT CAST(:id AS uuid), CAST(:key AS varchar), CAST(:config AS jsonb),
           CAST(:enabled AS boolean), CAST(:version AS integer),
           CAST(:company_key AS varchar), CAST(:website AS varchar)
    WHERE NOT EXISTS (
        SELECT 1 FROM external_job_sources WHERE lower(key) = CAST(:key AS varchar)
    )
    ON CONFLICT (key) DO NOTHING
    """
)


def seed(bind: sa.Connection) -> int:
    """Insert every board that is not there yet. Returns how many were added."""
    added = 0
    for row in seed_rows():
        result = bind.execute(
            _INSERT,
            {
                **row,
                "id": str(row["id"]),
                "config": json.dumps(row["config"]),
            },
        )
        added += result.rowcount
    return added


def upgrade() -> None:
    seed(op.get_bind())


def downgrade() -> None:
    """Nothing to undo: see the module docstring."""
