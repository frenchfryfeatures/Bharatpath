"""Approved public career boards, external listings and sync history."""

from alembic import op

from app.modules.external_jobs.models import (
    ExternalJob,
    ExternalJobClick,
    ExternalJobRun,
    ExternalSource,
)

revision = "0034_external_jobs"
down_revision = "0033_saved_jobs"
branch_labels = None
depends_on = None

TABLES = (
    ExternalSource.__table__,
    ExternalJob.__table__,
    ExternalJobRun.__table__,
    ExternalJobClick.__table__,
)


def upgrade() -> None:
    for table in TABLES:
        table.create(op.get_bind(), checkfirst=True)


def downgrade() -> None:
    for table in reversed(TABLES):
        table.drop(op.get_bind(), checkfirst=True)
