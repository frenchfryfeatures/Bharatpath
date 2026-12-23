"""admin - who looked at a course, began to pay for it, stopped, and bought it
(2026-12-22). Read through the bypass `reader`, like the rest of the course's
analytics, after the audit row.

**One CTE says who reached which step in the window**, and the counts and the
lists are both read from it, so a number and the people behind it cannot
disagree. A person is counted once in a step however many versions of the
course they looked at or tried to pay for. Active candidate accounts only.

* VIEWED: the first time they opened the course, before owning it.
* CHECKOUT_STARTED: a payment for it was created.
* CHECKOUT_ABANDONED: that payment failed, or is still waiting after the time a
  checkout is kept open, and they have not bought the course since.
* BOUGHT: their first purchase of it.
"""

from __future__ import annotations

from datetime import datetime
from typing import Final

from sqlalchemy.engine import RowMapping
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.listing import Key, Ordering, SortField
from app.modules.admin.domain import PersonSearch
from app.modules.admin.repository import _CANDIDATE_PHONE, _by, _one, _person_where, _rows

_ID: Final = Key("id", "uuid", "id")

#: Held equal to the router's `Literal` by `test_admin_list_sorts.py`.
COURSE_FUNNEL_SORTS: dict[str, SortField] = {
    "at": _by(Key("at", "timestamptz", "at"), _ID, order="desc"),
    "full_name": _by(Key("full_name", "text", "full_name", nullable=True), _ID, order="asc"),
}

_STEPS_CTE: Final = """
    WITH bought AS (
        SELECT cp.user_id, min(cp.purchased_at) AS purchased_at
          FROM course_purchases cp
          JOIN courses c ON c.id = cp.course_id
         WHERE c.code = :code
         GROUP BY cp.user_id
    ), checkouts AS (
        SELECT pay.user_id, pay.created_at,
               (pay.status = 'FAILED' OR (pay.status = 'PENDING'
                 AND pay.created_at < CAST(:open_since AS timestamptz))) AS given_up
          FROM payments pay
         WHERE pay.purpose = 'COURSE' AND pay.item_code = :code
           AND pay.created_at >= CAST(:start_at AS timestamptz)
           AND pay.created_at < CAST(:end_at AS timestamptz)
    ), reached AS (
        SELECT v.user_id, 'VIEWED' AS stage, v.first_viewed_at AS at
          FROM course_views v
         WHERE v.course_code = :code
           AND v.first_viewed_at >= CAST(:start_at AS timestamptz)
           AND v.first_viewed_at < CAST(:end_at AS timestamptz)
        UNION ALL
        SELECT user_id, 'CHECKOUT_STARTED', max(created_at) FROM checkouts GROUP BY user_id
        UNION ALL
        SELECT k.user_id, 'CHECKOUT_ABANDONED', max(k.created_at)
          FROM checkouts k
         WHERE k.given_up AND NOT EXISTS (SELECT 1 FROM bought b WHERE b.user_id = k.user_id)
         GROUP BY k.user_id
        UNION ALL
        SELECT user_id, 'BOUGHT', purchased_at FROM bought
         WHERE purchased_at >= CAST(:start_at AS timestamptz)
           AND purchased_at < CAST(:end_at AS timestamptz)
    ), steps AS (
        SELECT r.stage, r.at, r.user_id AS id, u.email
          FROM reached r
          JOIN users u ON u.id = r.user_id AND u.pool = 'CANDIDATE' AND u.status = 'ACTIVE'
    )
"""


async def step_counts(
    reader: AsyncSession, *, code: str, start_at: datetime, end_at: datetime, open_since: datetime
) -> RowMapping:
    row = await _one(
        reader,
        _STEPS_CTE  # noqa: S608 - module constants, not values
        + """
        SELECT count(*) FILTER (WHERE stage = 'VIEWED') AS viewed,
               count(*) FILTER (WHERE stage = 'CHECKOUT_STARTED') AS checkout_started,
               count(*) FILTER (WHERE stage = 'CHECKOUT_ABANDONED') AS checkout_abandoned,
               count(*) FILTER (WHERE stage = 'BOUGHT') AS bought
          FROM steps
        """,
        code=code,
        start_at=start_at,
        end_at=end_at,
        open_since=open_since,
    )
    assert row is not None  # an aggregate without GROUP BY always has one row
    return row


async def step_people(
    reader: AsyncSession,
    *,
    code: str,
    stage: str,
    start_at: datetime,
    end_at: datetime,
    open_since: datetime,
    person: PersonSearch,
    ordering: Ordering,
    limit: int,
) -> list[RowMapping]:
    where, person_params = _person_where(
        person, name_sql="full_name", email_sql="email", phone_sql="phone"
    )
    after, after_params = ordering.where()
    return await _rows(
        reader,
        _STEPS_CTE  # noqa: S608 - module constants, not values
        + f""", people AS (
        SELECT s.id, s.at, s.email, {_CANDIDATE_PHONE} AS phone, p.full_name,
               EXISTS (SELECT 1 FROM bought b WHERE b.user_id = s.id) AS bought,
               (SELECT max(n.created_at) FROM course_nudges n
                 WHERE n.user_id = s.id AND n.course_code = :code) AS last_nudge_at
          FROM steps s
          JOIN users u ON u.id = s.id
          LEFT JOIN candidate_profiles p ON p.user_id = s.id
         WHERE s.stage = :stage
        )
        SELECT * FROM people
         WHERE {after}{where}
         ORDER BY {ordering.order_by()}
         LIMIT :limit
        """,  # noqa: S608 - module constants, not values
        code=code,
        stage=stage,
        start_at=start_at,
        end_at=end_at,
        open_since=open_since,
        limit=limit,
        **person_params,
        **after_params,
    )
