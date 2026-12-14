"""Screening answers on the application, written once (2026-11-26).

`applications.screening` holds the questions as the candidate was asked them
and their answers, inserted with the row (`applications.service._screening`).
The baseline builds the column from the model on a fresh database, so the
ADD is idempotent; the trigger is new everywhere.

**An answer never changes after it is filed.** The app role may UPDATE an
application (stages, the interview, the hire), so a column grant cannot keep
this one fixed. `guard_application_screening` refuses any UPDATE that changes
it, for every writer, the migrator included -- the same reasoning as the
hire-confirmation latches in `guard_application_write`.
"""

from alembic import op

revision = "0028_application_screening"
down_revision = "0027_insights_privacy"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TABLE applications ADD COLUMN IF NOT EXISTS screening jsonb")
    op.execute(
        """
        CREATE OR REPLACE FUNCTION guard_application_screening()
        RETURNS TRIGGER
        SET search_path = public, pg_temp
        AS $$
        BEGIN
          IF NEW.screening IS DISTINCT FROM OLD.screening THEN
            RAISE EXCEPTION 'APPLICATION_GUARD: screening answers are never changed'
              USING ERRCODE = 'check_violation';
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute("DROP TRIGGER IF EXISTS trg_guard_application_screening ON applications")
    op.execute(
        """
        CREATE TRIGGER trg_guard_application_screening
          BEFORE UPDATE OF screening ON applications
          FOR EACH ROW EXECUTE FUNCTION guard_application_screening()
        """
    )


def downgrade():
    op.execute("DROP TRIGGER IF EXISTS trg_guard_application_screening ON applications")
    op.execute("DROP FUNCTION IF EXISTS guard_application_screening()")
    op.execute("ALTER TABLE applications DROP COLUMN IF EXISTS screening")
