"""Join the UAT taxonomy and external jobs migration histories."""

revision = "0036_merge_external_jobs_uat"
down_revision = ("0035_taxonomy_neutral_names", "0035_external_click_channels")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
