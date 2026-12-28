"""The draft's starting point, private writing help and unfinished quick build."""

from alembic import op

revision = "0058_draft_source"
down_revision = "0057_profile_percent"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE resume_builder_drafts
        ADD COLUMN IF NOT EXISTS source_version_id uuid
            REFERENCES resume_versions(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS source_hash varchar(64),
        ADD COLUMN IF NOT EXISTS quick_step integer,
        ADD COLUMN IF NOT EXISTS points jsonb,
        ADD COLUMN IF NOT EXISTS points_for varchar(64),
        ADD COLUMN IF NOT EXISTS own_words jsonb
    """)
    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_resume_builder_drafts_source_version_id
        ON resume_builder_drafts(source_version_id)
    """)


def downgrade() -> None:
    for column in (
        "own_words",
        "points_for",
        "points",
        "quick_step",
        "source_hash",
        "source_version_id",
    ):
        op.drop_column("resume_builder_drafts", column)
