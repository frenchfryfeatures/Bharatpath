"""A college reads the resume in use, not only the one last scored (2026-12-29).

`college_student_details` returned the newest confirmed CV. A student who adds a
job has a newer one in use until their next score update, so the college read an
older career than the employers did. It now returns both, and
`college.service` decides, as discovery does: one that would be held back from
employers is held back here too.

The consent words name "your CV" and do not change. Neither does the join.
"""

from alembic import op

revision = "0063_college_current_resume"
down_revision = "0062_others_in_every_entry"
branch_labels = None
depends_on = None

APP_ROLE = "bharatpath_app"
COLLEGE_STUDENT_READS = {"college_student_details": "individually_visible"}

#: 0005's, frozen here as there. A test holds every copy equal to the domain's.
DETAILS_CONSENT_VERSIONS = ("placeholder-2-2026-09-29",)
_VERSIONS_SQL = ", ".join(f"'{v}'" for v in DETAILS_CONSENT_VERSIONS)

_INDIVIDUALLY_VISIBLE_CTE = f"""individually_visible AS (
  SELECT i.candidate_id, i.id AS consent_id, i.granted_at AS visible_since,
         i.consent_version
    FROM student_consents i
    JOIN student_consents r
      ON r.tenant_id = i.tenant_id
     AND r.candidate_id = i.candidate_id
     AND r.scope = 'ROSTER' AND r.revoked_at IS NULL
    JOIN users u
      ON u.id = i.candidate_id AND u.status = 'ACTIVE' AND u.pool = 'CANDIDATE'
   WHERE i.tenant_id = (SELECT bound_college_tenant())
     AND i.scope = 'INDIVIDUAL'
     AND i.revoked_at IS NULL
     AND i.consent_version IN ({_VERSIONS_SQL})
)"""

_BOTH = f"""
        CREATE FUNCTION college_student_details(p_candidate_id uuid)
        RETURNS TABLE (
          consent_id uuid, consent_version text, email text, phone text, city text,
          state_code text, locale text, questionnaire jsonb,
          questionnaire_submitted_at timestamptz, resume_source text, resume_parsed jsonb,
          resume_confirmed_at timestamptz, resume_s3_key text, resume_mime text,
          interviews_completed bigint, resume_id uuid,
          in_use_id uuid, in_use_source text, in_use_parsed jsonb,
          in_use_confirmed_at timestamptz, in_use_s3_key text, in_use_mime text
        )
        LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $$
          WITH {_INDIVIDUALLY_VISIBLE_CTE}
          SELECT v.consent_id, v.consent_version, u.email, u.phone, p.city, p.state_code,
                 u.locale,
                 -- The accessibility answer is promised to employers applied
                 -- to, and to nobody else.
                 COALESCE(q.answers, '{{}}'::jsonb) - 'ACCESSIBILITY_ADJUSTMENTS',
                 q.submitted_at,
                 rv.source, rv.parsed, rv.confirmed_at, rf.s3_key, rf.mime,
                 (SELECT count(*) FROM interview_sessions s
                   WHERE s.user_id = v.candidate_id
                     AND s.state IN ('COMPLETED', 'EVALUATED', 'FAILED')),
                 rv.id, cv.id, cv.source, cv.parsed, cv.confirmed_at, cf.s3_key, cf.mime
            FROM individually_visible v
            JOIN users u ON u.id = v.candidate_id
            LEFT JOIN candidate_profiles p ON p.user_id = v.candidate_id
            LEFT JOIN questionnaire_responses q ON q.user_id = v.candidate_id
            LEFT JOIN LATERAL (
                   SELECT x.id, x.source, x.parsed, x.confirmed_at, x.resume_file_id
                     FROM resume_versions x
                    WHERE x.user_id = v.candidate_id AND x.confirmed_at IS NOT NULL
                    ORDER BY x.confirmed_at DESC, x.id DESC
                    LIMIT 1
                 ) AS rv ON true
            LEFT JOIN resume_files rf ON rf.id = rv.resume_file_id
            LEFT JOIN resume_versions cv
              ON cv.id = p.primary_resume_id AND cv.user_id = v.candidate_id
            LEFT JOIN resume_files cf ON cf.id = cv.resume_file_id
           WHERE v.candidate_id = p_candidate_id
        $$;
"""

#: 0005's, for the way back.
_CONFIRMED_ONLY = f"""
        CREATE FUNCTION college_student_details(p_candidate_id uuid)
        RETURNS TABLE (
          consent_id uuid, consent_version text, email text, phone text, city text,
          state_code text, locale text, questionnaire jsonb,
          questionnaire_submitted_at timestamptz, resume_source text, resume_parsed jsonb,
          resume_confirmed_at timestamptz, resume_s3_key text, resume_mime text,
          interviews_completed bigint
        )
        LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $$
          WITH {_INDIVIDUALLY_VISIBLE_CTE}
          SELECT v.consent_id, v.consent_version, u.email, u.phone, p.city, p.state_code,
                 u.locale,
                 -- The accessibility answer is promised to employers applied
                 -- to, and to nobody else.
                 COALESCE(q.answers, '{{}}'::jsonb) - 'ACCESSIBILITY_ADJUSTMENTS',
                 q.submitted_at,
                 rv.source, rv.parsed, rv.confirmed_at, rf.s3_key, rf.mime,
                 (SELECT count(*) FROM interview_sessions s
                   WHERE s.user_id = v.candidate_id
                     AND s.state IN ('COMPLETED', 'EVALUATED', 'FAILED'))
            FROM individually_visible v
            JOIN users u ON u.id = v.candidate_id
            LEFT JOIN candidate_profiles p ON p.user_id = v.candidate_id
            LEFT JOIN questionnaire_responses q ON q.user_id = v.candidate_id
            LEFT JOIN LATERAL (
                   SELECT x.source, x.parsed, x.confirmed_at, x.resume_file_id
                     FROM resume_versions x
                    WHERE x.user_id = v.candidate_id AND x.confirmed_at IS NOT NULL
                    ORDER BY x.confirmed_at DESC, x.id DESC
                    LIMIT 1
                 ) AS rv ON true
            LEFT JOIN resume_files rf ON rf.id = rv.resume_file_id
           WHERE v.candidate_id = p_candidate_id
        $$;
"""


def _replace(function: str) -> None:
    # The columns it returns change, which CREATE OR REPLACE refuses.
    op.execute("DROP FUNCTION IF EXISTS college_student_details(uuid)")
    op.execute(function)
    op.execute("REVOKE ALL ON FUNCTION college_student_details(uuid) FROM PUBLIC")
    op.execute(f"GRANT EXECUTE ON FUNCTION college_student_details(uuid) TO {APP_ROLE}")


def upgrade() -> None:
    _replace(_BOTH)


def downgrade() -> None:
    _replace(_CONFIRMED_ONLY)
