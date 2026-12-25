"""Referral analytics. Event days and the link-click cohort are deliberately distinct."""

from datetime import date, datetime

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.schemas import ApiSchema
from app.core.tenant import TenantContext
from app.modules.admin.analytics_schemas import DayValues, Window
from app.modules.admin.analytics_service import _range_meta, _read, _window, _window_out
from app.modules.admin.service import _now
from app.modules.candidate import referrals
from app.modules.college.domain import format_code


class Counts(ApiSchema):
    clicks: int
    starts: int
    registrations: int
    paid: int
    eligible: int
    points: int


class Group(Counts):
    label: str


class Record(ApiSchema):
    referrer: str
    invitee: str
    registered_at: datetime
    paid_at: datetime | None
    status: str
    purpose: str | None
    points: int
    utm_source: str | None
    utm_medium: str | None
    utm_campaign: str | None
    utm_content: str | None
    utm_term: str | None


class Report(ApiSchema):
    window: Window
    totals: Counts
    funnel: dict[str, int]
    conversion_rate: float | None
    subscriptions: int
    purchases: int
    daily: list[DayValues]
    groups: dict[str, list[Group]]
    history: list[Record]
    more: bool
    points_per_payment: int
    can_configure: bool


# Each branch uses its own time index. Keep names and high-cardinality tracking
# strings out of the response, except for the bounded breakdowns and history page.
_EVENTS = text("""
    WITH events AS (
        SELECT referrer_id,utm_source,utm_medium,utm_campaign,clicked_at AS at,
               'click' AS kind,0 AS points FROM referral_journeys
          WHERE clicked_at>=:s AND clicked_at<:e
        UNION ALL
        SELECT referrer_id,utm_source,utm_medium,utm_campaign,started_at,'start',0
          FROM referral_journeys WHERE started_at>=:s AND started_at<:e
        UNION ALL
        SELECT referrer_id,utm_source,utm_medium,utm_campaign,registered_at,'registration',0
          FROM referral_journeys WHERE registered_at>=:s AND registered_at<:e
        UNION ALL
        SELECT r.referrer_id,j.utm_source,j.utm_medium,j.utm_campaign,r.paid_at,'paid',r.points
          FROM referral_rewards r LEFT JOIN referral_journeys j USING(referred_id)
          WHERE r.paid_at>=:s AND r.paid_at<:e
    ), counts AS (
        SELECT CASE WHEN grouping(referrer_id)=0 THEN 'referrer'
                    WHEN grouping(utm_source)=0 THEN 'source'
                    WHEN grouping(utm_medium)=0 THEN 'medium'
                    WHEN grouping(utm_campaign)=0 THEN 'campaign'
                    WHEN grouping(day)=0 THEN 'day' ELSE 'total' END AS dimension,
               referrer_id, coalesce(utm_source,utm_medium,utm_campaign,day::text) AS label,
               count(*) FILTER (WHERE kind='click') AS clicks,
               count(*) FILTER (WHERE kind='start') AS starts,
               count(*) FILTER (WHERE kind='registration') AS registrations,
               count(*) FILTER (WHERE kind='paid') AS paid,
               count(*) FILTER (WHERE points>0) AS eligible, coalesce(sum(points),0) AS points
        FROM (SELECT *, (at AT TIME ZONE 'Asia/Kolkata')::date AS day FROM events) activity
        GROUP BY GROUPING SETS ((), (referrer_id),(utm_source),(utm_medium),(utm_campaign),(day))
    ), ranked AS (
        SELECT *, row_number() OVER (PARTITION BY dimension ORDER BY paid DESC,
            registrations DESC, clicks DESC, label, referrer_id) AS position FROM counts
    )
    SELECT ranked.*, c.code, CASE WHEN :names THEN p.full_name END AS name
    FROM ranked LEFT JOIN personal_codes c ON c.user_id=referrer_id
    LEFT JOIN candidate_profiles p ON p.user_id=referrer_id
    WHERE dimension IN ('total','day') OR position<=50 ORDER BY position
""")

_FUNNEL = text("""
    SELECT count(*) AS clicks,count(started_at) AS starts,
           count(registered_at) AS registrations,count(r.payment_id) AS paid
    FROM referral_journeys j LEFT JOIN referral_rewards r USING(referred_id)
    WHERE j.clicked_at>=:s AND j.clicked_at<:e
""")

# Subsequent renewals and purchases are revenue events, never extra conversions.
_PAYMENTS = text("""
    SELECT count(*) FILTER (WHERE p.purpose IN ('SUBSCRIPTION','MANDATE_DEBIT')) AS subscriptions,
           count(*) FILTER (WHERE p.purpose IN ('COURSE','INTERVIEW_SESSION')) AS purchases
    FROM referral_rewards r JOIN payments p ON p.user_id=r.referred_id
    WHERE p.settled_at>=:s AND p.settled_at<:e AND p.amount_minor>0
      AND p.signature_verified_at IS NOT NULL AND p.status='SUCCEEDED'
      AND p.subscriber_type IS DISTINCT FROM 'TENANT'
""")

_HISTORY = text("""
    SELECT a.code, b.code AS invitee_code, j.registered_at, r.paid_at,
           coalesce(r.points,0) AS points,
           j.utm_source,j.utm_medium,j.utm_campaign,j.utm_content,j.utm_term,
           CASE WHEN :names THEN p.full_name END AS name,
           CASE WHEN :names THEN q.full_name END AS invitee_name,
           (SELECT purpose FROM payments WHERE id=r.payment_id) AS purpose,
           coalesce((SELECT status FROM payments WHERE id=r.payment_id),
                    (SELECT status FROM payments WHERE user_id=j.referred_id AND amount_minor>0
                       ORDER BY created_at DESC LIMIT 1),'UNPAID') AS status
    FROM referral_journeys j JOIN personal_codes a ON j.referrer_id=a.user_id
    JOIN personal_codes b ON j.referred_id=b.user_id
    LEFT JOIN referral_rewards r USING(referred_id)
    LEFT JOIN candidate_profiles p ON p.user_id=j.referrer_id
    LEFT JOIN candidate_profiles q ON q.user_id=j.referred_id
    WHERE ((j.registered_at>=:s AND j.registered_at<:e) OR (r.paid_at>=:s AND r.paid_at<:e))
      AND (:query='' OR strpos(a.code,:code)>0 OR strpos(b.code,:code)>0
           OR (:names AND (strpos(lower(p.full_name),:query)>0
                            OR strpos(lower(q.full_name),:query)>0)))
    ORDER BY j.registered_at DESC,j.id DESC LIMIT 21 OFFSET :offset
""")


def _label(code: str | None, name: str | None) -> str:
    if not code:
        return "Removed account"
    invite = "BP-" + format_code(code)
    return f"{name} · {invite}" if name else invite


async def report(
    session: AsyncSession,
    ctx: TenantContext,
    start: date | None,
    end: date | None,
    q: str,
    offset: int,
    request_id: str | None,
) -> Report:
    now = _now(None)
    window = _window(start, end, now)
    query = q.strip().lower()
    args = {
        "s": window.start_at,
        "e": window.end_at,
        "names": ctx.can("candidates.view"),
        "query": query,
        "code": query.upper().removeprefix("BP-").replace("-", "") or "!",
        "offset": offset,
    }
    async with _read(session, ctx, "referrals", request_id, **_range_meta(window)) as reader:
        rows = (await reader.execute(_EVENTS, args)).mappings().all()
        funnel = dict((await reader.execute(_FUNNEL, args)).mappings().one())
        payments = (await reader.execute(_PAYMENTS, args)).mappings().one()
        records = (await reader.execute(_HISTORY, args)).mappings().all()

    groups: dict[str, list[Group]] = {"referrer": [], "source": [], "medium": [], "campaign": []}
    daily = {}
    totals = {}
    for row in rows:
        metrics = {key: row[key] for key in Counts.model_fields}
        dimension = row["dimension"]
        if dimension == "total":
            totals = metrics
        elif dimension == "day":
            daily[row["label"]] = metrics
        else:
            label = (
                _label(row["code"], row["name"])
                if dimension == "referrer"
                else row["label"] or "Unspecified"
            )
            groups[dimension].append(Group(label=label, **metrics))

    history = []
    for record in records[:20]:
        data = dict(record)
        data["referrer"] = _label(data.pop("code"), data.pop("name"))
        data["invitee"] = _label(data.pop("invitee_code"), data.pop("invitee_name"))
        history.append(Record(**data))

    empty = dict.fromkeys(Counts.model_fields, 0)
    return Report(
        window=_window_out(window, now),
        totals=Counts(**totals),
        subscriptions=payments["subscriptions"],
        purchases=payments["purchases"],
        funnel=funnel,
        conversion_rate=funnel["paid"] / funnel["clicks"] if funnel["clicks"] else None,
        daily=[DayValues(date=d, values=daily.get(d.isoformat(), empty)) for d in window.dates()],
        groups=groups,
        history=history,
        more=len(records) > 20,
        points_per_payment=(await referrals.settings(session)).points,
        can_configure=ctx.can("referrals.configure"),
    )
