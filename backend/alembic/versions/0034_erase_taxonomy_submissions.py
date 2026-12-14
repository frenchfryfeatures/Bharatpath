"""Erasure reaches what a candidate typed as "Other" (2026-12-02, BP-38).

`other_submissions` (0023) and `education_other_submissions` (0025) hold the
industry, role, qualification or course a candidate typed into a picker in
their own words, keyed on `user_id`. Neither was in the deletion policy, so an
erasure emptied the `users` row and left the text -- and the link back to the
anchor -- in place, and `test_erasure_plan` failed on two unclassified tables.

Both are now ERASE in `privacy.domain.ERASURE_PLAN` and appear in the export,
so `erase_candidate` is replaced: 0033's, plus the two deletes. An option staff
approved from a submission is the catalogue's and is not touched.
"""

import importlib.util
from pathlib import Path

from alembic import op

revision = "0034_erase_taxonomy_submissions"
down_revision = "0033_saved_jobs"
branch_labels = None
depends_on = None


def _previous():
    path = Path(__file__).with_name("0033_saved_jobs.py")
    spec = importlib.util.spec_from_file_location("_bp_0033_saved_jobs", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


_ANCHOR = "          DELETE FROM resume_versions WHERE user_id = p_user_id;\n"
_SUBMISSIONS_DELETE = """          DELETE FROM other_submissions WHERE user_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT; m := m || jsonb_build_object('other_submissions', n);
          DELETE FROM education_other_submissions WHERE user_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT;
          m := m || jsonb_build_object('education_other_submissions', n);
"""


def erase_with_taxonomy_submissions() -> str:
    source = _previous().erase_with_saved_jobs()
    assert source.count(_ANCHOR) == 1
    return source.replace(_ANCHOR, _SUBMISSIONS_DELETE + _ANCHOR)


def upgrade() -> None:
    op.execute(erase_with_taxonomy_submissions())


def downgrade() -> None:
    op.execute(_previous().erase_with_saved_jobs())
