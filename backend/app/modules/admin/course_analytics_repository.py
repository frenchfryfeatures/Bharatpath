"""admin - data access for one course's analytics (2026-12-22).

Who bought a course, where each person stands, how long they have been away,
and how each lesson, assessment and question is going. Everything here takes
the read-only bypass `reader`; `course_analytics_service` writes the audit row
before it opens one, as every cross-tenant read in the console does.

**One CTE decides who is a learner and which status they hold**, and the list,
the totals and the one-learner page are all built on it, so they cannot
disagree. Its status is `courses.domain.learner_status` and its days are
`courses.domain.days_inactive`, in SQL; an integration test holds each pair
equal. The percentage is `course_progress_for`, the one SQL statement of the
progress rule -- nothing here computes a second one.

* A learner is a *person* and a course is its *code*: someone who bought two
  versions is one row, dated from the first purchase.
* Active candidate accounts only. A suspended or erased person is nobody to
  follow up, and is in neither the list nor the counts.
* Buying is not activity. Activity is the last progress report on a video, or
  an assessment attempt being started or submitted.

**No answer leaves here.** A question is its position and how often it was
answered correctly. Someone who may only view courses cannot read the
questions, so this does not hand them over by another door.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Final

from sqlalchemy.engine import RowMapping
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.listing import Key, Ordering, SortField
from app.modules.admin.domain import PersonSearch
from app.modules.admin.repository import _CANDIDATE_PHONE, _by, _one, _person_where, _rows
from app.modules.courses.domain import INACTIVE_AFTER_DAYS

_ID: Final = Key("id", "uuid", "id")

#: How the learners list may be sorted. The router's `Literal` is held equal
#: to these keys by `test_admin_list_sorts.py`; the first is the default.
COURSE_LEARNER_SORTS: dict[str, SortField] = {
    "purchased_at": _by(Key("purchased_at", "timestamptz", "purchased_at"), _ID, order="desc"),
    # Someone who never opened the course has no activity, and sorts last
    # whichever way: the question this sort answers is who stopped, and when.
    "last_activity_at": _by(
        Key("last_activity_at", "timestamptz", "last_activity_at", nullable=True),
        _ID,
        order="asc",
    ),
    "percent": _by(Key("percent", "integer", "percent"), _ID, order="desc"),
    "full_name": _by(Key("full_name", "text", "full_name", nullable=True), _ID, order="asc"),
}

#: A lesson a candidate can play: `courses.repository.lessons_for`, in SQL.
_PUBLISHED_LESSON: Final = "m.active AND l.active AND l.media_ready_at IS NOT NULL"

#: Everyone who bought the course under any version, and still has an account.
_BOUGHT: Final = """
    bought AS (
        SELECT cp.user_id, min(cp.purchased_at) AS purchased_at
          FROM course_purchases cp
          JOIN courses c ON c.id = cp.course_id
          JOIN users u ON u.id = cp.user_id
         WHERE c.code = :code AND u.pool = 'CANDIDATE' AND u.status = 'ACTIVE'
           AND (CAST(:only_user AS uuid) IS NULL OR cp.user_id = CAST(:only_user AS uuid))
         GROUP BY cp.user_id
    )
"""

_LEARNERS_CTE: Final = f"""
    WITH {_BOUGHT}, activity AS (
        SELECT moment.user_id, max(moment.at) AS last_activity_at
          FROM (
            SELECT pr.user_id, pr.updated_at AS at
              FROM course_lesson_progress pr
              JOIN course_lessons l ON l.id = pr.lesson_id
              JOIN course_modules m ON m.id = l.module_id
             WHERE m.course_code = :code
            UNION ALL
            SELECT t.user_id, greatest(t.started_at, t.submitted_at)
              FROM course_assessment_attempts t
              JOIN course_assessments a ON a.id = t.assessment_id
             WHERE a.course_code = :code
          ) moment
         GROUP BY moment.user_id
    ), completions AS (
        SELECT cc.user_id, min(cc.completed_at) AS completed_at
          FROM course_completions cc
          JOIN courses c ON c.id = cc.course_id
         WHERE c.code = :code
         GROUP BY cc.user_id
    ), taken AS (
        SELECT t.user_id, t.assessment_id, count(*) AS submitted,
               bool_or(t.passed IS TRUE) AS passed,
               bool_or(a.status = 'PUBLISHED' AND a.active) AS live
          FROM course_assessment_attempts t
          JOIN course_assessments a ON a.id = t.assessment_id
         WHERE a.course_code = :code AND t.submitted_at IS NOT NULL
         GROUP BY t.user_id, t.assessment_id
    ), attempts AS (
        SELECT user_id, sum(submitted)::integer AS attempts,
               (count(*) FILTER (WHERE live AND NOT passed))::integer AS assessments_failing
          FROM taken
         GROUP BY user_id
    ), reminded AS (
        SELECT user_id, max(created_at) AS last_nudge_at
          FROM course_nudges WHERE course_code = :code
         GROUP BY user_id
    ), facts AS (
        SELECT b.user_id AS id, b.user_id, b.purchased_at, u.email,
               {_CANDIDATE_PHONE} AS phone, p.full_name,
               act.last_activity_at, cc.completed_at, r.last_nudge_at,
               g.lessons_total, g.lessons_completed, g.assessments_total, g.assessments_passed,
               CASE WHEN cc.completed_at IS NOT NULL THEN 100
                    ELSE g.progress_percent END AS percent,
               COALESCE(att.attempts, 0) AS attempts,
               COALESCE(att.assessments_failing, 0) AS assessments_failing,
               CAST(:now AS timestamptz) - act.last_activity_at AS idle,
               GREATEST(floor(extract(epoch FROM CAST(:now AS timestamptz)
                    - COALESCE(act.last_activity_at, b.purchased_at)) / 86400), 0)::integer
                 AS days_inactive
          FROM bought b
          JOIN users u ON u.id = b.user_id
          LEFT JOIN candidate_profiles p ON p.user_id = b.user_id
          LEFT JOIN activity act ON act.user_id = b.user_id
          LEFT JOIN completions cc ON cc.user_id = b.user_id
          LEFT JOIN attempts att ON att.user_id = b.user_id
          LEFT JOIN reminded r ON r.user_id = b.user_id
         CROSS JOIN LATERAL course_progress_for(b.user_id, :code) g
    ), learners AS (
        SELECT facts.*,
               CASE WHEN completed_at IS NOT NULL THEN 'COMPLETED'
                    WHEN last_activity_at IS NULL THEN 'NOT_STARTED'
                    WHEN idle >= make_interval(days => CAST(:inactive_after AS integer))
                      THEN 'INACTIVE'
                    WHEN idle >= make_interval(days => CAST(:stalled_after AS integer))
                      THEN 'STALLED'
                    ELSE 'IN_PROGRESS' END AS status
          FROM facts
    )
"""  # noqa: S608 - module constants, not values


def _cte_params(
    *, code: str, now: datetime, stalled_after_days: int, only_user: uuid.UUID | None = None
) -> dict[str, Any]:
    return {
        "code": code,
        "now": now,
        "stalled_after": stalled_after_days,
        "inactive_after": INACTIVE_AFTER_DAYS,
        "only_user": only_user,
    }


async def course_title(reader: AsyncSession, *, code: str) -> str | None:
    """The newest version's title, or None when no course has this code."""
    row = await _one(
        reader,
        "SELECT title FROM courses WHERE code = :code ORDER BY version DESC LIMIT 1",
        code=code,
    )
    return None if row is None else str(row["title"])


async def learners(
    reader: AsyncSession,
    *,
    code: str,
    now: datetime,
    stalled_after_days: int,
    statuses: list[str] | None,
    person: PersonSearch,
    ordering: Ordering,
    limit: int,
) -> list[RowMapping]:
    """The people who bought this course, newest purchase first unless sorted
    otherwise."""
    where, person_params = _person_where(
        person, name_sql="full_name", email_sql="email", phone_sql="phone"
    )
    after, after_params = ordering.where()
    return await _rows(
        reader,
        _LEARNERS_CTE  # noqa: S608 - module constants, not values
        + f"""
        SELECT * FROM learners
         WHERE (CAST(:statuses AS text[]) IS NULL
                OR status = ANY(CAST(:statuses AS text[]))){where}
           AND {after}
         ORDER BY {ordering.order_by()}
         LIMIT :limit
        """,  # noqa: S608 - module constants, not values
        **_cte_params(code=code, now=now, stalled_after_days=stalled_after_days),
        statuses=statuses,
        limit=limit,
        **person_params,
        **after_params,
    )


async def learner_row(
    reader: AsyncSession,
    *,
    code: str,
    user_id: uuid.UUID,
    now: datetime,
    stalled_after_days: int,
) -> RowMapping | None:
    """The same row the list shows, for one person; None unless they bought it."""
    return await _one(
        reader,
        _LEARNERS_CTE + "SELECT * FROM learners",  # noqa: S608 - module constants
        **_cte_params(code=code, now=now, stalled_after_days=stalled_after_days, only_user=user_id),
    )


async def status_totals(
    reader: AsyncSession, *, code: str, now: datetime, stalled_after_days: int
) -> RowMapping:
    """How many learners hold each status. The averages are None, not zero,
    when there is nobody to average."""
    row = await _one(
        reader,
        _LEARNERS_CTE  # noqa: S608 - module constants, not values
        + """
        SELECT count(*) AS enrolled,
               count(*) FILTER (WHERE status = 'NOT_STARTED') AS not_started,
               count(*) FILTER (WHERE status = 'IN_PROGRESS') AS in_progress,
               count(*) FILTER (WHERE status = 'STALLED') AS stalled,
               count(*) FILTER (WHERE status = 'INACTIVE') AS inactive,
               count(*) FILTER (WHERE status = 'COMPLETED') AS completed,
               round(avg(percent))::integer AS average_percent,
               round(avg(extract(epoch FROM completed_at - purchased_at) / 86400)
                     FILTER (WHERE completed_at IS NOT NULL), 1) AS average_days_to_complete
          FROM learners
        """,
        **_cte_params(code=code, now=now, stalled_after_days=stalled_after_days),
    )
    assert row is not None  # an aggregate without GROUP BY always has one row
    return row


async def lesson_funnel(reader: AsyncSession, *, code: str) -> list[RowMapping]:
    """Each published lesson in the order it is watched, and how many learners
    opened and finished it."""
    return await _rows(
        reader,
        f"""
        WITH {_BOUGHT}
        SELECT l.id AS lesson_id, l.title, m.id AS module_id, m.title AS module_title,
               count(b.user_id) AS started,
               count(b.user_id) FILTER (WHERE pr.completed_at IS NOT NULL) AS completed
          FROM course_lessons l
          JOIN course_modules m ON m.id = l.module_id
          LEFT JOIN course_lesson_progress pr ON pr.lesson_id = l.id
          LEFT JOIN bought b ON b.user_id = pr.user_id
         WHERE m.course_code = :code AND {_PUBLISHED_LESSON}
         GROUP BY l.id, m.id
         ORDER BY m.sort_order, m.created_at, m.id, l.sort_order, l.created_at, l.id
        """,  # noqa: S608 - module constants, not values
        code=code,
        only_user=None,
    )


async def assessment_stats(reader: AsyncSession, *, code: str) -> list[RowMapping]:
    """Each assessment of the course, a draft included, by *learner*: somebody
    who passed on the third try is one pass, not one in three."""
    return await _rows(
        reader,
        f"""
        WITH {_BOUGHT}, submitted AS (
            SELECT t.assessment_id, t.user_id, t.percent, t.passed,
                   row_number() OVER (PARTITION BY t.assessment_id, t.user_id
                                      ORDER BY t.submitted_at, t.number) AS nth
              FROM course_assessment_attempts t
              JOIN bought b ON b.user_id = t.user_id
             WHERE t.submitted_at IS NOT NULL
        ), per_learner AS (
            SELECT assessment_id, user_id, count(*) AS attempts, max(percent) AS best,
                   min(nth) FILTER (WHERE passed) AS passed_on
              FROM submitted
             GROUP BY assessment_id, user_id
        )
        SELECT a.id AS assessment_id, a.title, a.anchor_kind, a.lesson_id, a.module_id,
               a.required, a.status, a.active, a.pass_percent,
               count(p.user_id) AS learners_attempted, count(p.passed_on) AS learners_passed,
               COALESCE(sum(p.attempts), 0)::integer AS attempts,
               round(avg(p.best))::integer AS average_best_percent,
               round(avg(p.passed_on), 1) AS average_attempts_to_pass
          FROM course_assessments a
          LEFT JOIN per_learner p ON p.assessment_id = a.id
         WHERE a.course_code = :code AND a.active
         GROUP BY a.id
         ORDER BY a.sort_order, a.created_at, a.id
        """,  # noqa: S608 - module constants, not values
        code=code,
        only_user=None,
    )


async def question_stats(reader: AsyncSession, *, code: str) -> list[RowMapping]:
    """How often each question of each assessment's **latest** version was
    answered correctly, over the attempts submitted on that version: an earlier
    version may have asked something else under the same key."""
    return await _rows(
        reader,
        f"""
        WITH {_BOUGHT}, latest AS (
            SELECT DISTINCT ON (v.assessment_id) v.id, v.assessment_id, v.definition
              FROM course_assessment_versions v
              JOIN course_assessments a ON a.id = v.assessment_id
             WHERE a.course_code = :code AND a.active
             ORDER BY v.assessment_id, v.version DESC
        ), answered AS (
            SELECT t.version_id, x.question_key, count(*) AS attempts,
                   count(*) FILTER (WHERE x.correct) AS correct
              FROM course_assessment_attempts t
              JOIN latest v ON v.id = t.version_id
              JOIN bought b ON b.user_id = t.user_id
              JOIN course_assessment_answers x ON x.attempt_id = t.id
             WHERE t.submitted_at IS NOT NULL
             GROUP BY t.version_id, x.question_key
        )
        SELECT v.assessment_id, q.position::integer AS position,
               COALESCE(n.attempts, 0) AS attempts,
               round(100.0 * n.correct / n.attempts)::integer AS correct_rate
          FROM latest v
         CROSS JOIN LATERAL jsonb_array_elements(v.definition->'questions')
                    WITH ORDINALITY AS q(question, position)
          LEFT JOIN answered n
            ON n.version_id = v.id AND n.question_key = q.question->>'key'
         ORDER BY v.assessment_id, q.position
        """,  # noqa: S608 - module constants, not values
        code=code,
        only_user=None,
    )


async def learner_lessons(
    reader: AsyncSession, *, code: str, user_id: uuid.UUID
) -> list[RowMapping]:
    """Every published lesson and how far this person got; an unopened one is
    listed with nothing beside it."""
    return await _rows(
        reader,
        f"""
        SELECT l.id AS lesson_id, l.title, m.title AS module_title, l.duration_seconds,
               COALESCE(pr.furthest_seconds, 0) AS furthest_seconds,
               pr.first_opened_at, pr.completed_at
          FROM course_lessons l
          JOIN course_modules m ON m.id = l.module_id
          LEFT JOIN course_lesson_progress pr ON pr.lesson_id = l.id AND pr.user_id = :user_id
         WHERE m.course_code = :code AND {_PUBLISHED_LESSON}
         ORDER BY m.sort_order, m.created_at, m.id, l.sort_order, l.created_at, l.id
        """,  # noqa: S608 - module constants, not values
        code=code,
        user_id=user_id,
    )


async def learner_attempts(
    reader: AsyncSession, *, code: str, user_id: uuid.UUID
) -> list[RowMapping]:
    """Every attempt this person made, an open one included. The result only:
    what they answered is not read."""
    return await _rows(
        reader,
        """
        SELECT t.id AS attempt_id, t.assessment_id, a.title AS assessment_title, t.number,
               t.started_at, t.submitted_at, t.percent, t.passed, t.pass_percent
          FROM course_assessment_attempts t
          JOIN course_assessments a ON a.id = t.assessment_id
         WHERE a.course_code = :code AND t.user_id = :user_id
         ORDER BY a.sort_order, a.created_at, a.id, t.started_at, t.number
        """,
        code=code,
        user_id=user_id,
    )
