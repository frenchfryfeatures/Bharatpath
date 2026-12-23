"""Course interest and the weekly course reminders (2026-12-22).

* `course_views` -- that a candidate opened a course they had not bought: first
  and last time, never a count.
* `course_nudges` -- the claim on each reminder, inserted before the message is
  written. Its unique key stops two sweeps sending the same one.
* `notifications.target_id` -- what a message opens when no event caused it. A
  reminder has no event to take the course's id from.

Both tables are created only when missing: the baseline builds them from the
current models on a fresh database, and this revision then makes the grants on
both.

`erase_candidate` also deletes a candidate's views and reminders. It is built on
**0046's** version of the function, never on an older revision's: replacing it
from an older base would quietly stop erasing what the newer ones added.
"""

import importlib.util
from pathlib import Path

from alembic import op

revision = "0047_course_engagement"
down_revision = "0046_course_assessments"
branch_labels = None
depends_on = None

APP_ROLE = "bharatpath_app"


def _previous():
    path = Path(__file__).with_name("0046_course_assessments.py")
    spec = importlib.util.spec_from_file_location("_bp_0046_course_assessments", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


#: Where a candidate's course records are deleted; these go just before.
_ANCHOR = "DELETE FROM course_lesson_progress WHERE user_id = p_user_id;"
_ENGAGEMENT_DELETE = """DELETE FROM course_nudges WHERE user_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT; m := m || jsonb_build_object('course_nudges', n);
          DELETE FROM course_views WHERE user_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT; m := m || jsonb_build_object('course_views', n);
          """


def erase_with_course_engagement() -> str:
    source = _previous().erase_with_course_assessments()
    assert source.count(_ANCHOR) == 1
    return source.replace(_ANCHOR, _ENGAGEMENT_DELETE + _ANCHOR)


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS course_views (
          user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          course_code varchar(64) NOT NULL,
          first_viewed_at timestamptz NOT NULL DEFAULT now(),
          last_viewed_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, course_code),
          CONSTRAINT ck_course_views_order CHECK (last_viewed_at >= first_viewed_at)
        )
    """)
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_course_views_course "
        "ON course_views (course_code, first_viewed_at)"
    )
    op.execute("""
        CREATE TABLE IF NOT EXISTS course_nudges (
          id uuid PRIMARY KEY,
          user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          course_code varchar(64) NOT NULL,
          kind varchar(24) NOT NULL,
          anchor_at timestamptz NOT NULL,
          sequence integer NOT NULL,
          rules_version integer NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT uq_course_nudges_claim
            UNIQUE (user_id, course_code, kind, anchor_at, sequence),
          CONSTRAINT ck_course_nudges_kind CHECK (
            kind IN ('COURSE_CONTINUE', 'COURSE_FINISH_CHECKOUT', 'COURSE_VIEWED')),
          CONSTRAINT ck_course_nudges_sequence CHECK (sequence >= 1)
        )
    """)
    op.execute("ALTER TABLE notifications ADD COLUMN IF NOT EXISTS target_id uuid")

    # Records. The erasure function deletes them as SECURITY DEFINER.
    op.execute(f"REVOKE UPDATE, DELETE ON course_nudges FROM {APP_ROLE}")
    op.execute(f"REVOKE DELETE ON course_views FROM {APP_ROLE}")

    op.execute(erase_with_course_engagement())


def downgrade() -> None:
    op.execute(_previous().erase_with_course_assessments())
    op.execute("ALTER TABLE notifications DROP COLUMN IF EXISTS target_id")
    op.execute("DROP TABLE IF EXISTS course_nudges")
    op.execute("DROP TABLE IF EXISTS course_views")
