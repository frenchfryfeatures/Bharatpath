"""A student chooses the language of a practice interview (2026-12-25).

* `interview_sessions.language` -- what it is asked and read aloud in. NULL for
  a session from before this, which goes on following the account. The session
  guard is replaced to hold it: it never changes.
* `interview_session_questions.prompt_in_english` -- what a question asked in
  another language means, so that a question asked in one language is not asked
  again in the next.

Both are added only when missing: the baseline builds them from the current
models on a fresh database. Erasure already deletes both tables' rows.
"""

import importlib.util
from pathlib import Path

from alembic import op

revision = "0051_interview_language"
down_revision = "0050_ai_interviews"
branch_labels = None
depends_on = None


def _guard_before() -> str:
    path = Path(__file__).with_name("0048_video_interviews.py")
    spec = importlib.util.spec_from_file_location("_bp_0048_guard", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.guard_with_mode()


def guard_with_language() -> str:
    """0048's guard, holding the language too. A later revision builds on this."""
    held = "OR NEW.mode <> OLD.mode"
    guard = _guard_before()
    assert guard.count(held) == 1
    return guard.replace(
        held, f"{held}\n             OR NEW.language IS DISTINCT FROM OLD.language"
    )


def upgrade() -> None:
    op.execute("ALTER TABLE interview_sessions ADD COLUMN IF NOT EXISTS language varchar(16)")
    op.execute(
        "ALTER TABLE interview_session_questions "
        "ADD COLUMN IF NOT EXISTS prompt_in_english varchar(1000)"
    )
    op.execute(guard_with_language())


def downgrade() -> None:
    op.execute(_guard_before())
    op.execute("ALTER TABLE interview_session_questions DROP COLUMN IF EXISTS prompt_in_english")
    op.execute("ALTER TABLE interview_sessions DROP COLUMN IF EXISTS language")
