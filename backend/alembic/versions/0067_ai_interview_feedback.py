"""AI feedback on an employer's AI Interview, for that employer (2026-12-30).

One table, `ai_interview_reviews`: what each answer said, and feedback on it in
words. It is read by the organisation the interview was for and by nobody else,
and it goes with the recordings.

**The database holds the student's side of the bargain.** Interviews started
before today were agreed to with "No computer scores this interview" and nothing
about feedback, so a row for one of them is refused, for every writer. So is one
for an interview that is not finished or whose recordings have gone, and finished
feedback never changes.

`erase_candidate` is replaced: 0066's, plus these rows.
"""

import importlib.util
from pathlib import Path

from alembic import op

revision = "0067_ai_interview_feedback"
down_revision = "0066_erase_employer_blocks"
branch_labels = None
depends_on = None

STATUSES = ("PENDING", "READY", "FAILED")
#: The one wording students had agreed to before they were told of feedback.
BEFORE_FEEDBACK = "placeholder-1-2026-12-24"

_TABLE = """
    CREATE TABLE IF NOT EXISTS ai_interview_reviews (
      interview_id UUID NOT NULL,
      tenant_id UUID NOT NULL,
      candidate_id UUID NOT NULL,
      status VARCHAR(16) NOT NULL,
      failure_reason VARCHAR(32),
      attempts INTEGER DEFAULT 0 NOT NULL,
      busy_until timestamptz,
      heard JSONB DEFAULT '{}'::jsonb NOT NULL,
      ratings JSONB,
      feedback JSONB,
      model_id VARCHAR(128),
      prompt_version VARCHAR(64),
      rubric_version VARCHAR(64),
      finished_at timestamptz,
      id UUID NOT NULL,
      created_at timestamptz DEFAULT now() NOT NULL,
      updated_at timestamptz DEFAULT now() NOT NULL,
      PRIMARY KEY (id),
      CONSTRAINT ck_ai_interview_reviews_status
        CHECK (status IN ('PENDING', 'READY', 'FAILED')),
      CONSTRAINT ck_ai_interview_reviews_outcome CHECK (
        (status = 'READY') = (feedback IS NOT NULL AND ratings IS NOT NULL)
        AND (status = 'FAILED') = (failure_reason IS NOT NULL)
        AND (status = 'PENDING') = (finished_at IS NULL)),
      CONSTRAINT uq_ai_interview_reviews_interview UNIQUE (interview_id),
      CONSTRAINT fk_ai_interview_reviews_interview
        FOREIGN KEY (interview_id, tenant_id, candidate_id)
        REFERENCES ai_interviews (id, tenant_id, candidate_id) ON DELETE CASCADE
    )
"""

_GUARD = f"""
    CREATE OR REPLACE FUNCTION guard_ai_interview_review_write()
    RETURNS TRIGGER
    SET search_path = public, pg_temp
    AS $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM ai_interviews i
         WHERE i.id = NEW.interview_id
           AND i.state = 'SUBMITTED'
           AND i.recordings_deleted_at IS NULL
           AND i.consent_version NOT LIKE '%{BEFORE_FEEDBACK}'
      ) THEN
        RAISE EXCEPTION 'AI_INTERVIEW_GUARD: no feedback without a finished interview whose '
          'student was told of it' USING ERRCODE = 'check_violation';
      END IF;
      IF TG_OP = 'UPDATE' AND (
           OLD.status <> 'PENDING' OR NEW.id <> OLD.id
           OR NEW.interview_id <> OLD.interview_id
           OR NEW.tenant_id <> OLD.tenant_id OR NEW.candidate_id <> OLD.candidate_id
         ) THEN
        RAISE EXCEPTION 'AI_INTERVIEW_GUARD: finished feedback never changes'
          USING ERRCODE = 'check_violation';
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
"""  # noqa: S608 - one frozen constant

_ANCHOR = "DELETE FROM ai_interview_answers WHERE candidate_id = p_user_id;"
_REVIEWS_DELETE = """DELETE FROM ai_interview_reviews WHERE candidate_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT;
          m := m || jsonb_build_object('ai_interview_reviews', n);
          """


def _previous_erase() -> str:
    path = Path(__file__).with_name("0066_erase_employer_blocks.py")
    spec = importlib.util.spec_from_file_location("_bp_0066", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    source: str = module.erase_with_employer_blocks()
    return source


def erase_with_interview_feedback() -> str:
    """The whole function. The next table that holds a person's data builds on this one."""
    previous = _previous_erase()
    assert previous.count(_ANCHOR) == 1
    return previous.replace(_ANCHOR, _REVIEWS_DELETE + _ANCHOR)


def upgrade() -> None:
    op.execute(_TABLE)
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_ai_interview_reviews_interview "
        "ON ai_interview_reviews (interview_id, tenant_id, candidate_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_ai_interview_reviews_tenant "
        "ON ai_interview_reviews (tenant_id)"
    )
    op.execute("ALTER TABLE ai_interview_reviews ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE ai_interview_reviews FORCE ROW LEVEL SECURITY")
    op.execute(
        "DROP POLICY IF EXISTS ai_interview_reviews_tenant_isolation ON ai_interview_reviews"
    )
    # The student has no policy: they are told it goes to the company and not to them.
    op.execute(
        """
        CREATE POLICY ai_interview_reviews_tenant_isolation ON ai_interview_reviews
          USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
          WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
        """
    )
    op.execute(_GUARD)
    op.execute("DROP TRIGGER IF EXISTS trg_guard_ai_interview_review_write ON ai_interview_reviews")
    op.execute(
        "CREATE TRIGGER trg_guard_ai_interview_review_write BEFORE INSERT OR UPDATE "
        "ON ai_interview_reviews FOR EACH ROW EXECUTE FUNCTION guard_ai_interview_review_write()"
    )
    op.execute(erase_with_interview_feedback())


def downgrade() -> None:
    op.execute(_previous_erase())
    op.execute("DROP TABLE IF EXISTS ai_interview_reviews")
    op.execute("DROP FUNCTION IF EXISTS guard_ai_interview_review_write()")
