"""The largest team someone has managed joins their other Employment answers.

"Languages and leadership" was a section of its own, stored in
`career.work_profile`. The team size moves to `career.details`; one already
there wins. The languages stay where they were typed: they start a resume that
names none (`candidate.preferences.typed_languages`), which its owner reads
before anything is made of it.
"""

from alembic import op

revision = "0060_team_size_in_employment"
down_revision = "0059_both_interview_kinds"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Only a number the profile would accept: one it refuses would stop the
    # whole profile from opening.
    op.execute("""
    UPDATE candidate_profiles SET career = jsonb_set(career, '{details}',
      jsonb_build_object('team_size_managed', career#>'{work_profile,team_size_managed}')
        || coalesce(career->'details', '{}'::jsonb))
    WHERE CASE WHEN jsonb_typeof(career#>'{work_profile,team_size_managed}') = 'number'
      THEN (career#>>'{work_profile,team_size_managed}')::numeric BETWEEN 0 AND 100000
        AND mod((career#>>'{work_profile,team_size_managed}')::numeric, 1) = 0
      ELSE false END
    """)
    op.execute("""
    UPDATE candidate_profiles SET career = CASE
      WHEN (career->'work_profile') - 'team_size_managed' = '{}'::jsonb THEN career - 'work_profile'
      ELSE career #- '{work_profile,team_size_managed}' END
    WHERE jsonb_typeof(career->'work_profile') = 'object'
    """)


def downgrade() -> None:
    # The code before this refuses a key in `details` that it does not know.
    op.execute("""
    UPDATE candidate_profiles SET career = jsonb_set(
      career #- '{details,team_size_managed}', '{work_profile}',
      coalesce(career->'work_profile', '{}'::jsonb)
        || jsonb_build_object('team_size_managed', career#>'{details,team_size_managed}'))
    WHERE jsonb_typeof(career->'details') = 'object'
      AND jsonb_exists(career->'details', 'team_size_managed')
    """)
