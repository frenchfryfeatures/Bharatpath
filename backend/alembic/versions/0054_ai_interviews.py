"""AI Interviews: an employer pays, invites who they passed, and plays the recordings.

Design: `docs/superpowers/specs/2026-12-24-employer-ai-interview-design.md`,
approved 2026-12-24. Seven tables, and the rules money and privacy rest on,
held here for every writer:

* `guard_ai_interview_package` -- a package exists only by its own verified
  payment, for exactly what the checkout showed.
* `guard_ai_interview_question` -- no employer question before a package, and
  never more than six Priority ones.
* `guard_ai_interview_write` -- the states, and **the seats**: an invitation is
  counted against the packages under a per-job lock, so two recruiters pressing
  at once cannot sell one seat twice. Parties are told apart by what is bound,
  as `guard_shortlist_write` does.
* `guard_ai_interview_answer_write` -- a stored recording never changes, and
  no question is skipped.
* `end_ai_interviews_with_application`, `end_ai_interviews_with_job` -- a
  decision, a withdrawal or a closed job ends an unopened invitation and brings
  the day its recordings are deleted forward, whoever wrote it.
* `ai_interview_questions_for`, `jobs_with_ai_interview` -- the two things a
  student may read of what the employer set up, and nothing else.
* `erase_candidate` -- replaced again, on 0053's version.

Revision ID: 0054_ai_interviews
Revises: 0053_interview_agreements
Create Date: 2026-12-24
"""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType

from alembic import op
from sqlalchemy import text

revision = "0054_ai_interviews"
down_revision = "0053_interview_agreements"
branch_labels = None
depends_on = None

APP_ROLE = "bharatpath_app"

#: Under the organisation's row security. `ai_interview_checkouts` is not: a
#: payment settles with no tenant bound, and that row is what names it.
TENANT_TABLES = (
    "ai_interview_packages",
    "ai_interview_setups",
    "ai_interview_questions",
    "ai_interviews",
    "ai_interview_answers",
)

# ---------------------------------------------------------------------------
# Frozen from `ai_interviews.domain`; `test_ai_interviews_migration.py` holds them equal.
# ---------------------------------------------------------------------------
TRANSITIONS = (
    ("INVITED", "CANCELLED"),
    ("INVITED", "DECLINED"),
    ("INVITED", "EXPIRED"),
    ("INVITED", "STARTED"),
    ("STARTED", "SUBMITTED"),
)
INVITABLE_STAGES = ("INTERVIEW", "SHORTLISTED")
QUESTIONS = 6
MAX_PRIORITY = 6
FINISH_HOURS = 24
KEEP_AFTER_DECISION_DAYS = 30
KEEP_AT_MOST_DAYS = 180

_TERMINAL = "'HIRED', 'REJECTED', 'WITHDRAWN', 'EXPIRED'"

PURPOSES = ("SUBSCRIPTION", "COURSE", "INTERVIEW_SESSION", "MANDATE_DEBIT")
ONE_OFF_PURPOSES = ("COURSE", "INTERVIEW_SESSION")
NEW_PURPOSE = "AI_INTERVIEW_PACKAGE"

NEW_PERMISSION = "ai_interviews.watch"

#: Added by `0046_communications`, which read them from the code of the day.
COMMUNICATIONS = (
    "communications.approve",
    "communications.compose",
    "communications.recipients",
    "communications.send",
    "communications.view",
)

_TABLES = (
    """
    CREATE TABLE IF NOT EXISTS ai_interview_products (
      code VARCHAR(64) NOT NULL,
      kind VARCHAR(8) NOT NULL,
      seats INTEGER NOT NULL,
      price_minor INTEGER NOT NULL,
      active BOOLEAN NOT NULL,
      version INTEGER NOT NULL,
      id UUID NOT NULL,
      created_at timestamptz DEFAULT now() NOT NULL,
      updated_at timestamptz DEFAULT now() NOT NULL,
      PRIMARY KEY (id),
      CONSTRAINT ck_ai_interview_products_kind CHECK (kind IN ('AUDIO', 'VIDEO')),
      CONSTRAINT ck_ai_interview_products_positive CHECK (seats > 0 AND price_minor > 0),
      CONSTRAINT uq_ai_interview_product_code_version UNIQUE (code, version)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS ai_interview_checkouts (
      tenant_id UUID NOT NULL,
      job_id UUID NOT NULL,
      product_id UUID NOT NULL,
      kind VARCHAR(8) NOT NULL,
      seats INTEGER NOT NULL,
      price_minor INTEGER NOT NULL,
      shown JSONB NOT NULL,
      created_by UUID NOT NULL,
      created_at timestamptz DEFAULT now() NOT NULL,
      id UUID NOT NULL,
      PRIMARY KEY (id),
      CONSTRAINT fk_ai_interview_checkouts_job_tenant FOREIGN KEY(job_id, tenant_id) REFERENCES
          jobs (id, tenant_id) ON DELETE RESTRICT,
      FOREIGN KEY(tenant_id) REFERENCES tenants (id) ON DELETE RESTRICT,
      FOREIGN KEY(product_id) REFERENCES ai_interview_products (id) ON DELETE RESTRICT,
      FOREIGN KEY(created_by) REFERENCES users (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS ai_interview_packages (
      tenant_id UUID NOT NULL,
      job_id UUID NOT NULL,
      checkout_id UUID NOT NULL,
      payment_id UUID NOT NULL,
      kind VARCHAR(8) NOT NULL,
      seats INTEGER NOT NULL,
      created_at timestamptz DEFAULT now() NOT NULL,
      id UUID NOT NULL,
      PRIMARY KEY (id),
      CONSTRAINT ck_ai_interview_packages_seats CHECK (seats > 0),
      CONSTRAINT uq_ai_interview_package_payment UNIQUE (payment_id),
      CONSTRAINT fk_ai_interview_packages_job_tenant FOREIGN KEY(job_id, tenant_id) REFERENCES jobs
          (id, tenant_id) ON DELETE RESTRICT,
      FOREIGN KEY(tenant_id) REFERENCES tenants (id) ON DELETE RESTRICT,
      FOREIGN KEY(checkout_id) REFERENCES ai_interview_checkouts (id) ON DELETE RESTRICT,
      FOREIGN KEY(payment_id) REFERENCES payments (id) ON DELETE RESTRICT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS ai_interview_setups (
      tenant_id UUID NOT NULL,
      job_id UUID NOT NULL,
      kind VARCHAR(8) NOT NULL,
      language VARCHAR(16) NOT NULL,
      id UUID NOT NULL,
      created_at timestamptz DEFAULT now() NOT NULL,
      updated_at timestamptz DEFAULT now() NOT NULL,
      PRIMARY KEY (id),
      CONSTRAINT ck_ai_interview_setups_kind CHECK (kind IN ('AUDIO', 'VIDEO')),
      CONSTRAINT uq_ai_interview_setup_job UNIQUE (job_id),
      CONSTRAINT fk_ai_interview_setups_job_tenant FOREIGN KEY(job_id, tenant_id) REFERENCES jobs
          (id, tenant_id) ON DELETE RESTRICT,
      FOREIGN KEY(tenant_id) REFERENCES tenants (id) ON DELETE RESTRICT
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS ai_interview_questions (
      tenant_id UUID NOT NULL,
      job_id UUID NOT NULL,
      position INTEGER NOT NULL,
      text VARCHAR(400) NOT NULL,
      priority BOOLEAN NOT NULL,
      created_by UUID NOT NULL,
      created_at timestamptz DEFAULT now() NOT NULL,
      id UUID NOT NULL,
      PRIMARY KEY (id),
      CONSTRAINT uq_ai_interview_question_position UNIQUE (job_id, position),
      CONSTRAINT fk_ai_interview_questions_job_tenant FOREIGN KEY(job_id, tenant_id) REFERENCES
          jobs (id, tenant_id) ON DELETE RESTRICT,
      FOREIGN KEY(tenant_id) REFERENCES tenants (id) ON DELETE RESTRICT,
      FOREIGN KEY(created_by) REFERENCES users (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS ai_interviews (
      tenant_id UUID NOT NULL,
      job_id UUID NOT NULL,
      application_id UUID NOT NULL,
      candidate_id UUID NOT NULL,
      offered_kind VARCHAR(8) NOT NULL,
      state VARCHAR(16) NOT NULL,
      invited_by UUID NOT NULL,
      invited_at timestamptz NOT NULL,
      expires_at timestamptz NOT NULL,
      reminded_at timestamptz,
      kind VARCHAR(8),
      language VARCHAR(16),
      plan JSONB,
      consent_version VARCHAR(64),
      consented_at timestamptz,
      started_at timestamptz,
      finish_by timestamptz,
      submitted_at timestamptz,
      ended_at timestamptz,
      end_reason VARCHAR(32),
      recordings_delete_after timestamptz,
      recordings_deleted_at timestamptz,
      id UUID NOT NULL,
      created_at timestamptz DEFAULT now() NOT NULL,
      updated_at timestamptz DEFAULT now() NOT NULL,
      PRIMARY KEY (id),
      CONSTRAINT ck_ai_interviews_state CHECK (state IN ('INVITED', 'STARTED', 'SUBMITTED',
          'DECLINED', 'CANCELLED', 'EXPIRED')),
      CONSTRAINT ck_ai_interviews_kind CHECK (offered_kind IN ('AUDIO', 'VIDEO') AND (kind IS NULL
          OR kind = offered_kind OR (offered_kind = 'VIDEO' AND kind = 'AUDIO'))),
      CONSTRAINT ck_ai_interviews_started_with_consent CHECK ((state IN ('STARTED', 'SUBMITTED')) =
          (started_at IS NOT NULL) AND (started_at IS NULL OR (kind IS NOT NULL AND plan IS NOT
          NULL AND consent_version IS NOT NULL AND consented_at IS NOT NULL AND finish_by IS NOT
          NULL AND recordings_delete_after IS NOT NULL))),
      CONSTRAINT ck_ai_interviews_submitted CHECK ((state = 'SUBMITTED') = (submitted_at IS NOT
          NULL)),
      CONSTRAINT ck_ai_interviews_end_reason CHECK (end_reason IS NULL OR (state = 'CANCELLED' AND
          end_reason IN ('EMPLOYER', 'JOB_CLOSED', 'APPLICATION_CLOSED'))),
      CONSTRAINT uq_ai_interviews_id_tenant_candidate UNIQUE (id, tenant_id, candidate_id),
      CONSTRAINT fk_ai_interviews_job_tenant FOREIGN KEY(job_id, tenant_id) REFERENCES jobs (id,
          tenant_id) ON DELETE RESTRICT,
      FOREIGN KEY(tenant_id) REFERENCES tenants (id) ON DELETE RESTRICT,
      FOREIGN KEY(application_id) REFERENCES applications (id) ON DELETE CASCADE,
      FOREIGN KEY(candidate_id) REFERENCES users (id) ON DELETE CASCADE,
      FOREIGN KEY(invited_by) REFERENCES users (id)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS ai_interview_answers (
      interview_id UUID NOT NULL,
      tenant_id UUID NOT NULL,
      candidate_id UUID NOT NULL,
      question_index INTEGER NOT NULL,
      prompt VARCHAR(400) NOT NULL,
      source VARCHAR(16) NOT NULL,
      priority BOOLEAN NOT NULL,
      model_id VARCHAR(128),
      prompt_version VARCHAR(64),
      state VARCHAR(16) NOT NULL,
      times_begun INTEGER DEFAULT 0 NOT NULL,
      mime VARCHAR(64),
      size_bytes INTEGER,
      duration_ms INTEGER,
      transcript VARCHAR(20000),
      heard_at timestamptz,
      created_at timestamptz DEFAULT now() NOT NULL,
      stored_at timestamptz,
      id UUID NOT NULL,
      PRIMARY KEY (id),
      CONSTRAINT ck_ai_interview_answers_state CHECK (state IN ('ASKED', 'RECORDED', 'STORED')),
      CONSTRAINT ck_ai_interview_answers_index CHECK (question_index >= 0 AND question_index < 6),
      CONSTRAINT ck_ai_interview_answers_source CHECK (source IN ('EMPLOYER', 'AI') AND (priority =
          false OR source = 'EMPLOYER')),
      CONSTRAINT ck_ai_interview_answers_stored CHECK ((state = 'STORED') = (stored_at IS NOT NULL)
          AND (state <> 'STORED' OR (mime IS NOT NULL AND size_bytes IS NOT NULL AND duration_ms IS
          NOT NULL))),
      CONSTRAINT ck_ai_interview_answers_size CHECK (size_bytes IS NULL OR size_bytes BETWEEN 1 AND
          62914560),
      CONSTRAINT ck_ai_interview_answers_duration CHECK (duration_ms IS NULL OR duration_ms BETWEEN
          1 AND 185000),
      CONSTRAINT uq_ai_interview_answer_slot UNIQUE (interview_id, question_index),
      CONSTRAINT fk_ai_interview_answers_interview FOREIGN KEY(interview_id, tenant_id,
          candidate_id) REFERENCES ai_interviews (id, tenant_id, candidate_id) ON DELETE CASCADE
    )
    """,
)

_INDEXES = (
    "CREATE INDEX IF NOT EXISTS ix_ai_interview_checkouts_job ON ai_interview_checkouts "
    "(job_id, tenant_id, created_at)",
    "CREATE INDEX IF NOT EXISTS ix_ai_interview_checkouts_tenant ON "
    "ai_interview_checkouts (tenant_id)",
    "CREATE INDEX IF NOT EXISTS ix_ai_interview_packages_checkout ON "
    "ai_interview_packages (checkout_id)",
    "CREATE INDEX IF NOT EXISTS ix_ai_interview_packages_job ON ai_interview_packages "
    "(job_id, tenant_id)",
    "CREATE INDEX IF NOT EXISTS ix_ai_interview_packages_tenant ON ai_interview_packages "
    "(tenant_id)",
    "CREATE INDEX IF NOT EXISTS ix_ai_interview_setups_tenant ON ai_interview_setups "
    "(tenant_id)",
    "CREATE INDEX IF NOT EXISTS ix_ai_interview_questions_tenant ON "
    "ai_interview_questions (tenant_id)",
    "CREATE INDEX IF NOT EXISTS ix_ai_interviews_application ON ai_interviews "
    "(application_id)",
    "CREATE INDEX IF NOT EXISTS ix_ai_interviews_candidate ON ai_interviews "
    "(candidate_id, invited_at)",
    "CREATE INDEX IF NOT EXISTS ix_ai_interviews_job ON ai_interviews (job_id, "
    "tenant_id, state)",
    "CREATE INDEX IF NOT EXISTS ix_ai_interviews_open ON ai_interviews (tenant_id, "
    "state) WHERE state IN ('INVITED', 'STARTED')",
    "CREATE INDEX IF NOT EXISTS ix_ai_interviews_tenant ON ai_interviews (tenant_id)",
    "CREATE INDEX IF NOT EXISTS ix_ai_interviews_to_delete ON ai_interviews (tenant_id, "
    "recordings_delete_after) WHERE recordings_deleted_at IS NULL AND "
    "recordings_delete_after IS NOT NULL",
    "CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_interviews_live ON ai_interviews "
    "(application_id) WHERE state IN ('INVITED', 'STARTED', 'SUBMITTED')",
    "CREATE INDEX IF NOT EXISTS ix_ai_interview_answers_interview ON "
    "ai_interview_answers (interview_id, tenant_id, candidate_id)",
    "CREATE INDEX IF NOT EXISTS ix_ai_interview_answers_tenant ON ai_interview_answers "
    "(tenant_id)",
)


def _load(name: str) -> ModuleType:
    path = Path(__file__).with_name(f"{name}.py")
    spec = importlib.util.spec_from_file_location(f"_bp_{name}", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _quoted(values: tuple[str, ...]) -> str:
    return ", ".join(f"'{v}'" for v in values)


def upgrade() -> None:
    # The baseline builds these from the models on a fresh database; an older
    # one gets them here. Everything after the tables is written either way.
    for statement in (*_TABLES, *_INDEXES):
        op.execute(statement)
    _payment_purposes((*PURPOSES, NEW_PURPOSE), (*ONE_OFF_PURPOSES, NEW_PURPOSE))
    # A DB upgraded from the sibling referral branch may already have roles
    # with this permission. The merge revision runs after this constraint.
    permissions = (NEW_PERMISSION,)
    if op.get_bind().scalar(text("SELECT to_regclass('public.referral_journeys') IS NOT NULL")):
        permissions += ("referrals.configure",)
    _staff_permission(permissions)
    _row_level_security()
    _grants()
    _guards()
    _ending_triggers()
    _candidate_reads()
    op.execute(erase_with_ai_interviews())


def downgrade() -> None:
    op.execute(_previous_erase())
    op.execute("DROP TRIGGER IF EXISTS trg_end_ai_interviews_with_application ON applications")
    op.execute("DROP TRIGGER IF EXISTS trg_end_ai_interviews_with_job ON jobs")
    for name in (
        "end_ai_interviews_with_application()",
        "end_ai_interviews_with_job()",
        "ai_interview_questions_for(uuid)",
        "jobs_with_ai_interview(uuid[])",
    ):
        op.execute(f"DROP FUNCTION IF EXISTS {name}")
    for table in (
        "ai_interview_answers",
        "ai_interviews",
        "ai_interview_questions",
        "ai_interview_setups",
        "ai_interview_packages",
        "ai_interview_checkouts",
        "ai_interview_products",
    ):
        op.execute(f"DROP TABLE IF EXISTS {table}")
    for name in (
        "guard_ai_interview_package()",
        "guard_ai_interview_question()",
        "guard_ai_interview_write()",
        "guard_ai_interview_answer_write()",
    ):
        op.execute(f"DROP FUNCTION IF EXISTS {name}")
    op.execute(f"DELETE FROM staff_role_permissions WHERE permission = '{NEW_PERMISSION}'")
    _staff_permission(())
    _payment_purposes(PURPOSES, ONE_OFF_PURPOSES)


# ---------------------------------------------------------------------------
def _payment_purposes(purposes: tuple[str, ...], one_off: tuple[str, ...]) -> None:
    op.execute("ALTER TABLE payments DROP CONSTRAINT IF EXISTS ck_payments_purpose")
    op.execute(
        "ALTER TABLE payments ADD CONSTRAINT ck_payments_purpose "
        f"CHECK (purpose IN ({_quoted(purposes)}))"
    )
    op.execute(
        "ALTER TABLE payments DROP CONSTRAINT IF EXISTS ck_payments_subscription_has_subscriber"
    )
    op.execute(
        "ALTER TABLE payments ADD CONSTRAINT ck_payments_subscription_has_subscriber "
        f"CHECK (purpose IN ({_quoted(one_off)}) OR "
        "(subscriber_type IN ('USER', 'TENANT') AND subscriber_id IS NOT NULL))"
    )


def grantable(new: tuple[str, ...] = (NEW_PERMISSION,)) -> tuple[str, ...]:
    before = _load("0040_job_listing_permissions")
    return (*before.BEFORE, *before.NEW_KEYS, *COMMUNICATIONS, *new)


def _staff_permission(new: tuple[str, ...]) -> None:
    op.execute(
        "ALTER TABLE staff_role_permissions "
        "DROP CONSTRAINT IF EXISTS ck_staff_role_permissions_grantable"
    )
    op.execute(
        "ALTER TABLE staff_role_permissions ADD CONSTRAINT ck_staff_role_permissions_grantable "
        f"CHECK (permission IN ({_quoted(grantable(new))}))"
    )


def _row_level_security() -> None:
    for table in TENANT_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(f"DROP POLICY IF EXISTS {table}_tenant_isolation ON {table}")
        op.execute(
            f"""
            CREATE POLICY {table}_tenant_isolation ON {table}
              USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
              WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
            """
        )
    # The student reads and writes their own rows; the guards say which writes.
    mine = "candidate_id = (SELECT current_candidate_id())"
    for table, verbs in (
        ("ai_interviews", ("SELECT", "UPDATE")),
        ("ai_interview_answers", ("SELECT", "INSERT", "UPDATE")),
    ):
        for verb in verbs:
            name = f"{table}_candidate_{verb.lower()}"
            clause = {
                "SELECT": f"USING ({mine})",
                "INSERT": f"WITH CHECK ({mine})",
                "UPDATE": f"USING ({mine}) WITH CHECK ({mine})",
            }[verb]
            op.execute(f"DROP POLICY IF EXISTS {name} ON {table}")
            op.execute(f"CREATE POLICY {name} ON {table} FOR {verb} {clause}")


def _grants() -> None:
    """What was shown, what was bought and who was invited are records."""
    for table in ("ai_interview_checkouts", "ai_interview_packages"):
        op.execute(f"REVOKE UPDATE, DELETE ON {table} FROM {APP_ROLE}")
    for table in ("ai_interview_products", "ai_interviews", "ai_interview_answers"):
        op.execute(f"REVOKE DELETE ON {table} FROM {APP_ROLE}")
    op.execute(f"REVOKE UPDATE ON ai_interview_questions FROM {APP_ROLE}")
    # Audio or video is fixed for the job by its first package.
    op.execute(f"REVOKE UPDATE, DELETE ON ai_interview_setups FROM {APP_ROLE}")
    op.execute(f"GRANT UPDATE (language, updated_at) ON ai_interview_setups TO {APP_ROLE}")


# ---------------------------------------------------------------------------
def _trigger(table: str, function: str, events: str) -> None:
    name = f"trg_{function}"
    op.execute(f"DROP TRIGGER IF EXISTS {name} ON {table}")
    op.execute(
        f"CREATE TRIGGER {name} BEFORE {events} ON {table} "
        f"FOR EACH ROW EXECUTE FUNCTION {function}()"
    )


def _guards() -> None:
    op.execute(
        f"""
        CREATE OR REPLACE FUNCTION guard_ai_interview_package()
        RETURNS TRIGGER
        SET search_path = public, pg_temp
        AS $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM payments p JOIN ai_interview_checkouts c ON c.id = p.item_id
             WHERE p.id = NEW.payment_id
               AND c.id = NEW.checkout_id
               AND p.purpose = '{NEW_PURPOSE}'
               AND p.status = 'SUCCEEDED'
               AND p.signature_verified_at IS NOT NULL
               AND c.tenant_id = NEW.tenant_id
               AND c.job_id = NEW.job_id
               AND c.kind = NEW.kind
               AND c.seats = NEW.seats
          ) THEN
            RAISE EXCEPTION 'AI_INTERVIEW_GUARD: a package is bought only by its verified payment'
              USING ERRCODE = 'check_violation';
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        """
    )
    _trigger("ai_interview_packages", "guard_ai_interview_package", "INSERT")

    op.execute(
        f"""
        CREATE OR REPLACE FUNCTION guard_ai_interview_question()
        RETURNS TRIGGER
        SET search_path = public, pg_temp
        AS $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM ai_interview_packages p WHERE p.job_id = NEW.job_id) THEN
            RAISE EXCEPTION 'AI_INTERVIEW_GUARD: questions are added after the package is paid for'
              USING ERRCODE = 'check_violation';
          END IF;
          IF NEW.priority AND (
            SELECT count(*) FROM ai_interview_questions q
             WHERE q.job_id = NEW.job_id AND q.priority
          ) >= {MAX_PRIORITY} THEN
            RAISE EXCEPTION 'AI_INTERVIEW_GUARD: at most {MAX_PRIORITY} Priority questions'
              USING ERRCODE = 'check_violation';
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        """
    )
    _trigger("ai_interview_questions", "guard_ai_interview_question", "INSERT")

    pairs = ", ".join(f"('{a}', '{b}')" for a, b in TRANSITIONS)
    op.execute(
        f"""
        CREATE OR REPLACE FUNCTION guard_ai_interview_write()
        RETURNS TRIGGER
        SET search_path = public, pg_temp
        AS $$
        DECLARE
          tenant_bound boolean := NULLIF(current_setting('app.tenant_id', true), '') IS NOT NULL;
          candidate_bound boolean := NOT tenant_bound
            AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL;
          bought integer;
          held integer;
          v_stage text;
          v_job text;
        BEGIN
          IF TG_OP = 'INSERT' THEN
            IF candidate_bound THEN
              RAISE EXCEPTION 'AI_INTERVIEW_GUARD: a student does not invite themselves'
                USING ERRCODE = 'check_violation';
            END IF;
            IF NEW.state <> 'INVITED' OR NEW.expires_at <= NEW.invited_at
               OR NEW.recordings_delete_after IS NOT NULL
               OR NEW.recordings_deleted_at IS NOT NULL THEN
              RAISE EXCEPTION 'AI_INTERVIEW_GUARD: an interview starts as an invitation'
                USING ERRCODE = 'check_violation';
            END IF;
            -- One invitation at a time per job, so the count below is true.
            PERFORM pg_advisory_xact_lock(
              hashtextextended('ai_interview_seats:' || NEW.job_id::text, 0));
            IF NOT EXISTS (
              SELECT 1 FROM applications a JOIN jobs j ON j.id = a.job_id
               WHERE a.id = NEW.application_id AND a.job_id = NEW.job_id
                 AND a.tenant_id = NEW.tenant_id AND a.candidate_id = NEW.candidate_id
                 AND a.stage IN ({_quoted(INVITABLE_STAGES)}) AND j.status <> 'CLOSED'
            ) THEN
              RAISE EXCEPTION 'AI_INTERVIEW_GUARD: only an applicant who was passed is invited'
                USING ERRCODE = 'check_violation';
            END IF;
            IF NOT EXISTS (
              SELECT 1 FROM ai_interview_setups s
               WHERE s.job_id = NEW.job_id AND s.kind = NEW.offered_kind
            ) THEN
              RAISE EXCEPTION 'AI_INTERVIEW_GUARD: the job has no interview of this kind'
                USING ERRCODE = 'check_violation';
            END IF;
            SELECT COALESCE(sum(p.seats), 0) INTO bought
              FROM ai_interview_packages p WHERE p.job_id = NEW.job_id;
            SELECT count(*) INTO held FROM ai_interviews i
             WHERE i.job_id = NEW.job_id
               AND (i.state IN ('STARTED', 'SUBMITTED')
                    OR (i.state = 'INVITED' AND i.expires_at > NEW.invited_at));
            IF held >= bought THEN
              RAISE EXCEPTION 'AI_INTERVIEW_NO_SEATS' USING ERRCODE = 'check_violation';
            END IF;
            RETURN NEW;
          END IF;

          IF NEW.id <> OLD.id OR NEW.tenant_id <> OLD.tenant_id OR NEW.job_id <> OLD.job_id
             OR NEW.application_id <> OLD.application_id OR NEW.candidate_id <> OLD.candidate_id
             OR NEW.offered_kind <> OLD.offered_kind OR NEW.invited_by <> OLD.invited_by
             OR NEW.invited_at <> OLD.invited_at OR NEW.expires_at <> OLD.expires_at THEN
            RAISE EXCEPTION 'AI_INTERVIEW_GUARD: who was invited, by whom and until when never changes'
              USING ERRCODE = 'check_violation';
          END IF;
          IF OLD.started_at IS NOT NULL AND (
               NEW.started_at IS DISTINCT FROM OLD.started_at
               OR NEW.kind IS DISTINCT FROM OLD.kind
               OR NEW.language IS DISTINCT FROM OLD.language
               OR NEW.plan IS DISTINCT FROM OLD.plan
               OR NEW.finish_by IS DISTINCT FROM OLD.finish_by
               OR NEW.consent_version IS DISTINCT FROM OLD.consent_version
               OR NEW.consented_at IS DISTINCT FROM OLD.consented_at) THEN
            RAISE EXCEPTION 'AI_INTERVIEW_GUARD: a started interview keeps its terms'
              USING ERRCODE = 'check_violation';
          END IF;
          -- Recordings are only ever deleted sooner, and once.
          IF OLD.recordings_delete_after IS NOT NULL AND (
               NEW.recordings_delete_after IS NULL
               OR NEW.recordings_delete_after > OLD.recordings_delete_after) THEN
            RAISE EXCEPTION 'AI_INTERVIEW_GUARD: recordings are never kept longer'
              USING ERRCODE = 'check_violation';
          END IF;
          IF OLD.recordings_deleted_at IS NOT NULL
             AND NEW.recordings_deleted_at IS DISTINCT FROM OLD.recordings_deleted_at THEN
            RAISE EXCEPTION 'AI_INTERVIEW_GUARD: deleting the recordings is a latch'
              USING ERRCODE = 'check_violation';
          END IF;

          IF NEW.state = OLD.state THEN
            IF NEW.started_at IS DISTINCT FROM OLD.started_at
               OR NEW.submitted_at IS DISTINCT FROM OLD.submitted_at
               OR NEW.ended_at IS DISTINCT FROM OLD.ended_at
               OR NEW.end_reason IS DISTINCT FROM OLD.end_reason THEN
              RAISE EXCEPTION 'AI_INTERVIEW_GUARD: a time is written only by its own move'
                USING ERRCODE = 'check_violation';
            END IF;
            RETURN NEW;
          END IF;

          IF (OLD.state, NEW.state) NOT IN ({pairs}) THEN
            RAISE EXCEPTION 'AI_INTERVIEW_GUARD: % -> % is not an interview move',
              OLD.state, NEW.state USING ERRCODE = 'check_violation';
          END IF;
          IF (tenant_bound AND NEW.state IN ('STARTED', 'DECLINED'))
             OR (candidate_bound AND NEW.state = 'EXPIRED')
             OR (candidate_bound AND NEW.state = 'CANCELLED' AND NEW.end_reason = 'EMPLOYER')
          THEN
            RAISE EXCEPTION 'AI_INTERVIEW_GUARD: % -> % is not this party''s move',
              OLD.state, NEW.state USING ERRCODE = 'check_violation';
          END IF;

          SELECT a.stage, j.status INTO v_stage, v_job
            FROM applications a JOIN jobs j ON j.id = a.job_id WHERE a.id = NEW.application_id;

          IF NEW.state = 'STARTED' THEN
            IF NEW.started_at > OLD.expires_at THEN
              RAISE EXCEPTION 'AI_INTERVIEW_EXPIRED' USING ERRCODE = 'check_violation';
            END IF;
            IF v_stage IS NULL OR v_stage IN ({_TERMINAL}) OR v_job = 'CLOSED' THEN
              RAISE EXCEPTION 'AI_INTERVIEW_CLOSED' USING ERRCODE = 'check_violation';
            END IF;
            IF NEW.finish_by > NEW.started_at + interval '{FINISH_HOURS} hours'
               OR NEW.recordings_delete_after
                  > NEW.started_at + interval '{KEEP_AT_MOST_DAYS} days' THEN
              RAISE EXCEPTION 'AI_INTERVIEW_GUARD: longer than the student agreed to'
                USING ERRCODE = 'check_violation';
            END IF;
          ELSIF NEW.state = 'SUBMITTED' THEN
            IF NEW.submitted_at < OLD.finish_by AND (
              SELECT count(*) FROM ai_interview_answers w
               WHERE w.interview_id = OLD.id AND w.state = 'STORED'
            ) < {QUESTIONS} THEN
              RAISE EXCEPTION 'AI_INTERVIEW_GUARD: submitted before it was finished'
                USING ERRCODE = 'check_violation';
            END IF;
          ELSIF NEW.state = 'EXPIRED' THEN
            IF NEW.ended_at IS NULL OR NEW.ended_at < OLD.expires_at THEN
              RAISE EXCEPTION 'AI_INTERVIEW_GUARD: an invitation expires after its last day'
                USING ERRCODE = 'check_violation';
            END IF;
          ELSIF NEW.state = 'CANCELLED' THEN
            IF NEW.ended_at IS NULL OR NEW.end_reason IS NULL
               OR (NEW.end_reason = 'JOB_CLOSED' AND v_job IS DISTINCT FROM 'CLOSED')
               OR (NEW.end_reason = 'APPLICATION_CLOSED'
                   AND (v_stage IS NULL OR v_stage NOT IN ({_TERMINAL}))) THEN
              RAISE EXCEPTION 'AI_INTERVIEW_GUARD: a cancelled invitation says truly why'
                USING ERRCODE = 'check_violation';
            END IF;
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        """
    )
    _trigger("ai_interviews", "guard_ai_interview_write", "INSERT OR UPDATE")

    op.execute(
        """
        CREATE OR REPLACE FUNCTION guard_ai_interview_answer_write()
        RETURNS TRIGGER
        SET search_path = public, pg_temp
        AS $$
        DECLARE
          tenant_bound boolean := NULLIF(current_setting('app.tenant_id', true), '') IS NOT NULL;
          v_state text;
          v_deleted timestamptz;
          asked integer;
          unrecorded integer;
        BEGIN
          SELECT i.state, i.recordings_deleted_at INTO v_state, v_deleted
            FROM ai_interviews i WHERE i.id = NEW.interview_id;

          IF TG_OP = 'INSERT' THEN
            IF tenant_bound OR v_state IS DISTINCT FROM 'STARTED' OR v_deleted IS NOT NULL
               OR NEW.state <> 'ASKED' OR NEW.times_begun <> 0 THEN
              RAISE EXCEPTION 'AI_INTERVIEW_GUARD: a question is asked in a started interview'
                USING ERRCODE = 'check_violation';
            END IF;
            SELECT count(*), count(*) FILTER (WHERE w.state = 'ASKED') INTO asked, unrecorded
              FROM ai_interview_answers w WHERE w.interview_id = NEW.interview_id;
            IF NEW.question_index <> asked OR unrecorded > 0 THEN
              RAISE EXCEPTION 'AI_INTERVIEW_GUARD: questions are asked in order, one at a time'
                USING ERRCODE = 'check_violation';
            END IF;
            RETURN NEW;
          END IF;

          IF NEW.id <> OLD.id OR NEW.interview_id <> OLD.interview_id
             OR NEW.tenant_id <> OLD.tenant_id OR NEW.candidate_id <> OLD.candidate_id
             OR NEW.question_index <> OLD.question_index OR NEW.prompt <> OLD.prompt
             OR NEW.source <> OLD.source OR NEW.priority <> OLD.priority
             OR NEW.times_begun < OLD.times_begun THEN
            RAISE EXCEPTION 'AI_INTERVIEW_GUARD: a question asked never changes'
              USING ERRCODE = 'check_violation';
          END IF;

          -- Clearing what was heard is always allowed; so is hearing it later.
          IF NEW.state = OLD.state AND NEW.times_begun = OLD.times_begun
             AND NEW.mime IS NOT DISTINCT FROM OLD.mime
             AND NEW.size_bytes IS NOT DISTINCT FROM OLD.size_bytes
             AND NEW.duration_ms IS NOT DISTINCT FROM OLD.duration_ms
             AND NEW.stored_at IS NOT DISTINCT FROM OLD.stored_at THEN
            IF NEW.transcript IS NOT NULL AND v_state IS DISTINCT FROM 'STARTED' THEN
              RAISE EXCEPTION 'AI_INTERVIEW_GUARD: no transcript outlives the interview'
                USING ERRCODE = 'check_violation';
            END IF;
            RETURN NEW;
          END IF;

          IF OLD.state = 'STORED' THEN
            RAISE EXCEPTION 'AI_INTERVIEW_GUARD: a stored answer never changes'
              USING ERRCODE = 'check_violation';
          END IF;
          IF tenant_bound OR v_state IS DISTINCT FROM 'STARTED' OR v_deleted IS NOT NULL THEN
            RAISE EXCEPTION 'AI_INTERVIEW_GUARD: an answer is given in a started interview'
              USING ERRCODE = 'check_violation';
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        """
    )
    _trigger("ai_interview_answers", "guard_ai_interview_answer_write", "INSERT OR UPDATE")


def _ending_triggers() -> None:
    """Withdrawing, rejecting, hiring, expiring and closing a job are five
    writers in two modules. What each means for an interview is one rule, here.

    SECURITY DEFINER: a student withdrawing may not otherwise touch the row's
    end, and neither party needs to know the other's.
    """
    op.execute(
        f"""
        CREATE OR REPLACE FUNCTION end_ai_interviews_with_application()
        RETURNS TRIGGER
        LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $$
        BEGIN
          UPDATE ai_interviews
             SET state = 'CANCELLED', ended_at = now(), end_reason = 'APPLICATION_CLOSED',
                 updated_at = now()
           WHERE application_id = NEW.id AND state = 'INVITED';
          UPDATE ai_interviews
             SET recordings_delete_after = LEAST(
                   recordings_delete_after,
                   CASE WHEN NEW.stage = 'WITHDRAWN' THEN now()
                        ELSE now() + interval '{KEEP_AFTER_DECISION_DAYS} days' END),
                 updated_at = now()
           WHERE application_id = NEW.id AND started_at IS NOT NULL
             AND recordings_deleted_at IS NULL;
          RETURN NULL;
        END;
        $$;
        """
    )
    op.execute("DROP TRIGGER IF EXISTS trg_end_ai_interviews_with_application ON applications")
    op.execute(
        f"""
        CREATE TRIGGER trg_end_ai_interviews_with_application
          AFTER UPDATE OF stage ON applications
          FOR EACH ROW WHEN (NEW.stage IN ({_TERMINAL}) AND NEW.stage <> OLD.stage)
          EXECUTE FUNCTION end_ai_interviews_with_application()
        """
    )
    op.execute(
        f"""
        CREATE OR REPLACE FUNCTION end_ai_interviews_with_job()
        RETURNS TRIGGER
        LANGUAGE plpgsql SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $$
        BEGIN
          UPDATE ai_interviews
             SET state = 'CANCELLED', ended_at = now(), end_reason = 'JOB_CLOSED',
                 updated_at = now()
           WHERE job_id = NEW.id AND state = 'INVITED';
          UPDATE ai_interviews
             SET recordings_delete_after = LEAST(
                   recordings_delete_after,
                   now() + interval '{KEEP_AFTER_DECISION_DAYS} days'),
                 updated_at = now()
           WHERE job_id = NEW.id AND started_at IS NOT NULL AND recordings_deleted_at IS NULL;
          RETURN NULL;
        END;
        $$;
        """
    )
    op.execute("DROP TRIGGER IF EXISTS trg_end_ai_interviews_with_job ON jobs")
    op.execute(
        """
        CREATE TRIGGER trg_end_ai_interviews_with_job
          AFTER UPDATE OF status ON jobs
          FOR EACH ROW WHEN (NEW.status = 'CLOSED' AND OLD.status <> 'CLOSED')
          EXECUTE FUNCTION end_ai_interviews_with_job()
        """
    )


def _candidate_reads() -> None:
    op.execute(
        """
        CREATE OR REPLACE FUNCTION ai_interview_questions_for(p_interview_id uuid)
        RETURNS TABLE (language text, questions jsonb)
        LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $$
          SELECT s.language::text,
                 COALESCE((
                   SELECT jsonb_agg(
                            jsonb_build_object('text', q.text, 'priority', q.priority)
                            ORDER BY q.position)
                     FROM ai_interview_questions q WHERE q.job_id = i.job_id), '[]'::jsonb)
            FROM ai_interviews i JOIN ai_interview_setups s ON s.job_id = i.job_id
           WHERE i.id = p_interview_id
             AND i.candidate_id = (SELECT current_candidate_id())
             AND i.state = 'INVITED'
        $$;
        """
    )
    # Which jobs carry the label. Audio or video is on the job's public page,
    # so it takes ids from anyone and says nothing about who bought what.
    op.execute(
        """
        CREATE OR REPLACE FUNCTION jobs_with_ai_interview(p_job_ids uuid[])
        RETURNS TABLE (job_id uuid, kind text)
        LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $$
          SELECT s.job_id, s.kind::text FROM ai_interview_setups s WHERE s.job_id = ANY (p_job_ids)
        $$;
        """
    )
    for name in ("ai_interview_questions_for(uuid)", "jobs_with_ai_interview(uuid[])"):
        op.execute(f"REVOKE ALL ON FUNCTION {name} FROM PUBLIC")
        op.execute(f"GRANT EXECUTE ON FUNCTION {name} TO {APP_ROLE}")


# ---------------------------------------------------------------------------
# The erasure cascade, replaced again: 0049's, plus this student's interviews.
# ---------------------------------------------------------------------------
_ANCHOR = "DELETE FROM interview_agreements WHERE user_id = p_user_id;"
_INTERVIEWS_DELETE = """DELETE FROM ai_interview_answers WHERE candidate_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT;
          m := m || jsonb_build_object('ai_interview_answers', n);
          DELETE FROM ai_interviews WHERE candidate_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT;
          m := m || jsonb_build_object('ai_interviews', n);
          """


def _previous_erase() -> str:
    return _load("0053_interview_agreements").erase_with_agreements()


def erase_with_ai_interviews() -> str:
    previous = _previous_erase()
    assert previous.count(_ANCHOR) == 1
    return previous.replace(_ANCHOR, _INTERVIEWS_DELETE + _ANCHOR)
