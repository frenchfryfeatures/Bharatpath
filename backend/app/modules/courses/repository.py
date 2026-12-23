"""courses - data access

Catalogue, purchase, completion, +30 contribution.

All database access for this module lives here. Private to the module:
no other module may import it (import-linter contract `module-privacy`).

`course_completions` and `course_purchases` are append-only: an insert and
reads, nothing else, and the app role holds no UPDATE or DELETE on either.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Final

from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.engine import RowMapping
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.courses.models import (
    Course,
    CourseCompletion,
    CourseLesson,
    CourseLessonProgress,
    CourseModule,
    CoursePurchase,
)


async def active_courses(session: AsyncSession) -> list[Course]:
    result = await session.execute(
        select(Course).where(Course.active.is_(True)).order_by(Course.code, Course.version.desc())
    )
    return list(result.scalars())


async def get_course(session: AsyncSession, *, course_id: uuid.UUID) -> Course | None:
    return await session.get(Course, course_id)


async def latest_course_version(session: AsyncSession, *, code: str) -> Course | None:
    result = await session.execute(
        select(Course).where(Course.code == code).order_by(Course.version.desc()).limit(1)
    )
    return result.scalar_one_or_none()


async def course_title_exists(session: AsyncSession, *, title: str) -> bool:
    """Case aside. Holds a lock until commit, so two requests creating the same
    title cannot both find it free."""
    await session.execute(text("SELECT pg_advisory_xact_lock(hashtext('courses.create'))"))
    result = await session.execute(
        select(Course.id).where(func.lower(Course.title) == title.lower()).limit(1)
    )
    return result.scalar_one_or_none() is not None


async def insert_course(
    session: AsyncSession,
    *,
    code: str,
    title: str,
    price_minor: int,
    contribution_points: int,
    active: bool,
    version: int,
) -> Course:
    row = Course(
        code=code,
        title=title,
        price_minor=price_minor,
        contribution_points=contribution_points,
        active=active,
        version=version,
    )
    session.add(row)
    await session.flush()
    return row


async def purchased_course_ids(session: AsyncSession, *, user_id: uuid.UUID) -> set[uuid.UUID]:
    result = await session.execute(
        select(CoursePurchase.course_id).where(CoursePurchase.user_id == user_id)
    )
    return set(result.scalars())


async def completed_course_ids(session: AsyncSession, *, user_id: uuid.UUID) -> set[uuid.UUID]:
    result = await session.execute(
        select(CourseCompletion.course_id).where(CourseCompletion.user_id == user_id)
    )
    return set(result.scalars())


async def has_purchase(session: AsyncSession, *, user_id: uuid.UUID, course_id: uuid.UUID) -> bool:
    result = await session.execute(
        select(CoursePurchase.id).where(
            CoursePurchase.user_id == user_id, CoursePurchase.course_id == course_id
        )
    )
    return result.first() is not None


async def insert_purchase(
    session: AsyncSession, *, user_id: uuid.UUID, course_id: uuid.UUID, payment_id: uuid.UUID
) -> bool:
    """False if this user already owns the course. The database guard refuses
    the insert outright unless `payment_id` is their verified payment for it."""
    result = await session.execute(
        pg_insert(CoursePurchase)
        .values(id=uuid.uuid4(), user_id=user_id, course_id=course_id, payment_id=payment_id)
        .on_conflict_do_nothing(constraint="uq_course_purchase_once")
        .returning(CoursePurchase.id)
    )
    return result.scalar_one_or_none() is not None


async def lock_completion(session: AsyncSession, *, user_id: uuid.UUID, course_code: str) -> None:
    """Serialise the moments a course may complete for one learner. A last video
    watched in one request and the last assessment passed in another each see
    only their own write until commit; without this each could judge the course
    unfinished and neither would record it. Held to the end of the transaction."""
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"course-completion:{user_id}:{course_code}"},
    )


async def buyers_done_by_the_rule(
    session: AsyncSession, *, code: str
) -> list[tuple[uuid.UUID, uuid.UUID]]:
    """`(user_id, course_id)` of everyone who bought this course, has no
    completion on record, and whom the progress rule already calls done (every
    published lesson watched, at least one, and every required assessment
    passed). It reads `course_progress_for`, the SQL statement of the rule that
    `courses.service.course_progress` holds equal to the Python one."""
    result = await session.execute(
        text(
            "SELECT cp.user_id, cp.course_id FROM course_purchases cp "
            "JOIN courses c ON c.id = cp.course_id "
            "LEFT JOIN course_completions cc "
            "  ON cc.user_id = cp.user_id AND cc.course_id = cp.course_id "
            "CROSS JOIN LATERAL course_progress_for(cp.user_id, c.code) p "
            "WHERE c.code = :code AND cc.user_id IS NULL "
            "AND p.lessons_total > 0 AND p.lessons_completed >= p.lessons_total "
            "AND p.assessments_passed >= p.assessments_total"
        ),
        {"code": code},
    )
    return [(row.user_id, row.course_id) for row in result]


async def get_completion(
    session: AsyncSession, *, user_id: uuid.UUID, course_id: uuid.UUID
) -> CourseCompletion | None:
    result = await session.execute(
        select(CourseCompletion).where(
            CourseCompletion.user_id == user_id, CourseCompletion.course_id == course_id
        )
    )
    return result.scalar_one_or_none()


async def insert_completion(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    course_id: uuid.UUID,
    contribution_version: str,
    points_awarded: int,
) -> CourseCompletion | None:
    """**The only write path to `course_completions`.** None if already recorded."""
    result = await session.execute(
        pg_insert(CourseCompletion)
        .values(
            id=uuid.uuid4(),
            user_id=user_id,
            course_id=course_id,
            contribution_version=contribution_version,
            points_awarded=points_awarded,
        )
        .on_conflict_do_nothing(constraint="uq_course_completion_once")
        .returning(CourseCompletion.id)
    )
    completion_id = result.scalar_one_or_none()
    if completion_id is None:
        return None
    return await session.get(CourseCompletion, completion_id)


async def completions_for(session: AsyncSession, *, user_id: uuid.UUID) -> list[CourseCompletion]:
    result = await session.execute(
        select(CourseCompletion)
        .where(CourseCompletion.user_id == user_id)
        .order_by(CourseCompletion.completed_at, CourseCompletion.id)
    )
    return list(result.scalars())


# --- purchases by code (2026-09-29) -----------------------------------------------
async def purchase_for_code(
    session: AsyncSession, *, user_id: uuid.UUID, code: str
) -> CoursePurchase | None:
    """The candidate's purchase of any version of this course. Lessons belong
    to the code, so a buyer of version 1 keeps them when version 2 is priced."""
    result = await session.execute(
        select(CoursePurchase)
        .join(Course, Course.id == CoursePurchase.course_id)
        .where(CoursePurchase.user_id == user_id, Course.code == code)
        .order_by(CoursePurchase.purchased_at)
        .limit(1)
    )
    return result.scalar_one_or_none()


async def purchased_course_codes(session: AsyncSession, *, user_id: uuid.UUID) -> set[str]:
    result = await session.execute(
        select(Course.code)
        .join(CoursePurchase, CoursePurchase.course_id == Course.id)
        .where(CoursePurchase.user_id == user_id)
    )
    return set(result.scalars())


async def completed_course_codes(session: AsyncSession, *, user_id: uuid.UUID) -> set[str]:
    result = await session.execute(
        select(Course.code)
        .join(CourseCompletion, CourseCompletion.course_id == Course.id)
        .where(CourseCompletion.user_id == user_id)
    )
    return set(result.scalars())


async def set_course_active(session: AsyncSession, *, course: Course, active: bool) -> Course:
    course.active = active
    await session.flush()
    return course


# --- modules and lessons ------------------------------------------------------------
async def modules_for(
    session: AsyncSession, *, course_code: str, include_inactive: bool = False, lock: bool = False
) -> list[CourseModule]:
    query = select(CourseModule).where(CourseModule.course_code == course_code)
    if not include_inactive:
        query = query.where(CourseModule.active.is_(True))
    query = query.order_by(CourseModule.sort_order, CourseModule.created_at)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    result = await session.execute(query)
    return list(result.scalars())


async def lessons_for(
    session: AsyncSession,
    *,
    module_ids: list[uuid.UUID],
    include_inactive: bool = False,
    lock: bool = False,
) -> list[CourseLesson]:
    if not module_ids:
        return []
    query = select(CourseLesson).where(CourseLesson.module_id.in_(module_ids))
    if not include_inactive:
        query = query.where(CourseLesson.active.is_(True), CourseLesson.media_ready_at.is_not(None))
    query = query.order_by(CourseLesson.sort_order, CourseLesson.created_at)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    result = await session.execute(query)
    return list(result.scalars())


async def last_module_order(session: AsyncSession, *, course_code: str) -> int:
    result = await session.execute(
        select(func.max(CourseModule.sort_order)).where(CourseModule.course_code == course_code)
    )
    return result.scalar_one() or 0


async def last_lesson_order(session: AsyncSession, *, module_id: uuid.UUID) -> int:
    result = await session.execute(
        select(func.max(CourseLesson.sort_order)).where(CourseLesson.module_id == module_id)
    )
    return result.scalar_one() or 0


async def get_module(
    session: AsyncSession, *, module_id: uuid.UUID, lock: bool = False
) -> CourseModule | None:
    query = select(CourseModule).where(CourseModule.id == module_id)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    return (await session.execute(query)).scalar_one_or_none()


async def get_lesson(
    session: AsyncSession, *, lesson_id: uuid.UUID, lock: bool = False
) -> CourseLesson | None:
    query = select(CourseLesson).where(CourseLesson.id == lesson_id)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    return (await session.execute(query)).scalar_one_or_none()


async def insert_module(session: AsyncSession, **values: object) -> CourseModule:
    row = CourseModule(**values)
    session.add(row)
    await session.flush()
    await session.refresh(row)
    return row


async def insert_lesson(session: AsyncSession, **values: object) -> CourseLesson:
    row = CourseLesson(**values)
    session.add(row)
    await session.flush()
    await session.refresh(row)
    return row


async def save(session: AsyncSession, row: object) -> None:
    await session.flush()
    await session.refresh(row)


# --- progress -------------------------------------------------------------------
async def progress_for(
    session: AsyncSession, *, user_id: uuid.UUID, lesson_ids: list[uuid.UUID]
) -> list[CourseLessonProgress]:
    if not lesson_ids:
        return []
    result = await session.execute(
        select(CourseLessonProgress).where(
            CourseLessonProgress.user_id == user_id,
            CourseLessonProgress.lesson_id.in_(lesson_ids),
        )
    )
    return list(result.scalars())


async def lock_progress(
    session: AsyncSession, *, user_id: uuid.UUID, lesson_id: uuid.UUID
) -> CourseLessonProgress:
    """The row, created at position zero on first open, and locked: two
    heartbeats from two tabs cannot both move it."""
    await session.execute(
        pg_insert(CourseLessonProgress)
        .values(user_id=user_id, lesson_id=lesson_id)
        .on_conflict_do_nothing(index_elements=["user_id", "lesson_id"])
    )
    result = await session.execute(
        select(CourseLessonProgress)
        .where(CourseLessonProgress.user_id == user_id, CourseLessonProgress.lesson_id == lesson_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return result.scalar_one()


# --- interest (2026-12-22) ------------------------------------------------------
async def touch_view(
    session: AsyncSession, *, user_id: uuid.UUID, course_code: str, now: datetime
) -> None:
    """Remember that this person opened the course: the first time, and the
    latest to within the hour. Never a count, and no write at all for someone
    going back and forth between screens."""
    await session.execute(
        text(
            "INSERT INTO course_views (user_id, course_code, first_viewed_at, last_viewed_at) "
            "VALUES (:user_id, :code, :now, :now) "
            "ON CONFLICT (user_id, course_code) DO UPDATE SET last_viewed_at = :now "
            "WHERE course_views.last_viewed_at < CAST(:now AS timestamptz) - interval '1 hour'"
        ),
        {"user_id": user_id, "code": course_code, "now": now},
    )


async def people_with_course_interest(
    session: AsyncSession, *, after_id: uuid.UUID | None, limit: int
) -> list[uuid.UUID]:
    """The next page of people who bought, started paying for, or opened any
    course, in id order. Each branch reads its own index and stops at `limit`,
    so a page costs the same however many people there are."""
    result = await session.execute(
        text(
            "SELECT user_id FROM ("
            "(SELECT DISTINCT user_id FROM course_purchases WHERE user_id > :after "
            " ORDER BY user_id LIMIT :limit) UNION "
            "(SELECT DISTINCT user_id FROM payments WHERE user_id > :after "
            " AND purpose = 'COURSE' ORDER BY user_id LIMIT :limit) UNION "
            "(SELECT DISTINCT user_id FROM course_views WHERE user_id > :after "
            " ORDER BY user_id LIMIT :limit)"
            ") interested ORDER BY user_id LIMIT :limit"
        ),
        {"after": after_id or uuid.UUID(int=0), "limit": limit},
    )
    return list(result.scalars())


#: What each of these people could be reminded about, and since when.
#:
#: * **Access** is `require_active_subscription`'s two limbs: a subscription of
#:   their own in period, or a live college seat. Nobody is called back to a
#:   screen that would ask them to pay for it first. A test holds this equal to
#:   `core.entitlements`.
#: * **Activity** is what the console calls activity: the last report on a
#:   video, or an assessment started or submitted.
#: * **Something is left** by `course_progress_for`, so nobody is sent back to a
#:   course whose videos are all watched, or that has none.
#: * The course is the one their own list shows: the newest on sale, else the
#:   version they bought.
#: * A payment that went through ends the checkout reminder whichever version it
#:   was for, and any payment at all ends the "you looked at this" one.
_WAITING: Final = """
    WITH people AS (
        SELECT u.id AS user_id
          FROM users u
         WHERE u.id = ANY(CAST(:user_ids AS uuid[]))
           AND u.pool = 'CANDIDATE' AND u.status = 'ACTIVE'
           AND (EXISTS (SELECT 1 FROM subscriptions s
                         WHERE s.subscriber_type = 'USER' AND s.subscriber_id = u.id
                           AND s.state IN ('ACTIVE', 'GRACE')
                           AND s.current_period_start <= :now AND s.current_period_end > :now)
                OR candidate_has_college_seat(u.id))
    ), on_sale AS (
        SELECT DISTINCT ON (code) code, id, title
          FROM courses WHERE active ORDER BY code, version DESC
    ), bought AS (
        SELECT DISTINCT ON (cp.user_id, c.code)
               cp.user_id, c.code, c.id, c.title, cp.purchased_at
          FROM people
          JOIN course_purchases cp ON cp.user_id = people.user_id
          JOIN courses c ON c.id = cp.course_id
         ORDER BY cp.user_id, c.code, cp.purchased_at
    ), activity AS (
        SELECT moment.user_id, moment.code, max(moment.at) AS last_at
          FROM (
            SELECT pr.user_id, m.course_code AS code, pr.updated_at AS at
              FROM people
              JOIN course_lesson_progress pr ON pr.user_id = people.user_id
              JOIN course_lessons l ON l.id = pr.lesson_id
              JOIN course_modules m ON m.id = l.module_id
            UNION ALL
            SELECT t.user_id, a.course_code, greatest(t.started_at, t.submitted_at)
              FROM people
              JOIN course_assessment_attempts t ON t.user_id = people.user_id
              JOIN course_assessments a ON a.id = t.assessment_id
          ) moment
         GROUP BY moment.user_id, moment.code
    ), checkouts AS (
        SELECT pay.user_id, pay.item_code AS code, max(pay.created_at) AS last_at,
               bool_or(pay.status IN ('SUCCEEDED', 'REFUNDED')) AS paid
          FROM people
          JOIN payments pay ON pay.user_id = people.user_id AND pay.purpose = 'COURSE'
         GROUP BY pay.user_id, pay.item_code
    )
    SELECT b.user_id, b.code, 'COURSE_CONTINUE' AS kind,
           COALESCE(act.last_at, b.purchased_at) AS anchor_at,
           COALESCE(o.id, b.id) AS course_id, COALESCE(o.title, b.title) AS title
      FROM bought b
      LEFT JOIN activity act ON act.user_id = b.user_id AND act.code = b.code
      LEFT JOIN on_sale o ON o.code = b.code
     CROSS JOIN LATERAL course_progress_for(b.user_id, b.code) p
     WHERE COALESCE(act.last_at, b.purchased_at) <= CAST(:continue_before AS timestamptz)
       AND NOT EXISTS (SELECT 1 FROM course_completions cc JOIN courses c ON c.id = cc.course_id
                        WHERE cc.user_id = b.user_id AND c.code = b.code)
       AND p.lessons_total > 0
       AND (p.lessons_completed < p.lessons_total OR p.assessments_passed < p.assessments_total)
    UNION ALL
    SELECT k.user_id, k.code, 'COURSE_FINISH_CHECKOUT', k.last_at, o.id, o.title
      FROM checkouts k
      JOIN on_sale o ON o.code = k.code
     WHERE NOT k.paid AND k.last_at <= CAST(:checkout_before AS timestamptz)
       AND NOT EXISTS (SELECT 1 FROM bought b WHERE b.user_id = k.user_id AND b.code = k.code)
    UNION ALL
    SELECT v.user_id, v.course_code, 'COURSE_VIEWED', v.last_viewed_at, o.id, o.title
      FROM people
      JOIN course_views v ON v.user_id = people.user_id
      JOIN on_sale o ON o.code = v.course_code
     WHERE v.last_viewed_at <= CAST(:viewed_before AS timestamptz)
       AND NOT EXISTS (SELECT 1 FROM checkouts k
                        WHERE k.user_id = v.user_id AND k.code = v.course_code)
       AND NOT EXISTS (SELECT 1 FROM bought b
                        WHERE b.user_id = v.user_id AND b.code = v.course_code)
"""


async def waiting_courses(
    session: AsyncSession,
    *,
    user_ids: list[uuid.UUID],
    now: datetime,
    continue_before: datetime,
    checkout_before: datetime,
    viewed_before: datetime,
) -> list[RowMapping]:
    result = await session.execute(
        text(_WAITING),
        {
            "user_ids": user_ids,
            "now": now,
            "continue_before": continue_before,
            "checkout_before": checkout_before,
            "viewed_before": viewed_before,
        },
    )
    return list(result.mappings())


async def course_codes(session: AsyncSession) -> list[str]:
    result = await session.execute(select(Course.code).distinct().order_by(Course.code))
    return list(result.scalars())
