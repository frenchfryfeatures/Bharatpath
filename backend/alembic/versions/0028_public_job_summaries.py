"""Expose only explicitly public, published job summaries to the website."""

from alembic import op

revision = "0028_public_job_summaries"
down_revision = "0027_insights_privacy"
branch_labels = None
depends_on = None


def upgrade():
    # A narrow projection crosses RLS; no caller may choose a tenant or columns.
    # The migrator owns this function, as with the existing public catalogues.
    op.execute("""
    CREATE FUNCTION public_job_summaries(p_limit integer, p_before timestamptz, p_before_id uuid)
    RETURNS SETOF jsonb LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path = public, pg_temp AS $$
      SELECT jsonb_build_object(
        'id', j.id, 'title', j.title,
        'employer_name', coalesce(nullif(e.trade_name, ''), e.legal_name),
        'employer_type', e.employer_type,
        'industry', coalesce(nullif(j.details->'basics'->>'industry', ''), e.industry),
        'location', j.location, 'work_mode', j.work_mode,
        'experience_min_months', j.experience_min_months,
        'job_type', j.details->'basics'->>'job_type',
        'employment_type', j.details->'basics'->>'employment_type',
        'salary_period', j.details->'compensation'->>'period',
        'salary_min_minor', CASE WHEN coalesce(j.details->'compensation'->>'disclosed', 'true') = 'true' THEN j.salary_min_minor END,
        'salary_max_minor', CASE WHEN coalesce(j.details->'compensation'->>'disclosed', 'true') = 'true' THEN j.salary_max_minor END,
        'skills', j.skills, 'published_at', j.published_at
      )
      FROM jobs j JOIN employers e ON e.tenant_id = j.tenant_id
      JOIN tenants t ON t.id = j.tenant_id
      WHERE j.status = 'PUBLISHED' AND e.kyb_status = 'APPROVED' AND t.status = 'ACTIVE'
        AND coalesce(j.details->'settings'->>'visibility', 'PUBLIC') = 'PUBLIC'
        AND (p_before IS NULL OR (j.published_at, j.id) < (p_before, p_before_id))
      ORDER BY j.published_at DESC, j.id DESC
      LIMIT greatest(1, least(p_limit, 101))
    $$;
    """)
    op.execute(
        "REVOKE ALL ON FUNCTION public_job_summaries(integer, timestamptz, uuid) FROM PUBLIC"
    )
    op.execute(
        "GRANT EXECUTE ON FUNCTION public_job_summaries(integer, timestamptz, uuid) TO bharatpath_app"
    )


def downgrade():
    op.execute("DROP FUNCTION public_job_summaries(integer, timestamptz, uuid)")
