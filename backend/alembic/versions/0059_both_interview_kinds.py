"""A job may hold audio and video interview seats, each counted on its own.

Until now the first package fixed a job's kind (`0054_ai_interviews`). A package
and an invitation have always carried their own kind, so no row changes here:

* `guard_ai_interview_write` -- an invitation needs a package of the kind it
  offers, and is counted against those seats alone. A video seat answered in
  audio is still a video seat, so it is `offered_kind` that is counted.
* `jobs_with_ai_interview` -- reads the packages, not the setup. A job with both
  is labelled VIDEO: a student may be asked to go on camera, and may always
  answer with their voice instead.

`ai_interview_setups.kind` stays, holding what was bought first. Nothing reads it.

Revision ID: 0059_both_interview_kinds
Revises: 0056_merge_referrals_interviews
Create Date: 2026-12-26
"""

from __future__ import annotations

from alembic import op
from sqlalchemy import text

revision = "0059_both_interview_kinds"
down_revision = "0056_merge_referrals_interviews"
branch_labels = None
depends_on = None

#: `(one kind per job, both kinds)`, inside the guard as 0054 wrote it. The rest
#: of that function is not repeated here, so it cannot be changed by accident.
_COUNTING = (
    (
        "SELECT 1 FROM ai_interview_setups s\n"
        "               WHERE s.job_id = NEW.job_id AND s.kind = NEW.offered_kind",
        "SELECT 1 FROM ai_interview_packages s\n"
        "               WHERE s.job_id = NEW.job_id AND s.kind = NEW.offered_kind",
    ),
    (
        "FROM ai_interview_packages p WHERE p.job_id = NEW.job_id;",
        "FROM ai_interview_packages p\n"
        "             WHERE p.job_id = NEW.job_id AND p.kind = NEW.offered_kind;",
    ),
    (
        "WHERE i.job_id = NEW.job_id\n               AND (i.state IN",
        "WHERE i.job_id = NEW.job_id AND i.offered_kind = NEW.offered_kind\n"
        "               AND (i.state IN",
    ),
)

_LABEL = """
    CREATE OR REPLACE FUNCTION jobs_with_ai_interview(p_job_ids uuid[])
    RETURNS TABLE (job_id uuid, kind text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$ {select} $$;
"""
_FROM_PACKAGES = """
      SELECT p.job_id, CASE WHEN bool_or(p.kind = 'VIDEO') THEN 'VIDEO' ELSE 'AUDIO' END
        FROM ai_interview_packages p WHERE p.job_id = ANY (p_job_ids) GROUP BY p.job_id
"""
_FROM_SETUP = """
      SELECT s.job_id, s.kind::text FROM ai_interview_setups s WHERE s.job_id = ANY (p_job_ids)
"""


def _guard() -> str:
    found = op.get_bind().scalar(
        text("SELECT pg_get_functiondef('guard_ai_interview_write()'::regprocedure)")
    )
    return str(found)


def upgrade() -> None:
    guard = _guard()
    for before, after in _COUNTING:
        assert guard.count(before) == 1, before
        guard = guard.replace(before, after)
    op.execute(guard)
    op.execute(_LABEL.format(select=_FROM_PACKAGES))


def downgrade() -> None:
    guard = _guard()
    for before, after in _COUNTING:
        assert guard.count(after) == 1, after
        guard = guard.replace(after, before)
    op.execute(guard)
    op.execute(_LABEL.format(select=_FROM_SETUP))
