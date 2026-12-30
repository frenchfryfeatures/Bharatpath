"""admin - the analytics queries (2026-12-01)

Aggregates over the whole platform for the Analytics page and the strips on
the other console pages. Every function takes the **read-only bypass
session** that `service._reveal` opens after writing its audit row, so none
of this binds a tenant or a user, and none of it can write.

**Counts and sums only.** No query here returns a person's id, name or
contact; organisations are named only in `college_rows`, as every console
list already names them. A score is read only as a band from
`candidate_search_documents`, never as a value.

Times are instants (`timestamptz`); a "day" is an IST day, cut with
`AT TIME ZONE 'Asia/Kolkata'` (never `'+05:30'`, which Postgres reads with
the sign reversed). A window is `>= :s AND < :e`, as `AnalyticsWindow`
builds it.
"""

# ruff: noqa: S608 - every interpolation is a module constant or a column name, never a value

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.engine import RowMapping
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.admin.domain import IST_ZONE_NAME
from app.modules.admin.repository import _LEADS_CTE
from app.modules.subscriptions.catalogue import INTERVIEW_SESSION_PRODUCT, VIDEO_INTERVIEW_PRODUCT

_TZ = IST_ZONE_NAME

#: The audience a payment was for. Course and practice interview payments, and
#: every subscription a USER holds, are a candidate's. An AI Interview package has
#: no subscriber either, and only an employer can buy one.
_AUDIENCE = (
    "CASE WHEN p.subscriber_type = 'TENANT' THEN coalesce(t.type, 'EMPLOYER') "
    "WHEN p.purpose = 'AI_INTERVIEW_PACKAGE' THEN 'EMPLOYER' ELSE 'CANDIDATE' END"
)
_PAYMENT_TENANT = "LEFT JOIN tenants t ON p.subscriber_type = 'TENANT' AND t.id = p.subscriber_id"

#: A payment whose money arrived. A refund moves SUCCEEDED to REFUNDED, so
#: gross counts both and the refund is taken off once, as `refunds_minor`;
#: counting SUCCEEDED alone would take it off twice.
_SETTLED = "status IN ('SUCCEEDED', 'REFUNDED')"

#: The candidates discovery hides: a HIGH signal that is OPEN or CONFIRMED
#: (`discovery.repository`). Only CLEARED restores them.
_HELD_BACK = "severity = 'HIGH' AND state IN ('OPEN', 'CONFIRMED')"

#: A subscription that grants access right now.
_LIVE_SUB = "s.state IN ('ACTIVE', 'GRACE') AND s.current_period_end > now()"

#: Audio and video practice interviews are two products and one payment purpose.
#: Each figure is given for both, sold or not.
_PRACTICE = (
    f"(VALUES ('AUDIO', '{INTERVIEW_SESSION_PRODUCT.code}'), "
    f"('VIDEO', '{VIDEO_INTERVIEW_PRODUCT.code}')) AS k(kind, product)"
)

#: An application stage's place on the way to a hire. Rejection, withdrawal
#: and expiry are outcomes, not steps, so they rank 0.
_STAGE_RANK = """CASE {col}
    WHEN 'VIEWED' THEN 1 WHEN 'SHORTLISTED' THEN 2 WHEN 'INTERVIEW' THEN 3
    WHEN 'DECISION' THEN 4 WHEN 'HIRED' THEN 5 ELSE 0 END"""


async def _rows(reader: AsyncSession, sql: str, **params: Any) -> list[RowMapping]:
    result = await reader.execute(text(sql), params)
    return list(result.mappings().all())


async def _one(reader: AsyncSession, sql: str, **params: Any) -> RowMapping:
    return (await _rows(reader, sql, **params))[0]


def _in(col: str) -> str:
    return f"{col} >= CAST(:s AS timestamptz) AND {col} < CAST(:e AS timestamptz)"


def _day(col: str) -> str:
    return f"({col} AT TIME ZONE '{_TZ}')::date"


# ---------------------------------------------------------------------------
# Shared
# ---------------------------------------------------------------------------
async def health(reader: AsyncSession) -> RowMapping:
    return await _one(
        reader,
        """
        SELECT
          (SELECT count(*) FROM outbox WHERE published_at IS NULL) AS outbox_pending,
          (SELECT floor(extract(epoch FROM now() - min(created_at)) / 60)::int
             FROM outbox WHERE published_at IS NULL) AS outbox_oldest_minutes,
          (SELECT count(*) FROM (
              SELECT DISTINCT ON (v.user_id) v.id
                FROM resume_versions v
                JOIN users u ON u.id = v.user_id AND u.status = 'ACTIVE'
               WHERE v.confirmed_at IS NOT NULL
               ORDER BY v.user_id, v.confirmed_at DESC) latest
            WHERE NOT EXISTS (SELECT 1 FROM scores sc WHERE sc.resume_version_id = latest.id)
          ) AS scores_pending,
          (SELECT count(*) FROM dsr_requests WHERE state IN ('RECEIVED', 'PROCESSING'))
            AS privacy_requests_open,
          (SELECT count(*) FROM dsr_requests
            WHERE state IN ('RECEIVED', 'PROCESSING') AND due_at < now())
            AS privacy_requests_overdue
        """,
    )


async def headline(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    """The overview's numbers for one window. Called twice: this window and
    the one before it."""
    return await _one(
        reader,
        f"""
        SELECT
          (SELECT coalesce(sum(amount_minor), 0) FROM payments
            WHERE {_SETTLED} AND {_in("settled_at")}) AS gross_minor,
          (SELECT coalesce(sum(amount_minor), 0) FROM payments
            WHERE status = 'REFUNDED' AND {_in("updated_at")}) AS refunds_minor,
          (SELECT count(*) FROM (
              SELECT user_id, min(settled_at) AS first_paid FROM payments
               WHERE status = 'SUCCEEDED' AND amount_minor > 0
               GROUP BY user_id) f
            WHERE {_in("f.first_paid")}) AS new_payers,
          (SELECT count(*) FROM users WHERE pool = 'CANDIDATE' AND {_in("created_at")})
            AS candidate_signups,
          (SELECT count(*) FROM tenants WHERE type = 'EMPLOYER' AND {_in("created_at")})
            AS employer_signups,
          (SELECT count(DISTINCT user_id) FROM streak_activity_days
            WHERE activity_on >= CAST(:sd AS date) AND activity_on < CAST(:ed AS date))
            AS active_candidates,
          (SELECT count(*) FROM applications WHERE {_in("created_at")}) AS applications,
          (SELECT count(*) FROM application_events
            WHERE to_stage = 'HIRED' AND {_in("occurred_at")}) AS hires,
          (SELECT count(*) FROM users u
            WHERE u.pool = 'CANDIDATE' AND {_in("u.created_at")}
              AND EXISTS (SELECT 1 FROM payments p
                           WHERE p.user_id = u.id AND p.status = 'SUCCEEDED'
                             AND p.purpose IN ('SUBSCRIPTION', 'MANDATE_DEBIT')))
            AS candidates_converted
        """,
        s=s,
        e=e,
        sd=s.date(),
        ed=e.date(),
    )


async def paying_employers_now(reader: AsyncSession) -> int:
    row = await _one(
        reader,
        f"""
        SELECT count(DISTINCT s.subscriber_id) AS n
          FROM subscriptions s
          JOIN tenants t ON t.id = s.subscriber_id AND t.type = 'EMPLOYER'
         WHERE s.subscriber_type = 'TENANT' AND {_LIVE_SUB}
        """,
    )
    return int(row["n"])


# ---------------------------------------------------------------------------
# Growth
# ---------------------------------------------------------------------------
async def signups_daily(reader: AsyncSession, *, s: datetime, e: datetime) -> list[RowMapping]:
    return await _rows(
        reader,
        f"""
        SELECT {_day("created_at")} AS day, 'candidate' AS key, count(*) AS n
          FROM users WHERE pool = 'CANDIDATE' AND {_in("created_at")} GROUP BY 1
        UNION ALL
        SELECT {_day("created_at")}, lower(type), count(*)
          FROM tenants WHERE type IN ('EMPLOYER', 'COLLEGE') AND {_in("created_at")}
         GROUP BY 1, 2
        """,
        s=s,
        e=e,
    )


async def activation(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    return await _one(
        reader,
        f"""
        WITH c AS (
            SELECT u.id,
                   EXISTS (SELECT 1 FROM scores sc WHERE sc.user_id = u.id) AS scored,
                   EXISTS (SELECT 1 FROM payments p WHERE p.user_id = u.id
                              AND p.status = 'SUCCEEDED'
                              AND p.purpose IN ('SUBSCRIPTION', 'MANDATE_DEBIT')) AS paid
              FROM users u WHERE u.pool = 'CANDIDATE' AND {_in("u.created_at")}
        ), o AS (
            SELECT t.id, t.type,
                   EXISTS (SELECT 1 FROM kyb_submissions k
                            WHERE k.tenant_id = t.id AND k.state = 'APPROVED') AS verified,
                   EXISTS (SELECT 1 FROM jobs j
                            WHERE j.tenant_id = t.id AND j.published_at IS NOT NULL) AS has_job,
                   EXISTS (SELECT 1 FROM student_consents sc
                            WHERE sc.tenant_id = t.id AND sc.scope = 'ROSTER') AS has_students,
                   EXISTS (SELECT 1 FROM subscriptions s
                            WHERE s.subscriber_type = 'TENANT' AND s.subscriber_id = t.id
                              AND s.state <> 'PENDING') AS paid
              FROM tenants t
             WHERE t.type IN ('EMPLOYER', 'COLLEGE') AND {_in("t.created_at")}
        )
        SELECT
          (SELECT count(*) FROM c) AS candidates_signed_up,
          (SELECT count(*) FROM c WHERE scored) AS candidates_scored,
          (SELECT count(*) FROM c WHERE paid) AS candidates_paid,
          (SELECT count(*) FROM o WHERE type = 'EMPLOYER') AS employers_signed_up,
          (SELECT count(*) FROM o WHERE type = 'EMPLOYER' AND verified) AS employers_verified,
          (SELECT count(*) FROM o WHERE type = 'EMPLOYER' AND has_job) AS employers_with_job,
          (SELECT count(*) FROM o WHERE type = 'EMPLOYER' AND paid) AS employers_paid,
          (SELECT count(*) FROM o WHERE type = 'COLLEGE') AS colleges_signed_up,
          (SELECT count(*) FROM o WHERE type = 'COLLEGE' AND has_students)
            AS colleges_with_students,
          (SELECT count(*) FROM o WHERE type = 'COLLEGE' AND paid) AS colleges_paid
        """,
        s=s,
        e=e,
    )


async def daily_active(reader: AsyncSession, *, start: date, end: date) -> list[RowMapping]:
    return await _rows(
        reader,
        """
        SELECT activity_on AS day, 'active' AS key, count(*) AS n
          FROM streak_activity_days
         WHERE activity_on >= CAST(:sd AS date) AND activity_on <= CAST(:ed AS date)
         GROUP BY 1
        """,
        sd=start,
        ed=end,
    )


async def active_in_window(reader: AsyncSession, *, start: date, end: date) -> int:
    row = await _one(
        reader,
        """
        SELECT count(DISTINCT user_id) AS n FROM streak_activity_days
         WHERE activity_on >= CAST(:sd AS date) AND activity_on <= CAST(:ed AS date)
        """,
        sd=start,
        ed=end,
    )
    return int(row["n"])


async def band_counts(reader: AsyncSession) -> list[RowMapping]:
    """Live candidates by band, best band first. Each person's newest
    search document, and only active accounts."""
    return await _rows(
        reader,
        """
        SELECT d.band AS key, count(*) AS n
          FROM (SELECT DISTINCT ON (user_id) user_id, band, band_rank
                  FROM candidate_search_documents
                 ORDER BY user_id, computed_at DESC) d
          JOIN users u ON u.id = d.user_id AND u.status = 'ACTIVE'
         GROUP BY d.band, d.band_rank
         ORDER BY d.band_rank
        """,
    )


async def city_counts(reader: AsyncSession) -> list[RowMapping]:
    return await _rows(
        reader,
        """
        SELECT initcap(lower(trim(p.city))) AS key, count(*) AS n
          FROM candidate_profiles p
          JOIN users u ON u.id = p.user_id AND u.status = 'ACTIVE' AND u.pool = 'CANDIDATE'
         WHERE nullif(trim(p.city), '') IS NOT NULL
         GROUP BY 1
         ORDER BY 2 DESC, 1
        """,
    )


async def locale_counts(reader: AsyncSession) -> list[RowMapping]:
    return await _rows(
        reader,
        """
        SELECT coalesce(locale, 'en') AS key, count(*) AS n FROM users
         WHERE pool = 'CANDIDATE' AND status = 'ACTIVE'
         GROUP BY 1 ORDER BY 2 DESC, 1
        """,
    )


# ---------------------------------------------------------------------------
# Revenue
# ---------------------------------------------------------------------------
async def revenue_daily(reader: AsyncSession, *, s: datetime, e: datetime) -> list[RowMapping]:
    return await _rows(
        reader,
        f"""
        SELECT {_day("p.settled_at")} AS day, {_AUDIENCE} AS key, sum(p.amount_minor) AS n
          FROM payments p {_PAYMENT_TENANT}
         WHERE p.{_SETTLED} AND {_in("p.settled_at")}
         GROUP BY 1, 2
        """,
        s=s,
        e=e,
    )


async def revenue_breakdowns(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    return await _one(
        reader,
        f"""
        WITH paid AS (
            SELECT p.*, {_AUDIENCE} AS audience FROM payments p {_PAYMENT_TENANT}
             WHERE p.{_SETTLED} AND {_in("p.settled_at")}
        )
        SELECT
          coalesce((SELECT sum(amount_minor) FROM paid), 0) AS gross_minor,
          (SELECT count(DISTINCT user_id) FROM paid WHERE amount_minor > 0) AS payers,
          coalesce((SELECT sum(list_amount_minor - amount_minor) FROM paid
                     WHERE discount_code_id IS NOT NULL AND list_amount_minor IS NOT NULL), 0)
            AS discounts_minor,
          (SELECT count(*) FROM paid WHERE provider = 'complimentary') AS complimentary,
          coalesce((SELECT sum(amount_minor) FROM payments
                     WHERE status = 'REFUNDED' AND {_in("updated_at")}), 0) AS refunds_minor,
          coalesce((SELECT jsonb_agg(jsonb_build_object('key', audience, 'count', n,
                                                        'amount_minor', amt) ORDER BY amt DESC)
                      FROM (SELECT audience, count(*) AS n, sum(amount_minor) AS amt
                              FROM paid GROUP BY audience) a), '[]'::jsonb) AS by_audience,
          coalesce((SELECT jsonb_agg(jsonb_build_object('key', purpose, 'count', n,
                                                        'amount_minor', amt) ORDER BY amt DESC)
                      FROM (SELECT CASE purpose WHEN 'INTERVIEW_SESSION' THEN item_code
                                                ELSE purpose END AS purpose,
                                   count(*) AS n, sum(amount_minor) AS amt
                              FROM paid GROUP BY 1) a), '[]'::jsonb) AS by_purpose
        """,
        s=s,
        e=e,
    )


async def gross_revenue(reader: AsyncSession, *, s: datetime, e: datetime) -> int:
    row = await _one(
        reader,
        f"""SELECT coalesce(sum(amount_minor), 0) AS n FROM payments
             WHERE {_SETTLED} AND {_in("settled_at")}""",
        s=s,
        e=e,
    )
    return int(row["n"])


async def live_plans(reader: AsyncSession) -> list[RowMapping]:
    return await _rows(
        reader,
        f"""
        SELECT pl.code AS plan_code, pl.audience, pl.period, pl.price_minor, count(*) AS n
          FROM subscriptions s JOIN plans pl ON pl.id = s.plan_id
         WHERE {_LIVE_SUB}
         GROUP BY 1, 2, 3, 4
         ORDER BY 5 DESC, 1
        """,
    )


async def checkout_stats(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    """Checkouts a payer started: not the renewal debits, which nobody
    started, and not complimentary grants, which cannot fail."""
    return await _one(
        reader,
        f"""
        SELECT count(*) AS started,
               count(*) FILTER (WHERE status IN ('SUCCEEDED', 'REFUNDED')) AS succeeded,
               count(*) FILTER (WHERE status = 'FAILED') AS failed,
               count(*) FILTER (WHERE status = 'PENDING') AS pending
          FROM payments
         WHERE purpose <> 'MANDATE_DEBIT' AND provider <> 'complimentary'
           AND {_in("created_at")}
        """,
        s=s,
        e=e,
    )


async def subscription_moves(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    """Reasons as `subscriptions.domain.paid_period` writes them."""
    return await _one(
        reader,
        f"""
        SELECT
          count(*) FILTER (WHERE reason = 'purchased') AS started,
          count(*) FILTER (WHERE reason IN ('extended', 'renewed', 'renewed_by_mandate'))
            AS renewed,
          count(*) FILTER (WHERE to_state = 'GRACE' AND from_state = 'ACTIVE')
            AS entered_grace,
          count(*) FILTER (WHERE from_state = 'GRACE' AND to_state = 'ACTIVE')
            AS recovered_from_grace,
          count(*) FILTER (WHERE to_state = 'LAPSED' AND from_state IS DISTINCT FROM 'LAPSED')
            AS lapsed,
          count(*) FILTER (WHERE to_state = 'CANCELLED'
                             AND from_state IS DISTINCT FROM 'CANCELLED') AS cancelled
          FROM subscription_events WHERE {_in("occurred_at")}
        """,
        s=s,
        e=e,
    )


async def mandate_stats(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    return await _one(
        reader,
        f"""
        SELECT count(*) FILTER (WHERE state IN ('DEBIT_REQUESTED', 'SUCCEEDED', 'FAILED'))
                 AS requested,
               count(*) FILTER (WHERE state = 'SUCCEEDED') AS succeeded,
               count(*) FILTER (WHERE state = 'FAILED') AS failed
          FROM mandate_debit_notices WHERE {_in("created_at")}
        """,
        s=s,
        e=e,
    )


# ---------------------------------------------------------------------------
# Marketplace
# ---------------------------------------------------------------------------
async def marketplace_daily(reader: AsyncSession, *, s: datetime, e: datetime) -> list[RowMapping]:
    return await _rows(
        reader,
        f"""
        SELECT {_day("published_at")} AS day, 'jobs_published' AS key, count(*) AS n
          FROM jobs WHERE {_in("published_at")} GROUP BY 1
        UNION ALL
        SELECT {_day("created_at")}, 'applications', count(*)
          FROM applications WHERE {_in("created_at")} GROUP BY 1
        UNION ALL
        SELECT {_day("occurred_at")}, 'hires', count(*)
          FROM application_events WHERE to_stage = 'HIRED' AND {_in("occurred_at")} GROUP BY 1
        """,
        s=s,
        e=e,
    )


async def application_funnel(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    """Applications made in the window, by the furthest step each reached
    (an application rejected after shortlisting still counts as shortlisted)."""
    rank_stage = _STAGE_RANK.format(col="a.stage")
    rank_event = _STAGE_RANK.format(col="ev.to_stage")
    return await _one(
        reader,
        f"""
        WITH r AS (
            SELECT a.id, a.stage,
                   greatest({rank_stage}, coalesce(max({rank_event}), 0)) AS reached
              FROM applications a
              LEFT JOIN application_events ev ON ev.application_id = a.id
             WHERE {_in("a.created_at")}
             GROUP BY a.id, a.stage
        )
        SELECT count(*) AS submitted,
               count(*) FILTER (WHERE reached >= 1) AS viewed,
               count(*) FILTER (WHERE reached >= 2) AS shortlisted,
               count(*) FILTER (WHERE reached >= 3) AS interview,
               count(*) FILTER (WHERE reached >= 4) AS decision,
               count(*) FILTER (WHERE reached >= 5) AS hired,
               count(*) FILTER (WHERE stage = 'REJECTED') AS rejected,
               count(*) FILTER (WHERE stage = 'WITHDRAWN') AS withdrawn,
               count(*) FILTER (WHERE stage = 'EXPIRED') AS expired
          FROM r
        """,
        s=s,
        e=e,
    )


async def liquidity(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    """Jobs first published in the window. A job published last week has
    not had 60 days yet; the figure says what has happened so far."""
    return await _one(
        reader,
        f"""
        WITH j AS (
            SELECT jb.id, jb.published_at,
                   (SELECT min(a.created_at) FROM applications a WHERE a.job_id = jb.id)
                     AS first_application
              FROM jobs jb WHERE {_in("jb.published_at")}
        )
        SELECT count(*) AS jobs_published,
               count(*) FILTER (WHERE first_application < published_at + interval '7 days')
                 AS with_applicant_7,
               (SELECT count(*) FROM j WHERE EXISTS (
                   SELECT 1 FROM applications a
                     JOIN application_events ev
                       ON ev.application_id = a.id AND ev.to_stage = 'HIRED'
                    WHERE a.job_id = j.id
                      AND ev.occurred_at < j.published_at + interval '60 days')) AS with_hire_60,
               percentile_cont(0.5) WITHIN GROUP (
                 ORDER BY extract(epoch FROM first_application - published_at) / 3600)
                 FILTER (WHERE first_application IS NOT NULL) AS median_hours_to_application
          FROM j
        """,
        s=s,
        e=e,
    )


async def first_employer_action(reader: AsyncSession, *, s: datetime, e: datetime) -> float | None:
    row = await _one(
        reader,
        f"""
        SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY hours) AS median
          FROM (SELECT extract(epoch FROM min(ev.occurred_at) - a.created_at) / 3600 AS hours
                  FROM applications a
                  JOIN application_events ev
                    ON ev.application_id = a.id AND ev.actor_type = 'EMPLOYER'
                 WHERE {_in("a.created_at")}
                 GROUP BY a.id, a.created_at) x
        """,
        s=s,
        e=e,
    )
    return None if row["median"] is None else float(row["median"])


async def shortlist_stats(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    return await _one(
        reader,
        f"""
        SELECT count(*) AS saved,
               count(*) FILTER (WHERE status IN ('INVITED', 'ACCEPTED', 'DECLINED')) AS invited,
               count(*) FILTER (WHERE status = 'ACCEPTED') AS accepted,
               count(*) FILTER (WHERE status = 'DECLINED') AS declined
          FROM employer_shortlists WHERE {_in("created_at")}
        """,
        s=s,
        e=e,
    )


async def market_counts(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    return await _one(
        reader,
        f"""
        SELECT
          (SELECT count(DISTINCT candidate_id) FROM candidate_view_events
            WHERE {_in("viewed_at")}) AS candidates_revealed,
          (SELECT count(DISTINCT tenant_id) FROM candidate_view_events
            WHERE {_in("viewed_at")}) AS revealing_employers,
          (SELECT count(*) FROM application_events
            WHERE to_stage = 'HIRED' AND {_in("occurred_at")}) AS hires,
          (SELECT count(*) FROM disputes WHERE kind = 'HIRE' AND {_in("created_at")})
            AS hire_disputes,
          (SELECT count(*) FROM jobs WHERE status = 'PUBLISHED') AS live_jobs
        """,
        s=s,
        e=e,
    )


async def job_breakdowns(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    return await _one(
        reader,
        f"""
        SELECT
          coalesce((SELECT jsonb_agg(jsonb_build_object('key', k, 'count', n)
                                     ORDER BY n DESC, k)
                      FROM (SELECT coalesce(nullif(initcap(trim(location)), ''), 'Not given') AS k,
                                   count(*) AS n
                              FROM jobs WHERE {_in("published_at")}
                             GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 10) x), '[]'::jsonb)
            AS locations,
          coalesce((SELECT jsonb_agg(jsonb_build_object('key', k, 'count', n)
                                     ORDER BY n DESC, k)
                      FROM (SELECT coalesce(work_mode, 'NOT_GIVEN') AS k, count(*) AS n
                              FROM jobs WHERE {_in("published_at")} GROUP BY 1) x), '[]'::jsonb)
            AS work_modes
        """,
        s=s,
        e=e,
    )


# ---------------------------------------------------------------------------
# Add-ons
# ---------------------------------------------------------------------------
async def course_rows(reader: AsyncSession, *, s: datetime, e: datetime) -> list[RowMapping]:
    """One row per course code (a course is versioned, its code is not)."""
    return await _rows(
        reader,
        f"""
        WITH latest AS (
            SELECT DISTINCT ON (code) code, title FROM courses ORDER BY code, version DESC
        )
        SELECT l.code, l.title,
               (SELECT count(*) FROM course_purchases cp JOIN courses c ON c.id = cp.course_id
                 WHERE c.code = l.code AND {_in("cp.purchased_at")}) AS purchases,
               (SELECT count(*) FROM course_completions cc JOIN courses c ON c.id = cc.course_id
                 WHERE c.code = l.code AND {_in("cc.completed_at")}) AS completions,
               (SELECT coalesce(sum(p.amount_minor), 0)
                  FROM course_purchases cp
                  JOIN courses c ON c.id = cp.course_id
                  JOIN payments p ON p.id = cp.payment_id AND p.status = 'SUCCEEDED'
                 WHERE c.code = l.code AND {_in("cp.purchased_at")}) AS revenue_minor
          FROM latest l
         ORDER BY purchases DESC, l.code
        """,
        s=s,
        e=e,
    )


async def interview_stats(reader: AsyncSession, *, s: datetime, e: datetime) -> list[RowMapping]:
    """One row for audio, one for video. A video purchase used for an audio
    interview was bought as video and started as audio."""
    return await _rows(
        reader,
        f"""
        SELECT k.kind,
          (SELECT count(*) FROM interview_purchases b
             JOIN interview_products pr ON pr.id = b.product_id
            WHERE pr.code = k.product AND {_in("b.purchased_at")}) AS purchased,
          (SELECT count(*) FROM interview_sessions
            WHERE mode = k.kind AND {_in("started_at")}) AS started,
          (SELECT count(*) FROM interview_sessions
            WHERE mode = k.kind AND {_in("completed_at")}) AS completed,
          (SELECT count(*) FROM interview_evaluations v
             JOIN interview_sessions i ON i.id = v.session_id
            WHERE i.mode = k.kind AND v.outcome = 'EVALUATED'
              AND {_in("v.created_at")}) AS evaluated,
          (SELECT count(*) FROM interview_evaluations v
             JOIN interview_sessions i ON i.id = v.session_id
            WHERE i.mode = k.kind AND v.outcome = 'FAILED'
              AND {_in("v.created_at")}) AS evaluation_failed,
          (SELECT coalesce(sum(amount_minor), 0) FROM payments
            WHERE purpose = 'INTERVIEW_SESSION' AND item_code = k.product
              AND status = 'SUCCEEDED' AND {_in("settled_at")}) AS revenue_minor
          FROM {_PRACTICE}
         ORDER BY k.kind
        """,
        s=s,
        e=e,
    )


async def employer_interview_stats(
    reader: AsyncSession, *, s: datetime, e: datetime
) -> list[RowMapping]:
    """AI Interviews employers bought for a job, by the kind of package. A student
    may answer a video package in audio; it is still counted under video."""
    return await _rows(
        reader,
        f"""
        SELECT k.kind,
          (SELECT count(*) FROM ai_interview_packages g
            WHERE g.kind = k.kind AND {_in("g.created_at")}) AS packages,
          (SELECT coalesce(sum(g.seats), 0) FROM ai_interview_packages g
            WHERE g.kind = k.kind AND {_in("g.created_at")}) AS seats,
          (SELECT count(*) FROM ai_interviews i
            WHERE i.offered_kind = k.kind AND {_in("i.invited_at")}) AS invited,
          (SELECT count(*) FROM ai_interviews i
            WHERE i.offered_kind = k.kind AND {_in("i.started_at")}) AS started,
          (SELECT count(*) FROM ai_interviews i
            WHERE i.offered_kind = k.kind AND {_in("i.submitted_at")}) AS submitted,
          (SELECT coalesce(sum(p.amount_minor), 0) FROM ai_interview_packages g
             JOIN payments p ON p.id = g.payment_id AND p.status = 'SUCCEEDED'
            WHERE g.kind = k.kind AND {_in("g.created_at")}) AS revenue_minor
          FROM {_PRACTICE}
         ORDER BY k.kind
        """,
        s=s,
        e=e,
    )


async def addon_counts(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    return await _one(
        reader,
        f"""
        SELECT
          (SELECT count(*) FROM questionnaire_responses WHERE {_in("submitted_at")})
            AS questionnaires,
          (SELECT count(*) FROM resume_builder_drafts WHERE {_in("created_at")}) AS drafts,
          (SELECT count(*) FROM resume_builder_drafts WHERE {_in("first_downloaded_at")})
            AS downloaded,
          (SELECT coalesce(sum(download_count), 0) FROM resume_builder_drafts
            WHERE {_in("last_downloaded_at")}) AS downloads,
          (SELECT count(*) FROM resume_builder_drafts WHERE {_in("pushed_at")}) AS pushed,
          coalesce((SELECT jsonb_agg(jsonb_build_object('key', template_key, 'count', n)
                                     ORDER BY n DESC)
                      FROM (SELECT template_key, count(*) AS n FROM resume_builder_drafts
                             WHERE {_in("created_at")} GROUP BY 1) x), '[]'::jsonb) AS templates,
          (SELECT count(*) FROM resume_files WHERE {_in("uploaded_at")}) AS uploads,
          (SELECT count(*) FROM resume_files
            WHERE parse_status = 'FAILED' AND {_in("uploaded_at")}) AS parse_failed,
          (SELECT count(*) FROM resume_files
            WHERE parse_error_code = 'resume_too_long' AND {_in("uploaded_at")}) AS too_long,
          (SELECT count(*) FROM resume_versions WHERE {_in("created_at")}) AS versions_created,
          (SELECT count(*) FROM resume_versions WHERE {_in("confirmed_at")})
            AS versions_confirmed,
          (SELECT count(*) FROM scores WHERE {_in("computed_at")}) AS scores_computed
        """,
        s=s,
        e=e,
    )


# ---------------------------------------------------------------------------
# Colleges
# ---------------------------------------------------------------------------
async def college_totals(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    return await _one(
        reader,
        f"""
        SELECT
          (SELECT count(DISTINCT s.subscriber_id) FROM subscriptions s
             JOIN tenants t ON t.id = s.subscriber_id AND t.type = 'COLLEGE'
            WHERE s.subscriber_type = 'TENANT' AND {_LIVE_SUB}) AS paying_colleges,
          (SELECT coalesce(sum(seats_allocated), 0) FROM college_seats) AS seats_allocated,
          (SELECT coalesce(sum(seats_used), 0) FROM college_seats) AS seats_used,
          (SELECT count(*) FROM student_consents WHERE scope = 'ROSTER'
              AND granted_via = 'REFERRAL_CODE' AND {_in("granted_at")}) AS linked_by_code,
          (SELECT count(*) FROM student_consents WHERE scope = 'ROSTER'
              AND granted_via = 'INVITE' AND {_in("granted_at")}) AS linked_by_invitation,
          (SELECT count(*) FROM roster_entries WHERE {_in("sent_at")}) AS invitations_sent,
          (SELECT count(*) FROM roster_entries
            WHERE invite_state = 'ACCEPTED' AND {_in("responded_at")}) AS invitations_accepted,
          (SELECT count(DISTINCT candidate_id) FROM student_consents
            WHERE scope = 'ROSTER' AND revoked_at IS NULL) AS students_linked_now,
          (SELECT count(DISTINCT sc.candidate_id) FROM student_consents sc
            WHERE sc.scope = 'ROSTER' AND sc.revoked_at IS NULL
              AND EXISTS (SELECT 1 FROM scores x WHERE x.user_id = sc.candidate_id))
            AS students_scored,
          (SELECT count(*) FROM application_events ev
             JOIN applications a ON a.id = ev.application_id
            WHERE ev.to_stage = 'HIRED' AND {_in("ev.occurred_at")}
              AND EXISTS (SELECT 1 FROM student_consents sc
                           WHERE sc.candidate_id = a.candidate_id AND sc.scope = 'ROSTER'
                             AND sc.revoked_at IS NULL)) AS hires_of_linked
        """,
        s=s,
        e=e,
    )


async def college_rows(reader: AsyncSession, *, limit: int = 10) -> list[RowMapping]:
    return await _rows(
        reader,
        """
        SELECT t.id::text AS tenant_id, t.name,
               coalesce(cs.seats_allocated, 0) AS seats_allocated,
               coalesce(cs.seats_used, 0) AS seats_used,
               (SELECT count(DISTINCT sc.candidate_id) FROM student_consents sc
                 WHERE sc.tenant_id = t.id AND sc.scope = 'ROSTER' AND sc.revoked_at IS NULL)
                 AS students_linked
          FROM tenants t
          LEFT JOIN college_seats cs ON cs.tenant_id = t.id
         WHERE t.type = 'COLLEGE' AND t.status = 'ACTIVE'
         ORDER BY students_linked DESC, seats_used DESC, t.name
         LIMIT :limit
        """,
        limit=limit,
    )


# ---------------------------------------------------------------------------
# Strips
# ---------------------------------------------------------------------------
async def pulse(
    reader: AsyncSession, *, now: datetime, today_start: datetime, money: bool
) -> RowMapping:
    return await _one(
        reader,
        """
        WITH b AS (SELECT CAST(:now AS timestamptz) AS n, CAST(:today AS timestamptz) AS d)
        SELECT
          (SELECT count(*) FROM users, b WHERE pool = 'CANDIDATE'
              AND created_at >= b.n - interval '7 days')
          + (SELECT count(*) FROM tenants, b WHERE type IN ('EMPLOYER', 'COLLEGE')
              AND created_at >= b.n - interval '7 days') AS signups_7,
          (SELECT count(*) FROM users, b WHERE pool = 'CANDIDATE'
              AND created_at >= b.n - interval '14 days' AND created_at < b.n - interval '7 days')
          + (SELECT count(*) FROM tenants, b WHERE type IN ('EMPLOYER', 'COLLEGE')
              AND created_at >= b.n - interval '14 days' AND created_at < b.n - interval '7 days')
            AS signups_prev_7,
          (SELECT count(*) FROM applications, b WHERE created_at >= b.n - interval '7 days')
            AS applications_7,
          (SELECT count(*) FROM applications, b WHERE created_at >= b.n - interval '14 days'
              AND created_at < b.n - interval '7 days') AS applications_prev_7,
          (SELECT count(*) FROM application_events, b WHERE to_stage = 'HIRED'
              AND occurred_at >= b.n - interval '7 days') AS hires_7,
          (SELECT count(*) FROM application_events, b WHERE to_stage = 'HIRED'
              AND occurred_at >= b.n - interval '14 days'
              AND occurred_at < b.n - interval '7 days') AS hires_prev_7,
          (SELECT count(*) FROM payments, b WHERE status = 'SUCCEEDED' AND settled_at >= b.d)
            AS payments_today,
          (SELECT coalesce(sum(amount_minor), 0) FROM payments, b
            WHERE status = 'SUCCEEDED' AND settled_at >= b.d) AS revenue_today,
          CASE WHEN :money THEN (
              SELECT coalesce(sum(amount_minor), 0) FROM payments, b
              WHERE status = 'SUCCEEDED' AND settled_at <= b.n
          ) END AS lifetime_revenue_minor,
          (SELECT count(*) FROM payments, b WHERE status = 'FAILED' AND updated_at >= b.d)
            AS failed_today
        """,
        now=now,
        today=today_start,
        money=money,
    )


async def kyb_strip(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    return await _one(
        reader,
        f"""
        SELECT
          (SELECT count(*) FROM kyb_submissions WHERE {_in("submitted_at")}) AS submitted,
          (SELECT count(*) FROM kyb_submissions
            WHERE auto_approved AND {_in("submitted_at")}) AS auto_approved,
          (SELECT count(*) FROM kyb_submissions k WHERE {_in("k.submitted_at")}
              AND (k.previous_submission_id IS NOT NULL OR EXISTS (
                   SELECT 1 FROM kyb_reviews r WHERE r.submission_id = k.id
                      AND r.decision = 'MORE_INFO_REQUIRED'))) AS resubmitted,
          (SELECT count(*) FROM kyb_reviews
            WHERE decision IN ('APPROVED', 'REJECTED', 'MORE_INFO_REQUIRED')
              AND {_in("reviewed_at")}) AS decided,
          (SELECT count(*) FROM kyb_reviews WHERE decision = 'APPROVED'
              AND {_in("reviewed_at")}) AS approved,
          (SELECT count(*) FROM kyb_reviews WHERE decision = 'MORE_INFO_REQUIRED'
              AND {_in("reviewed_at")}) AS sent_back,
          (SELECT count(*) FROM kyb_reviews WHERE decision = 'REJECTED'
              AND {_in("reviewed_at")}) AS rejected,
          (SELECT percentile_cont(0.5) WITHIN GROUP (
                    ORDER BY extract(epoch FROM r.reviewed_at - k.submitted_at) / 3600)
             FROM kyb_reviews r JOIN kyb_submissions k ON k.id = r.submission_id
            WHERE r.decision IN ('APPROVED', 'REJECTED', 'MORE_INFO_REQUIRED')
              AND k.submitted_at IS NOT NULL AND r.reviewed_at >= k.submitted_at
              AND {_in("r.reviewed_at")}) AS median_hours
        """,
        s=s,
        e=e,
    )


async def integrity_strip(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    return await _one(
        reader,
        f"""
        SELECT
          (SELECT count(*) FROM integrity_signals WHERE {_in("created_at")}) AS raised,
          (SELECT count(*) FROM integrity_signals WHERE severity = 'HIGH'
              AND {_in("created_at")}) AS high,
          (SELECT count(*) FROM integrity_signals WHERE severity = 'MEDIUM'
              AND {_in("created_at")}) AS medium,
          (SELECT count(*) FROM integrity_signals WHERE severity = 'LOW'
              AND {_in("created_at")}) AS low,
          (SELECT count(*) FROM integrity_signals WHERE {_in("resolved_at")}) AS resolved,
          (SELECT percentile_cont(0.5) WITHIN GROUP (
                    ORDER BY extract(epoch FROM resolved_at - created_at) / 3600)
             FROM integrity_signals WHERE {_in("resolved_at")}) AS median_hours,
          (SELECT count(DISTINCT candidate_id) FROM integrity_signals
            WHERE {_HELD_BACK}) AS held_back,
          coalesce((SELECT jsonb_agg(jsonb_build_object(
                        'rule_id', rule_id, 'raised', raised, 'cleared', cleared,
                        'confirmed', confirmed) ORDER BY raised DESC, rule_id)
                      FROM (SELECT rule_id, count(*) AS raised,
                                   count(*) FILTER (WHERE state = 'CLEARED') AS cleared,
                                   count(*) FILTER (WHERE state = 'CONFIRMED') AS confirmed
                              FROM integrity_signals WHERE {_in("created_at")}
                             GROUP BY rule_id) x), '[]'::jsonb) AS rules
        """,
        s=s,
        e=e,
    )


async def dispute_strip(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    return await _one(
        reader,
        f"""
        SELECT
          (SELECT count(*) FROM disputes WHERE {_in("created_at")}) AS opened,
          (SELECT count(*) FROM disputes WHERE {_in("resolved_at")}) AS closed,
          coalesce((SELECT jsonb_agg(jsonb_build_object('key', kind, 'count', n)
                                     ORDER BY n DESC, kind)
                      FROM (SELECT kind, count(*) AS n FROM disputes
                             WHERE {_in("created_at")} GROUP BY kind) x), '[]'::jsonb) AS by_kind,
          (SELECT percentile_cont(0.5) WITHIN GROUP (
                    ORDER BY extract(epoch FROM resolved_at - created_at) / 3600)
             FROM disputes WHERE {_in("resolved_at")}) AS median_hours,
          (SELECT count(*) FROM disputes WHERE state IN ('OPEN', 'IN_REVIEW')
              AND assigned_to IS NULL AND created_at < now() - interval '48 hours')
            AS unassigned_48,
          (SELECT count(*) FROM application_events
            WHERE to_stage = 'HIRED' AND {_in("occurred_at")}) AS hires,
          (SELECT count(*) FROM disputes WHERE kind = 'HIRE' AND {_in("created_at")})
            AS hire_disputes
        """,
        s=s,
        e=e,
    )


async def support_strip(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    return await _one(
        reader,
        f"""
        SELECT
          (SELECT count(*) FROM support_threads WHERE {_in("created_at")}) AS opened,
          (SELECT count(*) FROM support_threads WHERE {_in("closed_at")}) AS closed,
          (SELECT count(*) FROM support_thread_events
            WHERE kind = 'REOPENED' AND {_in("created_at")}) AS reopened,
          (SELECT count(*) FROM support_threads WHERE state <> 'CLOSED') AS open_now,
          (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY minutes)
             FROM (SELECT extract(epoch FROM min(m.created_at) - t.created_at) / 60 AS minutes
                     FROM support_threads t
                     JOIN support_messages m ON m.thread_id = t.id AND m.author = 'STAFF'
                    WHERE {_in("t.created_at")}
                    GROUP BY t.id, t.created_at) x) AS median_first_reply_minutes,
          (SELECT percentile_cont(0.5) WITHIN GROUP (
                    ORDER BY extract(epoch FROM closed_at - created_at) / 3600)
             FROM support_threads WHERE {_in("closed_at")}) AS median_close_hours,
          coalesce((SELECT jsonb_agg(jsonb_build_object('key', topic, 'count', n)
                                     ORDER BY n DESC, topic)
                      FROM (SELECT topic, count(*) AS n FROM support_threads
                             WHERE {_in("created_at")} GROUP BY topic) x), '[]'::jsonb)
            AS by_topic
        """,
        s=s,
        e=e,
    )


async def lead_cohorts(reader: AsyncSession, *, s: datetime, e: datetime) -> list[RowMapping]:
    """Sign-ups by IST week (Monday first), by the stage the follow-up list
    computes for them today."""
    return await _rows(
        reader,
        _LEADS_CTE
        + f"""
        SELECT date_trunc('week', created_at AT TIME ZONE '{_TZ}')::date AS week_start,
               count(*) AS signed_up,
               count(*) FILTER (WHERE stage = 'PROFILE_COMPLETE') AS profile_complete,
               count(*) FILTER (WHERE stage = 'RESUME_DOWNLOADED') AS resume_downloaded,
               count(*) FILTER (WHERE stage = 'RESUME_READY') AS resume_ready,
               count(*) FILTER (WHERE stage = 'COLLEGE_SEAT') AS college_seat,
               count(*) FILTER (WHERE stage = 'PAID') AS paid
          FROM staged
         WHERE {_in("created_at")}
         GROUP BY 1 ORDER BY 1 DESC
        """,
        s=s,
        e=e,
    )


async def organisations_strip(reader: AsyncSession) -> RowMapping:
    return await _one(
        reader,
        f"""
        WITH paying AS (
            SELECT s.subscriber_id AS tenant_id, max(s.current_period_end) AS ends
              FROM subscriptions s
              JOIN tenants t ON t.id = s.subscriber_id AND t.type = 'EMPLOYER'
             WHERE s.subscriber_type = 'TENANT' AND {_LIVE_SUB}
             GROUP BY s.subscriber_id
        )
        SELECT
          (SELECT count(*) FROM paying) AS paying_employers,
          (SELECT count(*) FROM paying p WHERE EXISTS (
              SELECT 1 FROM jobs j WHERE j.tenant_id = p.tenant_id AND j.status = 'PUBLISHED'))
            AS with_live_job,
          (SELECT count(*) FROM paying p
            WHERE NOT EXISTS (SELECT 1 FROM jobs j WHERE j.tenant_id = p.tenant_id
                                AND j.published_at > now() - interval '14 days')
              AND NOT EXISTS (SELECT 1 FROM applications a
                                JOIN application_events ev ON ev.application_id = a.id
                               WHERE a.tenant_id = p.tenant_id AND ev.actor_type = 'EMPLOYER'
                                 AND ev.occurred_at > now() - interval '14 days'))
            AS quiet,
          (SELECT count(*) FROM paying WHERE ends < now() + interval '30 days') AS renewals_due,
          (SELECT count(DISTINCT s.subscriber_id) FROM subscriptions s
             JOIN tenants t ON t.id = s.subscriber_id AND t.type = 'COLLEGE'
            WHERE s.subscriber_type = 'TENANT' AND {_LIVE_SUB}) AS paying_colleges,
          (SELECT coalesce(sum(seats_allocated), 0) FROM college_seats) AS seats_allocated,
          (SELECT coalesce(sum(seats_used), 0) FROM college_seats) AS seats_used
        """,
    )


async def candidates_strip(reader: AsyncSession) -> RowMapping:
    return await _one(
        reader,
        f"""
        WITH c AS (SELECT id, created_at FROM users
                    WHERE pool = 'CANDIDATE' AND status = 'ACTIVE')
        SELECT
          (SELECT count(*) FROM c) AS active,
          (SELECT count(*) FROM c WHERE EXISTS (SELECT 1 FROM scores x WHERE x.user_id = c.id))
            AS scored,
          (SELECT count(*) FROM c WHERE EXISTS (
              SELECT 1 FROM subscriptions s
               WHERE s.subscriber_type = 'USER' AND s.subscriber_id = c.id AND {_LIVE_SUB})
              OR EXISTS (SELECT 1 FROM college_seat_assignments a
                          WHERE a.candidate_id = c.id AND a.released_at IS NULL))
            AS with_access,
          (SELECT count(DISTINCT candidate_id) FROM integrity_signals
            WHERE {_HELD_BACK}) AS held_back,
          (SELECT count(*) FROM c WHERE created_at >= now() - interval '7 days')
            AS signed_up_7
        """,
    )


async def course_strip(reader: AsyncSession, *, s: datetime, e: datetime) -> list[RowMapping]:
    return await _rows(
        reader,
        f"""
        WITH latest AS (
            SELECT DISTINCT ON (code) code, title FROM courses ORDER BY code, version DESC
        )
        SELECT l.code, l.title,
               (SELECT count(*) FROM course_purchases cp JOIN courses c ON c.id = cp.course_id
                 WHERE c.code = l.code AND {_in("cp.purchased_at")}) AS purchases,
               (SELECT count(DISTINCT lp.user_id) FROM course_lesson_progress lp
                  JOIN course_lessons cl ON cl.id = lp.lesson_id
                  JOIN course_modules cm ON cm.id = cl.module_id
                 WHERE cm.course_code = l.code AND {_in("lp.first_opened_at")})
                 AS learners_started,
               (SELECT count(*) FROM course_completions cc JOIN courses c ON c.id = cc.course_id
                 WHERE c.code = l.code AND {_in("cc.completed_at")}) AS completions,
               (SELECT coalesce(sum(p.amount_minor), 0) FROM course_purchases cp
                  JOIN courses c ON c.id = cp.course_id
                  JOIN payments p ON p.id = cp.payment_id AND p.status = 'SUCCEEDED'
                 WHERE c.code = l.code AND {_in("cp.purchased_at")}) AS revenue_minor,
               coalesce((SELECT jsonb_agg(jsonb_build_object(
                             'lesson_id', cl.id::text, 'title', cl.title,
                             'module_title', cm.title,
                             'started', (SELECT count(*) FROM course_lesson_progress lp
                                          WHERE lp.lesson_id = cl.id
                                            AND {_in("lp.first_opened_at")}),
                             'completed', (SELECT count(*) FROM course_lesson_progress lp
                                            WHERE lp.lesson_id = cl.id
                                              AND {_in("lp.completed_at")}))
                             ORDER BY cm.sort_order, cl.sort_order)
                           FROM course_lessons cl
                           JOIN course_modules cm ON cm.id = cl.module_id
                          WHERE cm.course_code = l.code AND cm.active AND cl.active),
                        '[]'::jsonb) AS lessons
          FROM latest l
         ORDER BY purchases DESC, l.code
        """,
        s=s,
        e=e,
    )


async def discount_strip(reader: AsyncSession, *, s: datetime, e: datetime) -> RowMapping:
    """`repeat_*`: payers whose first subscription payment settled in the
    window, split by whether it used a code, and how many paid again since."""
    return await _one(
        reader,
        f"""
        WITH firsts AS (
            SELECT DISTINCT ON (user_id) user_id, id, settled_at,
                   discount_code_id IS NOT NULL AS with_code
              FROM payments
             WHERE status = 'SUCCEEDED' AND purpose = 'SUBSCRIPTION'
             ORDER BY user_id, settled_at
        ), cohort AS (
            SELECT f.*, EXISTS (
                SELECT 1 FROM payments p WHERE p.user_id = f.user_id AND p.id <> f.id
                   AND p.status = 'SUCCEEDED' AND p.purpose IN ('SUBSCRIPTION', 'MANDATE_DEBIT')
                   AND p.settled_at > f.settled_at) AS repeated
              FROM firsts f WHERE {_in("f.settled_at")}
        )
        SELECT
          (SELECT count(*) FROM discount_redemptions WHERE {_in("redeemed_at")}) AS redemptions,
          (SELECT coalesce(sum(discount_minor), 0) FROM discount_redemptions
            WHERE {_in("redeemed_at")}) AS discount_minor,
          (SELECT coalesce(sum(amount_minor), 0) FROM discount_redemptions
            WHERE {_in("redeemed_at")}) AS net_minor,
          (SELECT coalesce(sum(list_amount_minor), 0) FROM discount_redemptions
            WHERE {_in("redeemed_at")}) AS list_minor,
          (SELECT count(*) FROM cohort WHERE with_code) AS with_code,
          (SELECT count(*) FROM cohort WHERE with_code AND repeated) AS with_code_repeated,
          (SELECT count(*) FROM cohort WHERE NOT with_code) AS without_code,
          (SELECT count(*) FROM cohort WHERE NOT with_code AND repeated)
            AS without_code_repeated,
          coalesce((SELECT jsonb_agg(jsonb_build_object('key', code, 'count', n,
                                                        'amount_minor', amt)
                                     ORDER BY n DESC, code)
                      FROM (SELECT c.code, count(*) AS n, sum(r.discount_minor) AS amt
                              FROM discount_redemptions r
                              JOIN discount_codes c ON c.id = r.discount_code_id
                             WHERE {_in("r.redeemed_at")}
                             GROUP BY c.code ORDER BY 2 DESC, 1 LIMIT 5) x), '[]'::jsonb)
            AS top_codes
        """,
        s=s,
        e=e,
    )


# ---------------------------------------------------------------------------
# Day by day, for the strips' drill-down pages (2026-12-02)
# ---------------------------------------------------------------------------
#: strip -> (key, table, the instant it counts by, an extra condition).
#: Each line is one series on that strip's page, counted per IST day.
STRIP_DAILY: dict[str, tuple[tuple[str, str, str, str], ...]] = {
    "kyb": (
        ("submitted", "kyb_submissions", "submitted_at", "true"),
        ("approved", "kyb_reviews", "reviewed_at", "decision = 'APPROVED'"),
        ("sent_back", "kyb_reviews", "reviewed_at", "decision = 'MORE_INFO_REQUIRED'"),
        ("rejected", "kyb_reviews", "reviewed_at", "decision = 'REJECTED'"),
    ),
    "integrity": (
        ("raised", "integrity_signals", "created_at", "true"),
        ("high", "integrity_signals", "created_at", "severity = 'HIGH'"),
        ("resolved", "integrity_signals", "resolved_at", "true"),
    ),
    "disputes": (
        ("opened", "disputes", "created_at", "true"),
        ("closed", "disputes", "resolved_at", "true"),
    ),
    "support": (
        ("opened", "support_threads", "created_at", "true"),
        ("closed", "support_threads", "closed_at", "true"),
    ),
    "leads": (
        ("signed_up", "users", "created_at", "pool = 'CANDIDATE'"),
        (
            "paid",
            "payments",
            "settled_at",
            "status = 'SUCCEEDED' AND subscriber_type = 'USER'"
            " AND purpose IN ('SUBSCRIPTION', 'MANDATE_DEBIT')",
        ),
    ),
    "courses": (
        ("purchases", "course_purchases", "purchased_at", "true"),
        ("completions", "course_completions", "completed_at", "true"),
    ),
    "discounts": (("redemptions", "discount_redemptions", "redeemed_at", "true"),),
}


async def strip_daily(
    reader: AsyncSession, strip: str, *, s: datetime, e: datetime
) -> list[RowMapping]:
    parts = [
        f"SELECT {_day(col)} AS day, '{key}' AS key, count(*) AS n"
        f" FROM {table} WHERE {cond} AND {_in(col)} GROUP BY 1"
        for key, table, col, cond in STRIP_DAILY[strip]
    ]
    return await _rows(reader, "\nUNION ALL\n".join(parts), s=s, e=e)
