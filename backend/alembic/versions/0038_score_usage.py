"""Reserve monthly score credits and expose only the active seat period."""

from pathlib import Path
from runpy import run_path

from alembic import op

revision = "0038_score_usage"
down_revision = "0037_resume_submissions"
branch_labels = None
depends_on = None


def previous_erasure() -> str:
    previous = run_path(str(Path(__file__).with_name("0034_erase_taxonomy_submissions.py")))
    return previous["erase_with_taxonomy_submissions"]()


def erase_with_score_usage() -> str:
    source = previous_erasure()
    anchor = "DELETE FROM resume_versions WHERE user_id = p_user_id;"
    assert source.count(anchor) == 1
    deletion = """
          DELETE FROM resume_score_usage WHERE user_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT;
          m := m || jsonb_build_object('resume_score_usage', n);
          """
    return source.replace(anchor, deletion + anchor)


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS resume_score_usage (
          version_id uuid PRIMARY KEY REFERENCES resume_versions(id) ON DELETE CASCADE,
          user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          reserved_at timestamptz NOT NULL DEFAULT now(),
          state varchar(10) NOT NULL CHECK (state IN ('PENDING','COMPLETED','FAILED'))
        )
    """)
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_score_usage_user_time ON resume_score_usage(user_id,reserved_at)"
    )
    op.execute("""
        CREATE FUNCTION candidate_score_period(uid uuid)
        RETURNS TABLE(starts timestamptz, ends timestamptz)
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
          SELECT s.current_period_start, s.current_period_end
          FROM subscriptions s
          WHERE s.state IN ('ACTIVE','GRACE') AND s.current_period_start <= now()
            AND s.current_period_end > now()
            AND ((s.subscriber_type='USER' AND s.subscriber_id=uid) OR
                 (s.subscriber_type='TENANT' AND EXISTS (
                   SELECT 1 FROM college_seat_assignments a
                   JOIN student_consents sc ON sc.id=a.consent_id AND sc.revoked_at IS NULL AND sc.scope='ROSTER'
                   JOIN tenants t ON t.id=a.tenant_id AND t.status='ACTIVE'
                   WHERE a.tenant_id=s.subscriber_id AND a.candidate_id=uid AND a.released_at IS NULL
                 )))
          ORDER BY (s.subscriber_type='USER') DESC, s.current_period_end DESC, s.id
          LIMIT 1
        $$
    """)
    op.execute("REVOKE ALL ON FUNCTION candidate_score_period(uuid) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION candidate_score_period(uuid) TO bharatpath_app")

    op.execute(erase_with_score_usage())


def downgrade() -> None:
    op.execute(previous_erasure())
    op.execute("DROP FUNCTION candidate_score_period(uuid)")
    op.drop_table("resume_score_usage")
