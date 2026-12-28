"""How many applications a day had, for the strip on "Your resume".

Applications are under row-level security, so a student's own session counts
only their own. This returns one number about everybody's and nothing else: no
employer, no job, no candidate.
"""

from alembic import op

revision = "0059_applications_yesterday"
down_revision = "0058_draft_source"
branch_labels = None
depends_on = None

APP_ROLE = "bharatpath_app"


def upgrade() -> None:
    op.execute(
        """
        CREATE OR REPLACE FUNCTION applications_sent_on(p_day date)
        RETURNS bigint
        LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $$
          SELECT count(*)
            FROM applications
           WHERE created_at >= p_day::timestamp AT TIME ZONE 'Asia/Kolkata'
             AND created_at < (p_day + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'
        $$;
        """
    )
    op.execute("REVOKE ALL ON FUNCTION applications_sent_on(date) FROM PUBLIC")
    op.execute(f"GRANT EXECUTE ON FUNCTION applications_sent_on(date) TO {APP_ROLE}")


def downgrade() -> None:
    op.execute("DROP FUNCTION IF EXISTS applications_sent_on(date)")
