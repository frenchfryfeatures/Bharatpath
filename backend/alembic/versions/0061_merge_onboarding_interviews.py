"""Join the student onboarding to both kinds of AI interview.

Two lines of revisions left `0056`: `0057` to `0059_applications_yesterday` for
the onboarding, and `0059_both_interview_kinds` to `0060` on `uat`. They touch no
column and no function in common, so either may have run first and there is
nothing to redo.
"""

revision = "0061_merge_onboarding_interviews"
down_revision = ("0059_applications_yesterday", "0060_team_size_in_employment")
branch_labels = None
depends_on = None


def upgrade() -> None:
    pass


def downgrade() -> None:
    pass
