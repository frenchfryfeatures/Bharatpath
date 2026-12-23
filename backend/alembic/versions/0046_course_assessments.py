"""Course assessments: tables, the attempt guard, lesson weights (2026-12-21).

A course can carry assessments after a video, a module or the whole course. A
learner takes one after watching what it covers, and passing every required one
is part of completing the course (`courses/domain.py`, rule version
`lessons-and-assessments-1-2026-12-21`).

* `course_settings` -- per course: how progress is shared out (AUTOMATIC or
  MANUAL marks).
* `course_assessments`, `course_assessment_versions` -- the assessment and its
  append-only definitions (one JSONB document each).
* `course_assessment_attempts`, `course_assessment_answers`,
  `course_assessment_resets` -- what learners did. An attempt is a record.
* `course_lessons.weight` -- shapes the progress percentage in MANUAL mode.

**`guard_course_assessment_attempt` holds what a service cannot be trusted to
hold alone**: an attempt is opened only for a published, active assessment
whose videos the learner watched; once submitted it never changes; and what an
attempt was opened on (the version, the pass line) never changes at the submit.
Every writer is held to it, the migrator included.

New tables are created only when missing: the baseline builds them from the
current models on a fresh database, and this revision then adds the guard and
the grants to both.

`erase_candidate` also deletes a candidate's attempts, answers and resets. It is
built on **0045's** version of the function (which already carries 0044's and
the earlier ones), never on `prior()` of an older revision: replacing the
function from an older base would quietly stop erasing what the newer ones added.

**`course_progress_for(user, course code)` is the one SQL statement of the
progress rule** (`courses.service.course_progress` is the Python one, and
`test_college_course_progress.py` holds the two equal). `college_student_courses`
now returns a `progress_percent` from it, so a college is never shown "100%" for
a learner whose assessments are still to pass; a completion on record reads 100
whatever was added afterwards. The assessment itself -- marks, attempts,
questions -- never reaches a college.
"""

import importlib.util
from pathlib import Path

from alembic import op

revision = "0046_course_assessments"
down_revision = "0045_job_ranking"
branch_labels = None
depends_on = None

APP_ROLE = "bharatpath_app"

#: The college read this revision replaces, and the consent CTE it joins.
#: `test_invariant_09_consent.py` gathers this beside the others.
COLLEGE_STUDENT_READS: dict[str, str] = {"college_student_courses": "individually_visible"}

#: 0005's `DETAILS_CONSENT_VERSIONS`, frozen here as 0017 froze it: the INDIVIDUAL
#: grant must be to the words that name what this function returns.
_DETAILS_VERSIONS_SQL = "'placeholder-2-2026-09-29'"

#: 0005's CTE, exactly: live INDIVIDUAL consent beside a live ROSTER link, for
#: the bound college and an ACTIVE candidate.
_INDIVIDUALLY_VISIBLE_CTE = f"""individually_visible AS (
  SELECT i.candidate_id, i.id AS consent_id, i.granted_at AS visible_since,
         i.consent_version
    FROM student_consents i
    JOIN student_consents r
      ON r.tenant_id = i.tenant_id
     AND r.candidate_id = i.candidate_id
     AND r.scope = 'ROSTER' AND r.revoked_at IS NULL
    JOIN users u
      ON u.id = i.candidate_id AND u.status = 'ACTIVE' AND u.pool = 'CANDIDATE'
   WHERE i.tenant_id = (SELECT bound_college_tenant())
     AND i.scope = 'INDIVIDUAL'
     AND i.revoked_at IS NULL
     AND i.consent_version IN ({_DETAILS_VERSIONS_SQL})
)"""

#: A lesson a candidate can play, as `courses.repository.lessons_for` has it.
_PUBLISHED_LESSON = "m.active AND l.active AND l.media_ready_at IS NOT NULL"

#: `courses.service.course_progress`, in SQL. Items are the published lessons
#: and the required, published, switched-on assessments; each counts 1 in
#: AUTOMATIC and its typed weight in MANUAL (a weight nobody set is the average
#: of those that were, half rounding up, never below 1); the percent is the done
#: weight over the whole, **rounded down** (bigint division truncates; a numeric
#: cast to integer would round half up, which read 66.7 as 67 and failed the
#: equality test), held at 99 until every published lesson
#: is watched (there is at least one) and every required assessment is passed.
COURSE_PROGRESS_FOR = f"""
CREATE OR REPLACE FUNCTION course_progress_for(p_user_id uuid, p_code text)
RETURNS TABLE (
  lessons_total integer, lessons_completed integer,
  assessments_total integer, assessments_passed integer, progress_percent integer
)
LANGUAGE sql STABLE
AS $$
  WITH marks AS (
    SELECT coalesce(
      (SELECT s.marks_mode FROM course_settings s WHERE s.course_code = p_code),
      'AUTOMATIC') AS mode
  ),
  items AS (
    SELECT true AS is_lesson, l.weight AS typed,
           EXISTS (SELECT 1 FROM course_lesson_progress pr
                    WHERE pr.user_id = p_user_id AND pr.lesson_id = l.id
                      AND pr.completed_at IS NOT NULL) AS done
      FROM course_lessons l
      JOIN course_modules m ON m.id = l.module_id
     WHERE m.course_code = p_code AND {_PUBLISHED_LESSON}
    UNION ALL
    SELECT false, a.weight,
           EXISTS (SELECT 1 FROM course_assessment_attempts t
                    WHERE t.user_id = p_user_id AND t.assessment_id = a.id
                      AND t.passed IS TRUE)
      FROM course_assessments a
     WHERE a.course_code = p_code AND a.status = 'PUBLISHED' AND a.active
       AND a.required
  ),
  average AS (
    SELECT CASE WHEN count(typed) = 0 THEN 1
                ELSE greatest(1, (sum(typed)::bigint + count(typed) / 2) / count(typed)) END AS w
      FROM items
  ),
  weighted AS (
    SELECT i.is_lesson, i.done,
           CASE WHEN (SELECT mode FROM marks) = 'MANUAL'
                THEN coalesce(i.typed, (SELECT w FROM average)) ELSE 1 END AS weight
      FROM items i
  ),
  totals AS (
    SELECT count(*) FILTER (WHERE is_lesson) AS n_lessons,
           count(*) FILTER (WHERE is_lesson AND done) AS n_watched,
           count(*) FILTER (WHERE NOT is_lesson) AS n_assessments,
           count(*) FILTER (WHERE NOT is_lesson AND done) AS n_passed,
           coalesce(sum(weight), 0)::bigint AS weight_all,
           coalesce(sum(weight) FILTER (WHERE done), 0)::bigint AS weight_done
      FROM weighted
  )
  SELECT n_lessons::integer, n_watched::integer, n_assessments::integer, n_passed::integer,
         (CASE
            WHEN weight_all = 0 THEN 0
            WHEN n_lessons > 0 AND n_watched >= n_lessons AND n_passed >= n_assessments
              THEN 100 * weight_done / weight_all
            ELSE least(99, 100 * weight_done / weight_all)
          END)::integer
    FROM totals
$$;
"""


def _college_student_courses(*, with_progress: bool) -> str:
    """0005's function, with `progress_percent` when asked for (the downgrade
    asks for 0005's own, which has none)."""
    extra_column = ", progress_percent integer" if with_progress else ""
    extra_select = (
        """,
                 CASE WHEN cc.completed_at IS NOT NULL THEN 100
                      ELSE (SELECT p.progress_percent
                              FROM course_progress_for(v.candidate_id, c.code) p) END"""
        if with_progress
        else ""
    )
    return f"""
        CREATE OR REPLACE FUNCTION college_student_courses(p_candidate_id uuid)
        RETURNS TABLE (
          course_code text, title text, purchased_at timestamptz, lessons_total bigint,
          lessons_completed bigint, completed_at timestamptz{extra_column}
        )
        LANGUAGE sql STABLE SECURITY DEFINER
        SET search_path = public, pg_temp
        AS $$
          WITH {_INDIVIDUALLY_VISIBLE_CTE}
          SELECT c.code, c.title, cp.purchased_at,
                 (SELECT count(*) FROM course_lessons l
                    JOIN course_modules m ON m.id = l.module_id
                   WHERE m.course_code = c.code AND {_PUBLISHED_LESSON}),
                 (SELECT count(*) FROM course_lesson_progress pr
                    JOIN course_lessons l ON l.id = pr.lesson_id
                    JOIN course_modules m ON m.id = l.module_id
                   WHERE pr.user_id = v.candidate_id AND pr.completed_at IS NOT NULL
                     AND m.course_code = c.code AND {_PUBLISHED_LESSON}),
                 cc.completed_at{extra_select}
            FROM individually_visible v
            JOIN course_purchases cp ON cp.user_id = v.candidate_id
            JOIN courses c ON c.id = cp.course_id
            LEFT JOIN course_completions cc
              ON cc.user_id = v.candidate_id AND cc.course_id = cp.course_id
           WHERE v.candidate_id = p_candidate_id
           ORDER BY cp.purchased_at
        $$;
        """


def _replace_college_student_courses(*, with_progress: bool) -> None:
    """The return type changes, so the old function is dropped first, and the
    grants are made again exactly as 0005 made them."""
    op.execute("DROP FUNCTION IF EXISTS college_student_courses(uuid)")
    op.execute(_college_student_courses(with_progress=with_progress))
    op.execute("REVOKE ALL ON FUNCTION college_student_courses(uuid) FROM PUBLIC")
    op.execute(f"GRANT EXECUTE ON FUNCTION college_student_courses(uuid) TO {APP_ROLE}")


def _previous():
    path = Path(__file__).with_name("0045_job_ranking.py")
    spec = importlib.util.spec_from_file_location("_bp_0045_job_ranking", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


#: Where a candidate's course records are deleted; assessments go just before.
_ANCHOR = "DELETE FROM course_lesson_progress WHERE user_id = p_user_id;"
_ASSESSMENTS_DELETE = """DELETE FROM course_assessment_resets WHERE user_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT; m := m || jsonb_build_object('course_assessment_resets', n);
          DELETE FROM course_assessment_answers WHERE attempt_id IN
            (SELECT id FROM course_assessment_attempts WHERE user_id = p_user_id);
          GET DIAGNOSTICS n = ROW_COUNT; m := m || jsonb_build_object('course_assessment_answers', n);
          DELETE FROM course_assessment_attempts WHERE user_id = p_user_id;
          GET DIAGNOSTICS n = ROW_COUNT; m := m || jsonb_build_object('course_assessment_attempts', n);
          """


def erase_with_course_assessments() -> str:
    source = _previous().erase_with_job_exposures()
    assert source.count(_ANCHOR) == 1
    return source.replace(_ANCHOR, _ASSESSMENTS_DELETE + _ANCHOR)


def upgrade() -> None:
    op.execute("""
        CREATE TABLE IF NOT EXISTS course_settings (
          course_code varchar(64) PRIMARY KEY,
          marks_mode varchar(9) NOT NULL DEFAULT 'AUTOMATIC',
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT ck_course_settings_marks_mode
            CHECK (marks_mode IN ('AUTOMATIC', 'MANUAL'))
        )
    """)

    # The rule version is now `lessons-and-assessments-1-2026-12-21`, 36
    # characters, and a completion stores it in a column that held 32: every
    # completion would have failed to insert. Widening a varchar is a catalogue
    # change in Postgres, not a table rewrite, and is a no-op when already wide.
    op.execute("ALTER TABLE course_completions ALTER COLUMN contribution_version TYPE varchar(64)")

    op.execute("ALTER TABLE course_lessons ADD COLUMN IF NOT EXISTS weight integer")
    op.execute("""
        DO $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_course_lessons_weight') THEN
            ALTER TABLE course_lessons ADD CONSTRAINT ck_course_lessons_weight
              CHECK (weight IS NULL OR weight BETWEEN 1 AND 100);
          END IF;
        END $$
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS course_assessments (
          id uuid PRIMARY KEY,
          course_code varchar(64) NOT NULL,
          anchor_kind varchar(8) NOT NULL,
          lesson_id uuid REFERENCES course_lessons(id) ON DELETE RESTRICT,
          module_id uuid REFERENCES course_modules(id) ON DELETE RESTRICT,
          title varchar(200) NOT NULL,
          sort_order integer NOT NULL DEFAULT 0,
          required boolean NOT NULL DEFAULT true,
          pass_percent integer NOT NULL DEFAULT 70,
          max_attempts integer NOT NULL DEFAULT 3,
          cooldown_hours integer NOT NULL DEFAULT 24,
          review_policy varchar(24) NOT NULL DEFAULT 'AFTER_PASS_OR_EXHAUSTED',
          weight integer,
          status varchar(9) NOT NULL DEFAULT 'DRAFT',
          active boolean NOT NULL DEFAULT true,
          created_by uuid REFERENCES users(id) ON DELETE SET NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT ck_course_assessments_anchor CHECK (
            (anchor_kind = 'LESSON' AND lesson_id IS NOT NULL AND module_id IS NULL) OR
            (anchor_kind = 'MODULE' AND module_id IS NOT NULL AND lesson_id IS NULL) OR
            (anchor_kind = 'COURSE' AND lesson_id IS NULL AND module_id IS NULL)),
          CONSTRAINT ck_course_assessments_pass_percent CHECK (pass_percent BETWEEN 1 AND 100),
          CONSTRAINT ck_course_assessments_max_attempts CHECK (max_attempts >= 1),
          CONSTRAINT ck_course_assessments_cooldown CHECK (cooldown_hours >= 0),
          CONSTRAINT ck_course_assessments_weight CHECK (weight IS NULL OR weight BETWEEN 1 AND 100),
          CONSTRAINT ck_course_assessments_status CHECK (status IN ('DRAFT', 'PUBLISHED')),
          CONSTRAINT ck_course_assessments_review_policy CHECK (
            review_policy IN ('NEVER', 'AFTER_PASS_OR_EXHAUSTED', 'AFTER_EVERY_ATTEMPT'))
        )
    """)
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_course_assessments_course "
        "ON course_assessments (course_code, sort_order)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_course_assessments_lesson ON course_assessments (lesson_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_course_assessments_module ON course_assessments (module_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_course_assessments_created_by "
        "ON course_assessments (created_by)"
    )

    op.execute("""
        CREATE TABLE IF NOT EXISTS course_assessment_versions (
          id uuid PRIMARY KEY,
          assessment_id uuid NOT NULL REFERENCES course_assessments(id) ON DELETE RESTRICT,
          version integer NOT NULL,
          definition jsonb NOT NULL,
          created_by uuid REFERENCES users(id) ON DELETE SET NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT uq_course_assessment_versions_number UNIQUE (assessment_id, version)
        )
    """)
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_course_assessment_versions_created_by "
        "ON course_assessment_versions (created_by)"
    )

    op.execute("""
        CREATE TABLE IF NOT EXISTS course_assessment_attempts (
          id uuid PRIMARY KEY,
          user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          assessment_id uuid NOT NULL REFERENCES course_assessments(id) ON DELETE RESTRICT,
          version_id uuid NOT NULL REFERENCES course_assessment_versions(id) ON DELETE RESTRICT,
          number integer NOT NULL,
          pass_percent integer NOT NULL,
          started_at timestamptz NOT NULL DEFAULT now(),
          submitted_at timestamptz,
          marks_awarded integer,
          marks_total integer,
          percent integer,
          passed boolean,
          rule_version varchar(40),
          CONSTRAINT uq_course_assessment_attempts_number UNIQUE (user_id, assessment_id, number),
          CONSTRAINT ck_attempt_settled CHECK (
            (submitted_at IS NULL AND passed IS NULL AND marks_awarded IS NULL
              AND marks_total IS NULL AND percent IS NULL) OR
            (submitted_at IS NOT NULL AND passed IS NOT NULL AND percent IS NOT NULL
              AND marks_total > 0 AND marks_awarded BETWEEN 0 AND marks_total
              AND passed = (marks_awarded * 100 >= pass_percent * marks_total)))
        )
    """)
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_course_assessment_attempts_open "
        "ON course_assessment_attempts (user_id, assessment_id) WHERE submitted_at IS NULL"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_course_assessment_attempts_assessment "
        "ON course_assessment_attempts (assessment_id, submitted_at)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_course_assessment_attempts_version "
        "ON course_assessment_attempts (version_id)"
    )

    op.execute("""
        CREATE TABLE IF NOT EXISTS course_assessment_answers (
          attempt_id uuid NOT NULL REFERENCES course_assessment_attempts(id) ON DELETE CASCADE,
          question_key varchar(64) NOT NULL,
          answer jsonb,
          marks_awarded integer NOT NULL,
          correct boolean NOT NULL,
          PRIMARY KEY (attempt_id, question_key)
        )
    """)

    op.execute("""
        CREATE TABLE IF NOT EXISTS course_assessment_resets (
          id uuid PRIMARY KEY,
          user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          assessment_id uuid NOT NULL REFERENCES course_assessments(id) ON DELETE RESTRICT,
          reset_at timestamptz NOT NULL DEFAULT now(),
          reset_by uuid REFERENCES users(id) ON DELETE SET NULL
        )
    """)
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_course_assessment_resets_learner "
        "ON course_assessment_resets (user_id, assessment_id, reset_at)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_course_assessment_resets_assessment "
        "ON course_assessment_resets (assessment_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_course_assessment_resets_reset_by "
        "ON course_assessment_resets (reset_by)"
    )

    # The guard. Scope is what the completion rule counts: published videos (an
    # active module and lesson, with media that landed). A LESSON anchor names
    # its video, so that one is required whatever its state.
    op.execute("""
        CREATE OR REPLACE FUNCTION guard_course_assessment_attempt()
        RETURNS TRIGGER
        SET search_path = public, pg_temp
        AS $$
        DECLARE
          target course_assessments%ROWTYPE;
          unwatched integer;
        BEGIN
          IF TG_OP = 'INSERT' THEN
            IF NEW.submitted_at IS NOT NULL THEN
              RAISE EXCEPTION 'COURSE_ASSESSMENT_GUARD: an attempt is opened unsubmitted'
                USING ERRCODE = 'check_violation';
            END IF;
            SELECT * INTO target FROM course_assessments WHERE id = NEW.assessment_id;
            IF NOT FOUND OR target.status <> 'PUBLISHED' OR NOT target.active THEN
              RAISE EXCEPTION 'COURSE_ASSESSMENT_GUARD: only a published assessment is attempted'
                USING ERRCODE = 'check_violation';
            END IF;
            IF NOT EXISTS (
              SELECT 1 FROM course_assessment_versions v
               WHERE v.id = NEW.version_id AND v.assessment_id = NEW.assessment_id
            ) THEN
              RAISE EXCEPTION 'COURSE_ASSESSMENT_GUARD: a version of another assessment'
                USING ERRCODE = 'check_violation';
            END IF;
            SELECT count(*) INTO unwatched
              FROM course_lessons l
              JOIN course_modules m ON m.id = l.module_id
             WHERE ((target.anchor_kind = 'LESSON' AND l.id = target.lesson_id)
                 OR (m.active AND l.active AND l.media_ready_at IS NOT NULL AND (
                       (target.anchor_kind = 'MODULE' AND m.id = target.module_id)
                    OR (target.anchor_kind = 'COURSE' AND m.course_code = target.course_code))))
               AND NOT EXISTS (
                 SELECT 1 FROM course_lesson_progress p
                  WHERE p.user_id = NEW.user_id AND p.lesson_id = l.id
                    AND p.completed_at IS NOT NULL);
            IF unwatched > 0 THEN
              RAISE EXCEPTION 'COURSE_ASSESSMENT_GUARD: the videos it follows are not all watched'
                USING ERRCODE = 'check_violation';
            END IF;
            RETURN NEW;
          END IF;

          IF OLD.submitted_at IS NOT NULL THEN
            RAISE EXCEPTION 'COURSE_ASSESSMENT_GUARD: a submitted attempt never changes'
              USING ERRCODE = 'check_violation';
          END IF;
          IF NEW.submitted_at IS NULL THEN
            RAISE EXCEPTION 'COURSE_ASSESSMENT_GUARD: an open attempt can only be submitted'
              USING ERRCODE = 'check_violation';
          END IF;
          IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
             OR NEW.assessment_id IS DISTINCT FROM OLD.assessment_id
             OR NEW.version_id IS DISTINCT FROM OLD.version_id
             OR NEW.number IS DISTINCT FROM OLD.number
             OR NEW.pass_percent IS DISTINCT FROM OLD.pass_percent
             OR NEW.started_at IS DISTINCT FROM OLD.started_at THEN
            RAISE EXCEPTION 'COURSE_ASSESSMENT_GUARD: what an attempt was opened on never changes'
              USING ERRCODE = 'check_violation';
          END IF;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
    """)
    op.execute(
        "DROP TRIGGER IF EXISTS trg_guard_course_assessment_attempt ON course_assessment_attempts"
    )
    op.execute("""
        CREATE TRIGGER trg_guard_course_assessment_attempt
          BEFORE INSERT OR UPDATE ON course_assessment_attempts
          FOR EACH ROW EXECUTE FUNCTION guard_course_assessment_attempt()
    """)

    # Records, not working state. The erasure function deletes attempts (and
    # their answers with them) as SECURITY DEFINER, so the app role never needs
    # DELETE on any of it.
    for table in (
        "course_assessment_versions",
        "course_assessment_answers",
        "course_assessment_resets",
    ):
        op.execute(f"REVOKE UPDATE, DELETE ON {table} FROM {APP_ROLE}")
    op.execute(f"REVOKE DELETE ON course_assessment_attempts FROM {APP_ROLE}")

    op.execute(erase_with_course_assessments())

    op.execute(COURSE_PROGRESS_FOR)
    op.execute("REVOKE ALL ON FUNCTION course_progress_for(uuid, text) FROM PUBLIC")
    op.execute(f"GRANT EXECUTE ON FUNCTION course_progress_for(uuid, text) TO {APP_ROLE}")
    # The console's read-only session shows staff the same percentage.
    op.execute("GRANT EXECUTE ON FUNCTION course_progress_for(uuid, text) TO bharatpath_admin")
    _replace_college_student_courses(with_progress=True)


def downgrade() -> None:
    _replace_college_student_courses(with_progress=False)
    op.execute("DROP FUNCTION IF EXISTS course_progress_for(uuid, text)")
    op.execute(_previous().erase_with_job_exposures())
    op.execute(
        "DROP TRIGGER IF EXISTS trg_guard_course_assessment_attempt ON course_assessment_attempts"
    )
    op.execute("DROP FUNCTION IF EXISTS guard_course_assessment_attempt()")
    for table in (
        "course_assessment_answers",
        "course_assessment_resets",
        "course_assessment_attempts",
        "course_assessment_versions",
        "course_assessments",
        "course_settings",
    ):
        op.execute(f"DROP TABLE IF EXISTS {table}")
    op.execute("ALTER TABLE course_lessons DROP CONSTRAINT IF EXISTS ck_course_lessons_weight")
    op.execute("ALTER TABLE course_lessons DROP COLUMN IF EXISTS weight")
