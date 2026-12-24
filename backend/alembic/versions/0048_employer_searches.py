"""Private search plans. Never persist prompts, candidate ids or result pages."""

from alembic import op

revision = "0048_employer_searches"
down_revision = "0047_course_engagement"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS employer_searches (
            id uuid PRIMARY KEY,
            tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
            recruiter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            filters jsonb NOT NULL,
            saved boolean NOT NULL DEFAULT false,
            created_at timestamptz NOT NULL DEFAULT now()
        )
    """)
    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_employer_search_owner
        ON employer_searches (tenant_id, recruiter_id, created_at)
    """)
    op.execute("ALTER TABLE employer_searches ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE employer_searches FORCE ROW LEVEL SECURITY")
    op.execute("DROP POLICY IF EXISTS employer_searches_tenant_isolation ON employer_searches")
    op.execute("""
        CREATE POLICY employer_searches_tenant_isolation ON employer_searches
        USING (
            tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
            AND recruiter_id = NULLIF(current_setting('app.search_owner', true), '')::uuid
        )
    """)
    op.execute("REVOKE ALL ON employer_searches FROM bharatpath_app")
    op.execute("GRANT SELECT, INSERT, UPDATE(saved), DELETE ON employer_searches TO bharatpath_app")


def downgrade() -> None:
    op.execute("DROP TABLE employer_searches")
