"""Join the course steps (0046-0047) with the notification steps (0046-0049).

The two chains grew apart from `0045_job_ranking` on 2026-12-22: `uat` added
course assessments, course interest and the course reminders; this branch added
delivery rules, campaigns, outcomes and the push library. Both add columns to
`notifications`, and none of them the same one; only the course steps replace
`erase_candidate`. This revision gives `alembic upgrade head` a single head
again, as `0041_merge_resume_builder_uat` did, and a database that has already
run either chain gets the other.
"""

revision = "0050_merge_communications"
down_revision = ("0047_course_engagement", "0049_push_library")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
