"""Create and seed the Government Jobs Bulletin source directory."""

import json
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import insert

revision = "0037_government_job_sources"
down_revision = "0036_merge_external_jobs_uat"
branch_labels = None
depends_on = None

TABLE = "government_job_sources"
SEED = Path(__file__).resolve().parents[2] / "data" / "0037_government_job_sources.json"


def upgrade() -> None:
    bind = op.get_bind()
    if not sa.inspect(bind).has_table(TABLE):
        op.create_table(
            TABLE,
            sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("source_key", sa.String(160), nullable=False, unique=True),
            sa.Column("name", sa.String(200), nullable=False),
            sa.Column("homepage", sa.String(2048), nullable=False),
            sa.Column("state", sa.String(100), nullable=False),
            sa.Column("category", sa.String(100)),
            sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("imports_notices", sa.Boolean(), nullable=False),
            sa.Column(
                "created_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.Column(
                "updated_at",
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.func.now(),
            ),
            sa.UniqueConstraint("homepage", name="uq_government_job_source_homepage"),
        )

    table = sa.table(
        TABLE,
        sa.column("id", sa.Uuid()),
        sa.column("source_key"),
        sa.column("name"),
        sa.column("homepage"),
        sa.column("state"),
        sa.column("category"),
        sa.column("imports_notices", sa.Boolean()),
    )
    rows = json.loads(SEED.read_text(encoding="utf-8"))
    bind.execute(
        insert(table).on_conflict_do_nothing(),
        [
            {"id": uuid5(NAMESPACE_URL, f"bharatpath:government-source:{row['source_key']}"), **row}
            for row in rows
        ],
    )


def downgrade() -> None:
    op.drop_table(TABLE)
