"""Video interviews: an interview with the camera on (2026-12-23).

* `interview_sessions.mode` -- AUDIO, or VIDEO. Every session before this is
  AUDIO. The session guard is replaced to hold it: it never changes, and a
  VIDEO session starts only from a video purchase, which costs more.
* `interview_video_consents` -- what a student agreed to before their camera was
  used. The app may only withdraw one.
* `interview_photo_sets` -- one answer's photos: how many, what was seen, and
  when they were deleted. No image, and no key: keys follow from the row.

Both tables are created only when missing: the baseline builds them from the
current models on a fresh database, and this revision then makes the grants on
both.

`erase_candidate` also deletes both. It is built on **0047's** version of the
function, never on an older revision's: replacing it from an older base would
quietly stop erasing what the newer ones added.

The switch (`config_values` `interview.video`) is seeded off, so this changes
nothing anyone sees.
"""

import importlib.util
from pathlib import Path

from alembic import op

revision = "0052_video_interviews"
down_revision = "0051_merge_employer_searches"
branch_labels = None
depends_on = None

APP_ROLE = "bharatpath_app"


def _load(name: str):
    path = Path(__file__).with_name(f"{name}.py")
    spec = importlib.util.spec_from_file_location(f"_bp_{name}", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


#: These hang off the session, so they go just before it.
_ANCHOR = "DELETE FROM interview_sessions WHERE user_id = p_user_id;"
_CAMERA_DELETE = """DELETE FROM interview_photo_sets
           WHERE session_id IN (SELECT id FROM interview_sessions WHERE user_id = p_user_id);
          GET DIAGNOSTICS n = ROW_COUNT; m := m || jsonb_build_object('interview_photo_sets', n);
          DELETE FROM interview_video_consents WHERE user_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT;
          m := m || jsonb_build_object('interview_video_consents', n);
          """


def erase_with_video_interviews() -> str:
    source = _load("0047_course_engagement").erase_with_course_engagement()
    assert source.count(_ANCHOR) == 1
    return source.replace(_ANCHOR, _CAMERA_DELETE + _ANCHOR)


#: The live function, patched in place rather than written out a third time:
#: `(what is there, what it becomes)`, each found exactly once.
_GUARD_CHANGES = (
    (
        "OR NEW.session_number <> OLD.session_number",
        "OR NEW.session_number <> OLD.session_number\n             OR NEW.mode <> OLD.mode",
    ),
    (
        "            RETURN NEW;\n          END IF;\n",
        """            IF NEW.mode = 'VIDEO' AND NOT EXISTS (
              SELECT 1 FROM interview_purchases p
                JOIN interview_products i ON i.id = p.product_id
               WHERE p.id = NEW.purchase_id AND i.code = 'VIDEO_INTERVIEW_SESSION'
            ) THEN
              RAISE EXCEPTION 'INTERVIEW_SESSION_GUARD: a video session starts from a video purchase'
                USING ERRCODE = 'check_violation';
            END IF;
            RETURN NEW;
          END IF;
""",
    ),
)


def _guard_sql() -> str:
    """0006's function, which is also the baseline's."""
    captured: list[str] = []
    source = _load("0006_interviews_are_bought")
    real, source.op = source.op, type("Capture", (), {"execute": staticmethod(captured.append)})
    try:
        source.upgrade()
    finally:
        source.op = real
    [guard] = [sql for sql in captured if "FUNCTION guard_interview_session_write" in sql]
    return guard


def guard_with_mode() -> str:
    guard = _guard_sql()
    for old, new in _GUARD_CHANGES:
        assert guard.count(old) == 1, old
        guard = guard.replace(old, new)
    return guard


def upgrade() -> None:
    op.execute(
        "ALTER TABLE interview_sessions "
        "ADD COLUMN IF NOT EXISTS mode varchar(8) NOT NULL DEFAULT 'AUDIO'"
    )
    op.execute("ALTER TABLE interview_sessions DROP CONSTRAINT IF EXISTS ck_interview_sessions_mode")
    op.execute(
        "ALTER TABLE interview_sessions ADD CONSTRAINT ck_interview_sessions_mode "
        "CHECK (mode IN ('AUDIO', 'VIDEO'))"
    )
    op.execute(guard_with_mode())

    op.execute("""
        CREATE TABLE IF NOT EXISTS interview_video_consents (
          id uuid PRIMARY KEY,
          user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          session_id uuid NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
          wording_version varchar(64) NOT NULL,
          agreed_at timestamptz NOT NULL DEFAULT now(),
          withdrawn_at timestamptz,
          CONSTRAINT uq_interview_video_consent_session UNIQUE (session_id)
        )
    """)
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_interview_video_consents_user_id "
        "ON interview_video_consents (user_id)"
    )
    op.execute("""
        CREATE TABLE IF NOT EXISTS interview_photo_sets (
          id uuid PRIMARY KEY,
          session_id uuid NOT NULL REFERENCES interview_sessions(id) ON DELETE CASCADE,
          question_index integer NOT NULL,
          state varchar(16) NOT NULL,
          photo_count integer NOT NULL,
          camera_off_seconds integer NOT NULL DEFAULT 0,
          upload_expires_at timestamptz,
          observations jsonb,
          failure_reason varchar(64),
          provider varchar(64),
          model_id varchar(128),
          prompt_version varchar(64),
          input_tokens integer,
          output_tokens integer,
          created_at timestamptz NOT NULL DEFAULT now(),
          review_asked_at timestamptz,
          settled_at timestamptz,
          photos_deleted_at timestamptz,
          CONSTRAINT uq_interview_photo_set_slot UNIQUE (session_id, question_index),
          CONSTRAINT ck_interview_photo_sets_state CHECK (
            state IN ('UPLOADING', 'STORED', 'REVIEWED', 'FAILED', 'REMOVED')),
          CONSTRAINT ck_interview_photo_sets_index CHECK (
            question_index >= 0 AND question_index < 6),
          CONSTRAINT ck_interview_photo_sets_count CHECK (photo_count BETWEEN 0 AND 36),
          CONSTRAINT ck_interview_photo_sets_camera_off CHECK (
            camera_off_seconds BETWEEN 0 AND 185),
          CONSTRAINT ck_interview_photo_sets_observations CHECK (
            (state = 'REVIEWED') = (observations IS NOT NULL))
        )
    """)
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_interview_photo_sets_not_deleted "
        "ON interview_photo_sets (created_at) WHERE photos_deleted_at IS NULL"
    )

    # Records: a consent is only ever withdrawn, and a set is what says that
    # photos existed. The erasure function deletes both as SECURITY DEFINER.
    op.execute(f"REVOKE UPDATE, DELETE ON interview_video_consents FROM {APP_ROLE}")
    op.execute(f"GRANT UPDATE (withdrawn_at) ON interview_video_consents TO {APP_ROLE}")
    op.execute(f"REVOKE DELETE ON interview_photo_sets FROM {APP_ROLE}")

    op.execute(erase_with_video_interviews())


def downgrade() -> None:
    op.execute(_load("0047_course_engagement").erase_with_course_engagement())
    op.execute(_guard_sql())
    op.execute("DROP TABLE IF EXISTS interview_photo_sets")
    op.execute("DROP TABLE IF EXISTS interview_video_consents")
    op.execute("ALTER TABLE interview_sessions DROP COLUMN IF EXISTS mode")
