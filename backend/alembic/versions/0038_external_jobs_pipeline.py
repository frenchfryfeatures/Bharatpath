"""External jobs: more sources, one job once, no onboarded companies, staff-managed listings.

* `external_job_sources` gains the company's comparable name, its website, and the
  block that keeps an approved BharatPath employer's career board out.
* `external_jobs` gains the fingerprint and apply key that decide whether two
  sources list one job, the origin (read or written by staff), an edit lock and a
  soft delete.
* `external_places` is the set of Indian cities the sources have shown us.
* `onboarded_employer_names()` is how the ingest session reads employers. `employers`
  is under FORCE row-level security, so a plain SELECT from a session with no tenant
  bound returns nothing and nothing would ever be blocked -- it fails silent. The
  function returns names and websites only, never a tenant id.

A fresh database builds these tables from the current models, so every step here
checks before it changes anything.
"""

import sqlalchemy as sa
from alembic import op

from app.modules.external_jobs import domain
from app.modules.external_jobs.models import ExternalPlace

revision = "0038_external_jobs_pipeline"
down_revision = "0037_government_job_sources"
branch_labels = None
depends_on = None

APP_ROLE = "bharatpath_app"
SOURCES = "external_job_sources"
JOBS = "external_jobs"
RUNS = "external_job_runs"


def _columns(table: str) -> set[str]:
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns(table)}


def _add(table: str, column: sa.Column) -> None:  # type: ignore[type-arg]
    if column.name not in _columns(table):
        op.add_column(table, column)


def upgrade() -> None:
    bind = op.get_bind()
    _add(SOURCES, sa.Column("company_key", sa.String(200), nullable=False, server_default=""))
    _add(SOURCES, sa.Column("website", sa.String(255)))
    _add(SOURCES, sa.Column("blocked", sa.Boolean(), nullable=False, server_default=sa.false()))
    _add(SOURCES, sa.Column("blocked_by", sa.String(255)))
    _add(SOURCES, sa.Column("employer_match_override", sa.String(12)))
    op.execute(
        f"CREATE INDEX IF NOT EXISTS ix_{SOURCES}_company_key ON {SOURCES} (company_key)"
    )

    _add(JOBS, sa.Column("fingerprint", sa.String(40), nullable=False, server_default=""))
    _add(JOBS, sa.Column("apply_key", sa.String(40), nullable=False, server_default=""))
    _add(JOBS, sa.Column("rank", sa.SmallInteger(), nullable=False, server_default="10"))
    _add(
        JOBS,
        sa.Column(
            "first_seen_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )
    _add(JOBS, sa.Column("origin", sa.String(8), nullable=False, server_default="import"))
    _add(JOBS, sa.Column("admin_edited", sa.Boolean(), nullable=False, server_default=sa.false()))
    _add(JOBS, sa.Column("deleted_at", sa.DateTime(timezone=True)))
    op.execute(f"CREATE INDEX IF NOT EXISTS ix_{JOBS}_fingerprint ON {JOBS} (fingerprint)")
    op.execute(f"CREATE INDEX IF NOT EXISTS ix_{JOBS}_apply_key ON {JOBS} (apply_key)")

    _add(RUNS, sa.Column("skipped", sa.Integer(), nullable=False, server_default="0"))
    _add(RUNS, sa.Column("unmatched", sa.dialects.postgresql.JSONB()))

    ExternalPlace.__table__.create(bind, checkfirst=True)  # type: ignore[attr-defined]

    # Backfill what already exists, with the same functions that will write it from now on.
    for source_id, config in bind.execute(
        sa.text(f"SELECT id, config FROM {SOURCES} WHERE company_key = ''")
    ).all():
        key = domain.company_key(str(config.get("company", "")))
        bind.execute(
            sa.text(f"UPDATE {SOURCES} SET company_key = :key WHERE id = :id"),
            {"key": key, "id": source_id},
        )
    rows = bind.execute(
        sa.text(
            f"SELECT j.id, j.title, j.payload, s.company_key FROM {JOBS} j "
            f"JOIN {SOURCES} s ON s.id = j.source_id WHERE j.fingerprint = '' AND j.apply_key = ''"
        )
    ).all()
    for job_id, title, payload, company in rows:
        bind.execute(
            sa.text(f"UPDATE {JOBS} SET fingerprint = :fp, apply_key = :ak WHERE id = :id"),
            {
                "fp": domain.fingerprint(company, title, payload.get("locations") or []),
                "ak": domain.apply_key(payload.get("apply_url")),
                "id": job_id,
            },
        )

    op.execute(
        """
        CREATE OR REPLACE FUNCTION onboarded_employer_names()
        RETURNS TABLE (legal_name text, trade_name text, website text)
        LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $$
          SELECT e.legal_name::text, e.trade_name::text, e.website::text
            FROM employers e
            JOIN tenants t ON t.id = e.tenant_id
           WHERE e.kyb_status = 'APPROVED'
             AND t.status = 'ACTIVE'
             AND t.type = 'EMPLOYER'
        $$;
        """
    )
    # Names and websites of every approved employer: only the application may ask.
    op.execute("REVOKE ALL ON FUNCTION onboarded_employer_names() FROM PUBLIC")
    op.execute(f"GRANT EXECUTE ON FUNCTION onboarded_employer_names() TO {APP_ROLE}")


def downgrade() -> None:
    op.execute("DROP FUNCTION IF EXISTS onboarded_employer_names()")
    ExternalPlace.__table__.drop(op.get_bind(), checkfirst=True)  # type: ignore[attr-defined]
    for table, names in (
        (RUNS, ("skipped", "unmatched")),
        (
            JOBS,
            (
                "fingerprint",
                "apply_key",
                "rank",
                "first_seen_at",
                "origin",
                "admin_edited",
                "deleted_at",
            ),
        ),
        (
            SOURCES,
            ("company_key", "website", "blocked", "blocked_by", "employer_match_override"),
        ),
    ):
        for name in names:
            if name in _columns(table):
                op.drop_column(table, name)
