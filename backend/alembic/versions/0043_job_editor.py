"""Keep draft status and job edit history separate from public details."""

from alembic import op

revision = "0043_job_editor"
down_revision = "0042_external_job_sources"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE jobs ADD COLUMN IF NOT EXISTS editor_state jsonb NOT NULL DEFAULT '{}'::jsonb"
    )


def downgrade() -> None:
    # Preserve draft locks and history across redeploys.
    pass
