"""Join the resume-builder migration history (0036-0040) with UAT's (0036-0040).

The two chains grew apart from `0035_taxonomy_neutral_names`: UAT added staff
access, external jobs, government sources and lower-case email; this branch added
resume-builder styles, submissions, score usage, checkpoints and consolidated
preferences. Neither touches the other's tables. This revision only gives
`alembic upgrade head` a single head again, as `0036_merge_external_jobs_uat` did.
"""

revision = "0041_merge_resume_builder_uat"
down_revision = ("0040_consolidate_preferences", "0040_job_listing_permissions")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
