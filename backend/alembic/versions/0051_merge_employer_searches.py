"""Join the employer searches (0048) with the notification steps (0048-0050).

`uat` added `0048_employer_searches` on 2026-12-23, out of
`0047_course_engagement`, while this branch had already joined the same step to
its own notification chain. The search is one new table that nothing else
touches. This revision gives `alembic upgrade head` a single head again, as
`0050_merge_communications` did, and a database that has already run either
chain gets the other.
"""

revision = "0051_merge_employer_searches"
down_revision = ("0048_employer_searches", "0050_merge_communications")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
