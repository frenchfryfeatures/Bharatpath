"""Separate the saved resume from scoring and freeze new submissions."""

from alembic import op

revision = "0037_resume_submissions"
down_revision = "0036_resume_builder_styles"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE candidate_profiles ADD COLUMN IF NOT EXISTS primary_resume_id uuid
        REFERENCES resume_versions(id) ON DELETE SET NULL
    """)
    op.execute("ALTER TABLE applications ADD COLUMN IF NOT EXISTS submission jsonb")
    op.execute("""
        CREATE FUNCTION guard_application_submission() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.submission IS DISTINCT FROM OLD.submission THEN
            RAISE EXCEPTION 'Application submissions are immutable';
          END IF;
          RETURN NEW;
        END $$
    """)
    op.execute("""
        CREATE TRIGGER immutable_application_submission BEFORE UPDATE OF submission
        ON applications FOR EACH ROW EXECUTE FUNCTION guard_application_submission()
    """)


def downgrade() -> None:
    op.execute("DROP TRIGGER immutable_application_submission ON applications")
    op.execute("DROP FUNCTION guard_application_submission()")
    op.drop_column("applications", "submission")
    op.drop_column("candidate_profiles", "primary_resume_id")
