"""Owner-scoped ranking receipts and a rebuildable public semantic index."""

import importlib.util
from pathlib import Path

from alembic import op

revision = "0045_job_ranking"
down_revision = "0044_erase_checkpoints"
branch_labels = None
depends_on = None


def prior():
    spec = importlib.util.spec_from_file_location(
        "bp44", Path(__file__).with_name("0044_erase_checkpoints.py")
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.erase_with_resume_checkpoints()


def erase_with_job_exposures():
    """`erase_candidate` as this revision leaves it, so a later one can build on
    it instead of on `prior()` and lose the `job_exposures` delete."""
    anchor = "DELETE FROM resume_versions WHERE user_id = p_user_id;"
    sql = prior()
    assert sql.count(anchor) == 1
    return sql.replace(
        anchor,
        """DELETE FROM job_exposures WHERE candidate_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT; m := m || jsonb_build_object('job_exposures', n);
          DELETE FROM resume_versions WHERE user_id = p_user_id;""",
    )


def upgrade():
    op.execute("""CREATE TABLE IF NOT EXISTS job_exposures (
        id uuid PRIMARY KEY, candidate_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        listing_id uuid, company_key varchar(80) NOT NULL, batch_id uuid NOT NULL,
        position integer NOT NULL, surface varchar(32) NOT NULL, version varchar(32) NOT NULL,
        external boolean NOT NULL, features jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        seen_at timestamptz, opened_at timestamptz, feedback varchar(20))""")
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_job_exposure_owner ON job_exposures(candidate_id,created_at)"
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_job_exposure_expiry ON job_exposures(created_at)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_job_exposure_listing ON job_exposures(listing_id)")
    op.execute("""CREATE TABLE IF NOT EXISTS job_vectors (
        listing_id uuid PRIMARY KEY, digest varchar(64) NOT NULL, embedding text NOT NULL,
        indexed_at timestamptz NOT NULL DEFAULT now())""")
    op.execute("ALTER TABLE job_exposures ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE job_exposures FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY exposure_owner ON job_exposures USING (candidate_id=current_candidate_id()) WITH CHECK (candidate_id=current_candidate_id())"
    )
    op.execute("GRANT SELECT,INSERT,UPDATE,DELETE ON job_exposures TO bharatpath_app")
    op.execute("REVOKE ALL ON job_vectors FROM bharatpath_app")
    op.execute("GRANT SELECT ON job_vectors TO bharatpath_app")
    op.execute("GRANT SELECT,DELETE ON job_exposures TO bharatpath_admin")
    op.execute("GRANT SELECT,INSERT,UPDATE,DELETE ON job_vectors TO bharatpath_admin")
    op.execute(erase_with_job_exposures())


def downgrade():
    op.execute(prior())
    op.drop_table("job_exposures")
    op.drop_table("job_vectors")
