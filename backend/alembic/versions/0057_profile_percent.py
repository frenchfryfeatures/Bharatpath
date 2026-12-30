"""Student profile progress and the version explicitly approved during onboarding."""

from alembic import op

revision = "0057_profile_percent"
down_revision = "0056_merge_referrals_interviews"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE candidate_profiles
        ADD COLUMN IF NOT EXISTS profile_percent integer,
        ADD COLUMN IF NOT EXISTS approved_version_id uuid
            REFERENCES resume_versions(id) ON DELETE SET NULL
    """)
    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_candidate_profiles_approved_version_id
        ON candidate_profiles(approved_version_id)
    """)


def downgrade() -> None:
    op.drop_column("candidate_profiles", "approved_version_id")
    op.drop_column("candidate_profiles", "profile_percent")
