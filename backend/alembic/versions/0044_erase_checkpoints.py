"""Erasure names resume checkpoints, and the primary resume key is indexed.

`resume_checkpoints` (0039) holds a candidate's saved profile snapshots, labels
and bookmarks. It is ERASE in `privacy.domain.ERASURE_PLAN`, but
`erase_candidate` did not name it: the rows went only by the cascade from
`resume_versions`, so the erasure manifest never counted them. This is 0038's
function (the latest) plus that delete, before the versions go.

`candidate_profiles.primary_resume_id` (0037) is a foreign key on a growing
table whose parent is deleted, so it gets its index.
"""

import importlib.util
from pathlib import Path

from alembic import op

revision = "0044_erase_checkpoints"
down_revision = "0043_job_editor"
branch_labels = None
depends_on = None


def _previous():
    path = Path(__file__).with_name("0038_score_usage.py")
    spec = importlib.util.spec_from_file_location("_bp_0038_score_usage", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_ANCHOR = "DELETE FROM resume_versions WHERE user_id = p_user_id;"
_CHECKPOINTS_DELETE = """DELETE FROM resume_checkpoints WHERE user_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT; m := m || jsonb_build_object('resume_checkpoints', n);
          """


def erase_with_resume_checkpoints() -> str:
    source = _previous().erase_with_score_usage()
    assert source.count(_ANCHOR) == 1
    return source.replace(_ANCHOR, _CHECKPOINTS_DELETE + _ANCHOR)


def upgrade() -> None:
    op.execute(erase_with_resume_checkpoints())
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_candidate_profiles_primary_resume_id "
        "ON candidate_profiles (primary_resume_id)"
    )


def downgrade() -> None:
    op.execute(_previous().erase_with_score_usage())
    op.execute("DROP INDEX IF EXISTS ix_candidate_profiles_primary_resume_id")
