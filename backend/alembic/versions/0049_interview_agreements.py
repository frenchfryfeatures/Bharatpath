"""Remember versioned interview agreements independently of checkout and session start."""

import importlib.util
from pathlib import Path

from alembic import op

revision = "0049_interview_agreements"
down_revision = "0048_video_interviews"
branch_labels = None
depends_on = None


def _previous_erase() -> str:
    path = Path(__file__).with_name("0048_video_interviews.py")
    spec = importlib.util.spec_from_file_location("_bp_video", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.erase_with_video_interviews()


def erase_with_agreements() -> str:
    """0048's erasure, plus the agreements. 0050 builds on this one."""
    anchor = "DELETE FROM interview_video_consents WHERE user_id = p_user_id;"
    previous = _previous_erase()
    assert previous.count(anchor) == 1
    return previous.replace(
        anchor,
        """DELETE FROM interview_agreements WHERE user_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT;
          m := m || jsonb_build_object('interview_agreements', n);
          """
        + anchor,
    )


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS interview_agreements (
          id uuid PRIMARY KEY,
          user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          kind varchar(32) NOT NULL,
          wording_version varchar(64) NOT NULL,
          agreed_at timestamptz NOT NULL DEFAULT now(),
          withdrawn_at timestamptz
        )
    """)
    op.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS uq_interview_agreements_active
        ON interview_agreements (user_id, kind, wording_version) WHERE withdrawn_at IS NULL
    """)
    op.execute("GRANT SELECT, INSERT ON interview_agreements TO bharatpath_app")
    op.execute("REVOKE UPDATE, DELETE ON interview_agreements FROM bharatpath_app")
    op.execute("GRANT UPDATE (withdrawn_at) ON interview_agreements TO bharatpath_app")
    op.execute(erase_with_agreements())


def downgrade() -> None:
    op.execute(_previous_erase())
    op.execute("DROP TABLE IF EXISTS interview_agreements")
