"""Candidate safety controls apply to the entire employer organisation."""

from alembic import op

revision = "0065_candidate_employer_blocks"
down_revision = "0064_college_profile_phone"
branch_labels = None
depends_on = None
APP_ROLE = "bharatpath_app"


def upgrade() -> None:
    op.execute("""
        CREATE TABLE candidate_employer_blocks (
            candidate_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            origin_job_id uuid NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (candidate_id, tenant_id),
            UNIQUE (candidate_id, origin_job_id)
        )
    """)
    op.execute("ALTER TABLE candidate_employer_blocks ENABLE ROW LEVEL SECURITY")
    op.execute("""
        CREATE POLICY own_blocks ON candidate_employer_blocks
        USING (candidate_id = NULLIF(current_setting('app.user_id', true), '')::uuid
               AND NULLIF(current_setting('app.tenant_id', true), '') IS NULL)
    """)
    op.execute(f"GRANT SELECT, INSERT, DELETE ON candidate_employer_blocks TO {APP_ROLE}")
    # The recruiter can check a contact restriction without reading the candidate's list.
    op.execute("""
        CREATE FUNCTION employer_contact_blocked(person uuid, organisation uuid)
        RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
            SELECT EXISTS (SELECT 1 FROM candidate_employer_blocks
                           WHERE candidate_id = person AND tenant_id = organisation)
        $$
    """)
    op.execute("REVOKE ALL ON FUNCTION employer_contact_blocked(uuid,uuid) FROM PUBLIC")
    op.execute(f"GRANT EXECUTE ON FUNCTION employer_contact_blocked(uuid,uuid) TO {APP_ROLE}")
    op.execute("GRANT EXECUTE ON FUNCTION employer_contact_blocked(uuid,uuid) TO bharatpath_admin")


def downgrade() -> None:
    op.execute("DROP FUNCTION employer_contact_blocked(uuid,uuid)")
    op.execute("DROP TABLE candidate_employer_blocks")
