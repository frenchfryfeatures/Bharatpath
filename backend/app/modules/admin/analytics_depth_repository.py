"""admin - the People and Employers analytics queries (2026-12-01)

The Analytics page's two in-depth tabs. Same rules as
`analytics_repository`: the read-only bypass session `service._reveal`
opened, counts only, IST days, windows `>= :s AND < :e`.

**Grouped by the raw value, banded in Python.** Each dimension comes back
as `(dim, key, n)` rows keyed on what is stored (months of experience, a
salary in rupees, a qualification's words); `admin.domain` turns those into
bands, so the band edges live once and are unit-tested. No row carries a
person's id, and free text is folded under the floor before it leaves the
service.

**Never gender, never age.** `career.details.gender` exists and is not read
here (invariant 5, and the approach's decision: a client call). The passing
year is read only as how long ago a course ended.

Candidate attributes are a snapshot of every ACTIVE candidate account now;
the window applies to the journey (who signed up in it) and the headline
movement. Employer attributes are every employer organisation; the job mix
is jobs published in the window.
"""

# ruff: noqa: S608 - every interpolation is a module constant or a column name, never a value

from __future__ import annotations

from dataclasses import astuple, dataclass
from datetime import datetime
from typing import Any, Final

from sqlalchemy.engine import RowMapping
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.admin.analytics_repository import _HELD_BACK, _LIVE_SUB, _TZ, _in, _one, _rows

# ---------------------------------------------------------------------------
# People
# ---------------------------------------------------------------------------
#: Every active candidate account, with their profile's two JSON blocks.
_CANDIDATES_ALL = """
    c0 AS (
        SELECT u.id, u.created_at, coalesce(u.locale, 'en') AS locale,
               p.city, p.state_code,
               coalesce(p.career -> 'details', '{}'::jsonb) AS d,
               coalesce(p.career -> 'preferences', '{}'::jsonb) AS pr,
               coalesce((p.career ->> 'completed')::boolean, false) AS completed
          FROM users u
          LEFT JOIN candidate_profiles p ON p.user_id = u.id
         WHERE u.pool = 'CANDIDATE' AND u.status = 'ACTIVE'
    )"""


@dataclass(frozen=True)
class PeopleFilter:
    """A segment of the People tab. Every value is bound, never spliced."""

    work_status: str | None = None
    state: str | None = None
    band: str | None = None
    college_linked: bool | None = None

    @property
    def active(self) -> bool:
        return any(v is not None for v in astuple(self))

    def where(self) -> tuple[str, dict[str, Any]]:
        """Conditions over `c0`, as `AND ...`, and their parameters."""
        conds: list[str] = []
        params: dict[str, Any] = {}
        if self.work_status is not None:
            conds.append("c0.d ->> 'work_status' = :f_work_status")
            params["f_work_status"] = self.work_status
        if self.state is not None:
            conds.append("c0.state_code = :f_state")
            params["f_state"] = self.state
        if self.band is not None:
            conds.append(
                "(SELECT sd.band FROM candidate_search_documents sd WHERE sd.user_id = c0.id"
                " ORDER BY sd.computed_at DESC LIMIT 1) = :f_band"
            )
            params["f_band"] = self.band
        if self.college_linked is not None:
            linked = (
                "EXISTS (SELECT 1 FROM student_consents sc WHERE sc.candidate_id = c0.id"
                " AND sc.scope = 'ROSTER' AND sc.revoked_at IS NULL)"
            )
            conds.append(linked if self.college_linked else f"NOT {linked}")
        return "".join(f" AND {c}" for c in conds), params


def _candidates(flt: PeopleFilter) -> tuple[str, dict[str, Any]]:
    """The `c` CTE: every active candidate in the segment."""
    where, params = flt.where()
    return f"{_CANDIDATES_ALL},\n    c AS (SELECT * FROM c0 WHERE true{where})", params


def _in_segment(flt: PeopleFilter, col: str) -> str:
    """`AND col IN (the segment)` when a segment is chosen; the query must
    then carry `_candidates(flt)` in its WITH."""
    return f" AND {col} IN (SELECT id FROM c)" if flt.active else ""


#: Total declared months of experience.
_MONTHS = (
    "(coalesce((c.d ->> 'experience_years')::int, 0) * 12"
    " + coalesce((c.d ->> 'experience_months')::int, 0))"
)

#: (dimension, the text it groups by). Scalars over `c`.
_PEOPLE_SCALARS: Final[tuple[tuple[str, str], ...]] = (
    ("work_status", "nullif(c.d ->> 'work_status', '')"),
    ("currently_employed", "nullif(c.d ->> 'currently_employed', '')"),
    ("notice_period", "nullif(c.d ->> 'notice_period', '')"),
    ("course_type", "nullif(c.d ->> 'course_type', '')"),
    ("qualification", "lower(nullif(trim(c.d ->> 'highest_qualification'), ''))"),
    ("passing_year", "(c.d ->> 'passing_year')"),
    ("course", "initcap(lower(nullif(trim(c.d ->> 'course'), '')))"),
    ("specialization", "initcap(lower(nullif(trim(c.d ->> 'specialization'), '')))"),
    ("industry", "nullif(trim(c.d ->> 'industry'), '')"),
    ("department", "nullif(trim(c.d ->> 'department'), '')"),
    ("role_category", "nullif(trim(c.d ->> 'role_category'), '')"),
    ("job_role", "nullif(trim(c.d ->> 'job_role'), '')"),
    ("state", "c.state_code"),
    ("city", "initcap(lower(nullif(trim(c.city), '')))"),
    ("locale", "c.locale"),
    # Only a candidate who saved the preferences tab has answered; the rest
    # are not given, not "no".
    (
        "relocation",
        "CASE WHEN NOT (c.pr ? 'open_to_relocation') THEN NULL"
        " WHEN (c.pr ->> 'open_to_relocation')::boolean THEN 'YES' ELSE 'NO' END",
    ),
    (
        "expected_pay",
        "CASE WHEN c.d ->> 'preferred_salary' IS NULL THEN NULL"
        " WHEN c.d ->> 'preferred_salary_currency' = 'USD' THEN 'USD'"
        " ELSE c.d ->> 'preferred_salary' END",
    ),
    ("experience", f"coalesce(nullif(c.d ->> 'work_status', ''), '-') || ':' || {_MONTHS}"),
)

#: (dimension, the JSON array under `c` it unnests).
_PEOPLE_ARRAYS: Final[tuple[tuple[str, str], ...]] = (
    ("skill", "c.d -> 'key_skills'"),
    ("preferred_location", "c.d -> 'preferred_locations'"),
    ("work_mode", "c.pr -> 'work_modes'"),
    ("job_type", "c.pr -> 'job_types'"),
    ("preferred_role", "c.pr -> 'preferred_roles'"),
    ("preferred_industry", "c.pr -> 'preferred_industries'"),
)

#: Arrays whose values are free text: grouped case-blind, shown as written.
_FREE_TEXT_ARRAYS: Final = frozenset(
    {"skill", "preferred_location", "preferred_role", "preferred_industry"}
)


async def people_dimensions(reader: AsyncSession, flt: PeopleFilter) -> list[RowMapping]:
    """`(dim, key, n)` for every dimension, over every active candidate.
    `key` is NULL where nothing was given."""
    parts = [
        f"SELECT '{dim}' AS dim, {expr} AS key, count(*) AS n FROM c GROUP BY 2"
        for dim, expr in _PEOPLE_SCALARS
    ]
    for dim, expr in _PEOPLE_ARRAYS:
        if dim in _FREE_TEXT_ARRAYS:
            parts.append(
                f"""SELECT '{dim}', min(trim(v)), count(DISTINCT c.id)
                      FROM c, jsonb_array_elements_text(
                              CASE WHEN jsonb_typeof({expr}) = 'array' THEN {expr}
                                   ELSE '[]'::jsonb END) v
                     WHERE trim(v) <> ''
                     GROUP BY lower(trim(v))"""
            )
        else:
            parts.append(
                f"""SELECT '{dim}', v, count(DISTINCT c.id)
                      FROM c, jsonb_array_elements_text(
                              CASE WHEN jsonb_typeof({expr}) = 'array' THEN {expr}
                                   ELSE '[]'::jsonb END) v
                     GROUP BY 2"""
            )
    union = "\nUNION ALL\n".join(parts)
    cte, params = _candidates(flt)
    return await _rows(reader, f"WITH {cte}\n{union}", **params)


async def people_pay_by_experience(reader: AsyncSession, flt: PeopleFilter) -> list[RowMapping]:
    """Expected pay (INR) against declared experience: `(work_status,
    months, pay, n)`, for the medians by experience band."""
    cte, params = _candidates(flt)
    return await _rows(
        reader,
        f"""
        WITH {cte}
        SELECT coalesce(c.d ->> 'work_status', '') AS work_status, {_MONTHS} AS months,
               (c.d ->> 'preferred_salary')::bigint AS pay, count(*) AS n
          FROM c
         WHERE c.d ->> 'preferred_salary' IS NOT NULL
           AND coalesce(c.d ->> 'preferred_salary_currency', 'INR') = 'INR'
         GROUP BY 1, 2, 3
        """,
        **params,
    )


async def people_bands(reader: AsyncSession, flt: PeopleFilter) -> list[RowMapping]:
    """Each scored candidate's newest band beside their declared experience
    and qualification: `(band, band_rank, work_status, months,
    qualification, n)`. Bands only, never a score."""
    cte, params = _candidates(flt)
    return await _rows(
        reader,
        f"""
        WITH {cte},
        b AS (SELECT DISTINCT ON (user_id) user_id, band, band_rank
                FROM candidate_search_documents
               ORDER BY user_id, computed_at DESC)
        SELECT b.band, b.band_rank, coalesce(c.d ->> 'work_status', '') AS work_status,
               {_MONTHS} AS months,
               lower(nullif(trim(c.d ->> 'highest_qualification'), '')) AS qualification,
               count(*) AS n
          FROM b JOIN c ON c.id = b.user_id
         GROUP BY 1, 2, 3, 4, 5
        """,
        **params,
    )


async def people_snapshot(reader: AsyncSession, flt: PeopleFilter) -> RowMapping:
    """Where every active candidate in the segment stands now."""
    cte, params = _candidates(flt)
    return await _one(
        reader,
        f"""
        WITH {cte}
        SELECT
          (SELECT count(*) FROM c) AS active,
          (SELECT count(*) FROM c WHERE completed) AS profile_complete,
          (SELECT count(*) FROM c WHERE EXISTS (
              SELECT 1 FROM resume_versions rv
               WHERE rv.user_id = c.id AND rv.confirmed_at IS NOT NULL)) AS cv_confirmed,
          (SELECT count(*) FROM c WHERE EXISTS (SELECT 1 FROM scores x WHERE x.user_id = c.id))
            AS scored,
          (SELECT count(*) FROM c WHERE EXISTS (
              SELECT 1 FROM subscriptions s
               WHERE s.subscriber_type = 'USER' AND s.subscriber_id = c.id AND {_LIVE_SUB})
              OR EXISTS (SELECT 1 FROM college_seat_assignments a
                          WHERE a.candidate_id = c.id AND a.released_at IS NULL))
            AS with_access,
          (SELECT count(*) FROM c WHERE EXISTS (
              SELECT 1 FROM applications a WHERE a.candidate_id = c.id)) AS ever_applied
        """,
        **params,
    )


async def people_window(
    reader: AsyncSession, flt: PeopleFilter, *, s: datetime, e: datetime
) -> RowMapping:
    """Movement in one window. Called for this window and the one before.
    A segment narrows it to the segment's active accounts."""
    cte, params = _candidates(flt)
    return await _one(
        reader,
        f"""
        WITH {cte}
        SELECT
          (SELECT count(*) FROM users WHERE pool = 'CANDIDATE' AND {_in("created_at")}
             {_in_segment(flt, "id")}) AS signups,
          (SELECT count(DISTINCT user_id) FROM streak_activity_days
            WHERE activity_on >= CAST(:sd AS date) AND activity_on < CAST(:ed AS date)
             {_in_segment(flt, "user_id")}) AS active,
          (SELECT count(DISTINCT candidate_id) FROM applications WHERE {_in("created_at")}
             {_in_segment(flt, "candidate_id")}) AS applicants,
          (SELECT count(DISTINCT a.candidate_id) FROM application_events ev
             JOIN applications a ON a.id = ev.application_id
            WHERE ev.to_stage = 'HIRED' AND {_in("ev.occurred_at")}
             {_in_segment(flt, "a.candidate_id")}) AS hired
        """,
        s=s,
        e=e,
        sd=s.date(),
        ed=e.date(),
        **params,
    )


async def people_journey(
    reader: AsyncSession, flt: PeopleFilter, *, s: datetime, e: datetime
) -> RowMapping:
    """Of the candidates who signed up in the window, how many have since
    reached each step, and the days it took to the two that matter most
    (as lists of whole days, for a floored median)."""
    cte, params = _candidates(flt)
    return await _one(
        reader,
        f"""
        WITH {cte},
        j AS (
            SELECT u.id, u.created_at,
                   coalesce((p.career ->> 'completed')::boolean, false) AS completed,
                   EXISTS (SELECT 1 FROM resume_versions rv
                            WHERE rv.user_id = u.id)
                   OR EXISTS (SELECT 1 FROM resume_files f WHERE f.user_id = u.id)
                   OR EXISTS (SELECT 1 FROM resume_builder_drafts d WHERE d.user_id = u.id)
                     AS resume_in,
                   -- Confirming was the approval until 2026-12-28.
                   p.approved_version_id IS NOT NULL
                   OR EXISTS (SELECT 1 FROM resume_versions rv
                               WHERE rv.user_id = u.id AND rv.confirmed_at IS NOT NULL)
                     AS approved,
                   (SELECT min(sc.computed_at) FROM scores sc WHERE sc.user_id = u.id)
                     AS first_scored,
                   EXISTS (SELECT 1 FROM payments p2 WHERE p2.user_id = u.id
                              AND p2.status = 'SUCCEEDED'
                              AND p2.purpose IN ('SUBSCRIPTION', 'MANDATE_DEBIT'))
                   OR EXISTS (SELECT 1 FROM college_seat_assignments a
                               WHERE a.candidate_id = u.id) AS paid,
                   (SELECT min(a.created_at) FROM applications a WHERE a.candidate_id = u.id)
                     AS first_applied,
                   EXISTS (SELECT 1 FROM applications a
                            WHERE a.candidate_id = u.id AND a.stage = 'HIRED') AS hired
              FROM users u
              LEFT JOIN candidate_profiles p ON p.user_id = u.id
             WHERE u.pool = 'CANDIDATE' AND {_in("u.created_at")} {_in_segment(flt, "u.id")}
        )
        SELECT
          count(*) AS signed_up,
          count(*) FILTER (WHERE resume_in) AS resume_in,
          count(*) FILTER (WHERE approved) AS approved,
          count(*) FILTER (WHERE paid) AS paid,
          count(*) FILTER (WHERE completed) AS profile_complete,
          count(*) FILTER (WHERE first_scored IS NOT NULL) AS scored,
          count(*) FILTER (WHERE first_applied IS NOT NULL) AS applied,
          count(*) FILTER (WHERE hired) AS hired,
          coalesce(array_agg(extract(epoch FROM first_scored - created_at) / 86400)
                     FILTER (WHERE first_scored IS NOT NULL), '{{}}') AS days_to_score,
          coalesce(array_agg(extract(epoch FROM first_applied - created_at) / 86400)
                     FILTER (WHERE first_applied IS NOT NULL), '{{}}') AS days_to_apply
          FROM j
        """,
        s=s,
        e=e,
        **params,
    )


#: What employers did with a candidate's profile, from the candidate's own
#: insight counters. The search keyword is an employer's typed text and is
#: deliberately not read.
VISIBILITY_METRICS: Final = (
    "SEARCH_APPEARANCE",
    "PROFILE_VIEW",
    "APPLICATION_VIEW",
    "SAVED",
    "SHORTLISTED",
    "INVITED",
    "MESSAGE_SENT",
    "EMAIL_OPENED",
)


async def people_visibility(
    reader: AsyncSession, flt: PeopleFilter, *, s: datetime, e: datetime
) -> list[RowMapping]:
    """Per metric: the total, how many candidates it reached, and each
    reached candidate's own total (for a floored median). No id leaves."""
    cte, params = _candidates(flt)
    return await _rows(
        reader,
        f"""
        WITH {cte},
        v AS (SELECT pi.candidate_id, pi.metric, sum(pi.count) AS n
                FROM profile_insight_days pi JOIN c ON c.id = pi.candidate_id
               WHERE pi.day >= CAST(:sd AS date) AND pi.day < CAST(:ed AS date)
                 AND pi.metric = ANY(:metrics)
               GROUP BY 1, 2)
        SELECT metric, sum(n) AS total, count(*) AS candidates, array_agg(n) AS per_candidate
          FROM v GROUP BY metric
        """,
        sd=s.date(),
        ed=e.date(),
        metrics=list(VISIBILITY_METRICS),
        **params,
    )


async def people_quality(
    reader: AsyncSession, flt: PeopleFilter, *, s: datetime, e: datetime
) -> RowMapping:
    """Where CVs come from, how reading them went, what integrity holds back
    and what people ask of us, for the segment, as `{key, count}` lists."""
    cte, params = _candidates(flt)

    def grouped(table: str, key: str, when: str, extra: str = "true") -> str:
        return f"""coalesce((SELECT jsonb_agg(jsonb_build_object('key', k, 'count', n)
                                ORDER BY n DESC, k)
                      FROM (SELECT {key} AS k, count(*) AS n FROM {table} x
                             WHERE {extra} AND {_in("x." + when)}
                               AND x.user_id IN (SELECT id FROM c)
                             GROUP BY 1) g), '[]'::jsonb)"""

    return await _one(
        reader,
        f"""
        WITH {cte}
        SELECT
          (SELECT count(*) FROM c) AS active,
          {grouped("resume_versions", "x.source", "created_at")} AS cv_sources,
          {grouped("resume_files", "x.parse_status", "uploaded_at")} AS parses,
          {
            grouped(
                "resume_files", "x.parse_error_code", "uploaded_at", "x.parse_status = 'FAILED'"
            )
        } AS parse_failures,
          {grouped("dsr_requests", "x.type", "created_at")} AS privacy_requests,
          {grouped("support_threads", "x.topic", "created_at")} AS support_topics,
          coalesce((SELECT jsonb_agg(jsonb_build_object('key', k, 'count', n) ORDER BY k)
                      FROM (SELECT severity AS k, count(*) AS n FROM integrity_signals
                             WHERE {_in("created_at")} AND candidate_id IN (SELECT id FROM c)
                             GROUP BY 1) g), '[]'::jsonb) AS signals,
          (SELECT count(DISTINCT candidate_id) FROM integrity_signals
            WHERE {_HELD_BACK}
              AND candidate_id IN (SELECT id FROM c)) AS held_back
        """,
        s=s,
        e=e,
        **params,
    )


#: Weeks after signing up at which a cohort's return is measured.
RETENTION_WEEKS: Final = (1, 2, 4, 8)


async def people_retention(
    reader: AsyncSession, flt: PeopleFilter, *, end_day: Any, weeks: int, today: Any
) -> list[RowMapping]:
    """Weekly signup cohorts (IST weeks from Monday) ending with the one that
    holds `end_day`. For each measured week k: how many opened the app in
    days [7k, 7k + 7) after their own signup day, and how many have had
    that week finish -- a week still running is not a week missed."""
    cte, params = _candidates(flt)
    cols = []
    for k in RETENTION_WEEKS:
        lo, hi = 7 * k, 7 * k + 7
        cols.append(
            f"count(*) FILTER (WHERE signup_day + {hi} <= CAST(:today AS date)) AS eligible_{k}"
        )
        cols.append(
            f"""count(*) FILTER (WHERE signup_day + {hi} <= CAST(:today AS date) AND EXISTS (
                  SELECT 1 FROM streak_activity_days sa WHERE sa.user_id = u.id
                     AND sa.activity_on >= signup_day + {lo}
                     AND sa.activity_on < signup_day + {hi})) AS retained_{k}"""
        )
    select = ",\n               ".join(cols)
    return await _rows(
        reader,
        f"""
        WITH {cte},
        u AS (SELECT c.id, (c.created_at AT TIME ZONE '{_TZ}')::date AS signup_day FROM c),
        w AS (SELECT date_trunc('week', CAST(:end_day AS date))::date AS last_week)
        SELECT date_trunc('week', signup_day)::date AS week_start, count(*) AS size,
               {select}
          FROM u, w
         WHERE signup_day >= w.last_week - 7 * (CAST(:weeks AS int) - 1)
           AND signup_day < w.last_week + 7
         GROUP BY 1 ORDER BY 1
        """,
        end_day=end_day,
        weeks=weeks,
        today=today,
        **params,
    )


async def supply_demand(reader: AsyncSession, flt: PeopleFilter) -> list[RowMapping]:
    """Candidates against live jobs, by city and by skill: `(dim, key,
    candidates, jobs)`. Both sides are free text, matched case-blind, so this
    is approximate by nature; the service floors the candidate side."""
    cte, params = _candidates(flt)
    return await _rows(
        reader,
        f"""
        WITH {cte},
        live AS (SELECT jb.* FROM jobs jb JOIN tenants t ON t.id = jb.tenant_id
                  WHERE jb.status = 'PUBLISHED' AND t.status = 'ACTIVE'),
        cc AS (SELECT lower(trim(c.city)) AS k, min(initcap(lower(trim(c.city)))) AS label,
                      count(*) AS n
                 FROM c WHERE nullif(trim(c.city), '') IS NOT NULL GROUP BY 1),
        jc AS (SELECT lower(trim(location)) AS k, count(*) AS n FROM live
                WHERE nullif(trim(location), '') IS NOT NULL GROUP BY 1),
        cs AS (SELECT lower(trim(v)) AS k, min(trim(v)) AS label, count(DISTINCT c.id) AS n
                 FROM c, jsonb_array_elements_text(
                     CASE WHEN jsonb_typeof(c.d -> 'key_skills') = 'array'
                          THEN c.d -> 'key_skills' ELSE '[]'::jsonb END) v
                WHERE trim(v) <> '' GROUP BY 1),
        js AS (SELECT lower(trim(v)) AS k, min(trim(v)) AS label, count(DISTINCT live.id) AS n
                 FROM live, jsonb_array_elements_text(
                     CASE WHEN jsonb_typeof(live.skills) = 'array'
                          THEN live.skills ELSE '[]'::jsonb END) v
                WHERE trim(v) <> '' GROUP BY 1)
        SELECT 'city' AS dim, coalesce(cc.label, initcap(jc.k)) AS key,
               coalesce(cc.n, 0) AS candidates, coalesce(jc.n, 0) AS jobs
          FROM cc FULL JOIN jc ON jc.k = cc.k
        UNION ALL
        SELECT 'skill', coalesce(cs.label, js.label), coalesce(cs.n, 0), coalesce(js.n, 0)
          FROM cs FULL JOIN js ON js.k = cs.k
        """,
        **params,
    )


# ---------------------------------------------------------------------------
# Employers
# ---------------------------------------------------------------------------
#: Every employer organisation, its profile, and where its newest approved
#: verification says it is. An unverified one has no place: Unknown.
_EMPLOYERS_ALL = """
    o0 AS (
        SELECT t.id, t.created_at, t.status,
               coalesce(nullif(em.trade_name, ''), em.legal_name, t.name) AS name,
               em.employer_type, em.industry, em.employee_count_band,
               coalesce(em.kyb_status, 'DRAFT') AS kyb_status,
               k.answers ->> 'state' AS state,
               initcap(lower(nullif(trim(k.answers ->> 'city'), ''))) AS city
          FROM tenants t
          LEFT JOIN employers em ON em.tenant_id = t.id
          LEFT JOIN LATERAL (
              SELECT ks.answers FROM kyb_submissions ks
               WHERE ks.tenant_id = t.id AND ks.state = 'APPROVED'
               ORDER BY ks.reviewed_at DESC NULLS LAST LIMIT 1) k ON true
         WHERE t.type = 'EMPLOYER'
    )"""


@dataclass(frozen=True)
class EmployerFilter:
    """A segment of the Employers tab: columns of `o0`, every value bound."""

    employer_type: str | None = None
    industry: str | None = None
    size: str | None = None
    state: str | None = None
    kyb_status: str | None = None

    @property
    def active(self) -> bool:
        return any(v is not None for v in astuple(self))

    def where(self) -> tuple[str, dict[str, Any]]:
        columns = {
            "employer_type": "employer_type",
            "industry": "industry",
            "size": "employee_count_band",
            "state": "state",
            "kyb_status": "kyb_status",
        }
        conds: list[str] = []
        params: dict[str, Any] = {}
        for field, column in columns.items():
            value = getattr(self, field)
            if value is not None:
                conds.append(f"o0.{column} = :f_{field}")
                params[f"f_{field}"] = value
        return "".join(f" AND {c}" for c in conds), params


def _employers(flt: EmployerFilter) -> tuple[str, dict[str, Any]]:
    """The `o` CTE: every employer organisation in the segment."""
    where, params = flt.where()
    return f"{_EMPLOYERS_ALL},\n    o AS (SELECT * FROM o0 WHERE true{where})", params


def _of_segment(flt: EmployerFilter, col: str) -> str:
    return f" AND {col} IN (SELECT id FROM o)" if flt.active else ""


_EMPLOYER_SCALARS: Final[tuple[tuple[str, str], ...]] = (
    ("employer_type", "o.employer_type"),
    ("industry", "o.industry"),
    ("size", "o.employee_count_band"),
    ("state", "o.state"),
    ("city", "o.city"),
    ("kyb_status", "o.kyb_status"),
    ("status", "o.status"),
    (
        "team_size",
        "(SELECT count(*) FROM memberships m"
        " WHERE m.tenant_id = o.id AND m.status = 'ACTIVE')::text",
    ),
)


async def employer_dimensions(reader: AsyncSession, flt: EmployerFilter) -> list[RowMapping]:
    parts = [
        f"SELECT '{dim}' AS dim, {expr} AS key, count(*) AS n FROM o GROUP BY 2"
        for dim, expr in _EMPLOYER_SCALARS
    ]
    parts.append(
        """SELECT 'team_role', m.role, count(*)
             FROM memberships m JOIN o ON o.id = m.tenant_id
            WHERE m.status = 'ACTIVE' GROUP BY 2"""
    )
    union = "\nUNION ALL\n".join(parts)
    cte, params = _employers(flt)
    return await _rows(reader, f"WITH {cte}\n{union}", **params)


#: The job mix, over jobs first published in the window. `j.det` is the
#: posting's details document.
_JOB_SCALARS: Final[tuple[tuple[str, str], ...]] = (
    ("job_type", "nullif(j.det -> 'basics' ->> 'job_type', '')"),
    ("employment_type", "nullif(j.det -> 'basics' ->> 'employment_type', '')"),
    ("work_mode", "j.work_mode"),
    ("education_minimum", "nullif(j.det -> 'education' ->> 'minimum', '')"),
    ("experience_months", "j.experience_min_months::text"),
    ("openings", "(j.det -> 'basics' ->> 'openings')"),
    ("salary_disclosed", "coalesce(j.det -> 'compensation' ->> 'disclosed', 'true')"),
    ("application_method", "coalesce(j.det -> 'application' ->> 'method', 'BHARATPATH')"),
    (
        "screening",
        "CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements("
        "CASE WHEN jsonb_typeof(j.det -> 'screening_questions') = 'array'"
        " THEN j.det -> 'screening_questions' ELSE '[]'::jsonb END) q"
        " WHERE (q ->> 'knockout')::boolean) THEN 'KNOCKOUT'"
        " WHEN jsonb_array_length(CASE WHEN jsonb_typeof(j.det -> 'screening_questions')"
        " = 'array' THEN j.det -> 'screening_questions' ELSE '[]'::jsonb END) > 0"
        " THEN 'QUESTIONS' ELSE 'NONE' END",
    ),
    ("priority", "coalesce(j.det -> 'hiring' ->> 'priority', 'NORMAL')"),
    ("timeline", "nullif(j.det -> 'hiring' ->> 'timeline', '')"),
    ("visibility", "coalesce(j.det -> 'settings' ->> 'visibility', 'PUBLIC')"),
    ("min_score", "CASE WHEN j.min_score IS NULL THEN 'NO' ELSE 'YES' END"),
    ("location", "initcap(lower(nullif(trim(j.location), '')))"),
    ("job_industry", "nullif(trim(j.det -> 'basics' ->> 'industry'), '')"),
    (
        "offered_pay",
        "coalesce(j.det -> 'compensation' ->> 'period', '') || ':'"
        " || ((j.salary_min_minor + j.salary_max_minor) / 2 / 100)::text",
    ),
)


async def job_dimensions(
    reader: AsyncSession, flt: EmployerFilter, *, s: datetime, e: datetime
) -> list[RowMapping]:
    parts = [
        f"SELECT '{dim}' AS dim, {expr} AS key, count(*) AS n FROM j GROUP BY 2"
        for dim, expr in _JOB_SCALARS
    ]
    union = "\nUNION ALL\n".join(parts)
    cte, params = _employers(flt)
    return await _rows(
        reader,
        f"""
        WITH {cte},
        j AS (SELECT jobs.*, coalesce(jobs.details, '{{}}'::jsonb) AS det FROM jobs
                JOIN o ON o.id = jobs.tenant_id
               WHERE {_in("jobs.published_at")})
        {union}
        """,
        s=s,
        e=e,
        **params,
    )


async def employers_snapshot(reader: AsyncSession, flt: EmployerFilter) -> RowMapping:
    cte, params = _employers(flt)
    return await _one(
        reader,
        f"""
        WITH {cte}
        SELECT
          (SELECT count(*) FROM o) AS organisations,
          (SELECT count(*) FROM o WHERE kyb_status = 'APPROVED') AS verified,
          (SELECT count(*) FROM o WHERE EXISTS (
              SELECT 1 FROM subscriptions s WHERE s.subscriber_type = 'TENANT'
                 AND s.subscriber_id = o.id AND {_LIVE_SUB})) AS paying,
          (SELECT count(*) FROM o WHERE EXISTS (
              SELECT 1 FROM jobs j WHERE j.tenant_id = o.id AND j.status = 'PUBLISHED'))
            AS with_live_job
        """,
        **params,
    )


async def employers_window(
    reader: AsyncSession, flt: EmployerFilter, *, s: datetime, e: datetime
) -> RowMapping:
    cte, params = _employers(flt)
    return await _one(
        reader,
        f"""
        WITH {cte}
        SELECT
          (SELECT count(*) FROM o WHERE {_in("created_at")}) AS signups,
          (SELECT count(*) FROM jobs j JOIN o ON o.id = j.tenant_id
            WHERE {_in("j.published_at")}) AS jobs_published,
          (SELECT count(DISTINCT a.tenant_id) FROM application_events ev
             JOIN applications a ON a.id = ev.application_id
            WHERE ev.to_stage = 'HIRED' AND {_in("ev.occurred_at")}
              {_of_segment(flt, "a.tenant_id")}) AS hiring,
          (SELECT count(DISTINCT tenant_id) FROM candidate_view_events
            WHERE {_in("viewed_at")} {_of_segment(flt, "tenant_id")}) AS revealing
        """,
        s=s,
        e=e,
        **params,
    )


async def employers_journey(
    reader: AsyncSession, flt: EmployerFilter, *, s: datetime, e: datetime
) -> RowMapping:
    """Of the employers who signed up in the window, how many have since
    reached each step, and the days to verification and to a first job."""
    cte, params = _employers(flt)
    return await _one(
        reader,
        f"""
        WITH {cte},
        j AS (
            SELECT t.id, t.created_at,
                   EXISTS (SELECT 1 FROM kyb_submissions k
                            WHERE k.tenant_id = t.id AND k.submitted_at IS NOT NULL) AS submitted,
                   (SELECT min(k.reviewed_at) FROM kyb_submissions k
                     WHERE k.tenant_id = t.id AND k.state = 'APPROVED') AS approved_at,
                   (SELECT min(jb.published_at) FROM jobs jb WHERE jb.tenant_id = t.id)
                     AS first_job_at,
                   EXISTS (SELECT 1 FROM subscriptions s
                            WHERE s.subscriber_type = 'TENANT' AND s.subscriber_id = t.id
                              AND s.state <> 'PENDING') AS paid,
                   EXISTS (SELECT 1 FROM candidate_view_events v WHERE v.tenant_id = t.id)
                     AS revealed,
                   EXISTS (SELECT 1 FROM applications a
                            WHERE a.tenant_id = t.id AND a.stage = 'HIRED') AS hired,
                   t.kyb_status = 'APPROVED' AS verified
              FROM o t
             WHERE {_in("t.created_at")}
        )
        SELECT
          count(*) AS signed_up,
          count(*) FILTER (WHERE submitted) AS kyb_submitted,
          count(*) FILTER (WHERE verified OR approved_at IS NOT NULL) AS verified,
          count(*) FILTER (WHERE first_job_at IS NOT NULL) AS first_job,
          count(*) FILTER (WHERE paid) AS paid,
          count(*) FILTER (WHERE revealed) AS first_reveal,
          count(*) FILTER (WHERE hired) AS first_hire,
          coalesce(array_agg(extract(epoch FROM approved_at - created_at) / 86400)
                     FILTER (WHERE approved_at IS NOT NULL), '{{}}') AS days_to_verify,
          coalesce(array_agg(extract(epoch FROM first_job_at - created_at) / 86400)
                     FILTER (WHERE first_job_at IS NOT NULL), '{{}}') AS days_to_first_job
          FROM j
        """,
        s=s,
        e=e,
        **params,
    )


async def employer_outcomes(
    reader: AsyncSession, flt: EmployerFilter, *, s: datetime, e: datetime
) -> RowMapping:
    """What became of the jobs first published in the window. A job younger
    than seven days is not counted as having no applicants yet."""
    cte, params = _employers(flt)
    return await _one(
        reader,
        f"""
        WITH {cte},
        j AS (
            SELECT jb.id, jb.published_at, jb.status,
                   (SELECT count(*) FROM applications a WHERE a.job_id = jb.id) AS apps,
                   (SELECT min(a.created_at) FROM applications a WHERE a.job_id = jb.id)
                     AS first_app,
                   EXISTS (SELECT 1 FROM applications a
                            WHERE a.job_id = jb.id AND a.stage = 'HIRED') AS hired
              FROM jobs jb JOIN o ON o.id = jb.tenant_id
             WHERE {_in("jb.published_at")}
        )
        SELECT
          count(*) AS published,
          count(*) FILTER (WHERE published_at < now() - interval '7 days') AS week_old,
          count(*) FILTER (WHERE published_at < now() - interval '7 days'
                             AND (first_app IS NULL
                                  OR first_app >= published_at + interval '7 days'))
            AS none_in_7_days,
          count(*) FILTER (WHERE hired) AS with_hire,
          count(*) FILTER (WHERE status = 'CLOSED' AND NOT hired) AS closed_without_hire,
          coalesce(array_agg(apps), '{{}}') AS applicants_per_job,
          coalesce(array_agg(extract(epoch FROM first_app - published_at) / 3600)
                     FILTER (WHERE first_app IS NOT NULL), '{{}}') AS hours_to_first
          FROM j
        """,
        s=s,
        e=e,
        **params,
    )


async def applicant_bands(
    reader: AsyncSession, flt: EmployerFilter, *, s: datetime, e: datetime
) -> list[RowMapping]:
    """Applications made in the window by the applicant's newest band:
    `(band, band_rank, n)`. A band, never a score."""
    cte, params = _employers(flt)
    return await _rows(
        reader,
        f"""
        WITH {cte},
        b AS (SELECT DISTINCT ON (user_id) user_id, band, band_rank
                FROM candidate_search_documents ORDER BY user_id, computed_at DESC)
        SELECT b.band, b.band_rank, count(*) AS n
          FROM applications a JOIN o ON o.id = a.tenant_id
          JOIN b ON b.user_id = a.candidate_id
         WHERE {_in("a.created_at")}
         GROUP BY 1, 2
        """,
        s=s,
        e=e,
        **params,
    )


#: The steps an employer moves an application through, in order.
STEPS: Final = ("VIEWED", "SHORTLISTED", "INTERVIEW", "DECISION", "HIRED")


async def employer_responsiveness(
    reader: AsyncSession, flt: EmployerFilter, *, s: datetime, e: datetime
) -> RowMapping:
    """How quickly employers act: hours to their first action on an
    application made in the window, hours each step took (from the step
    before it) for steps taken in the window, how applications ended, and
    messages sent, by kind."""
    cte, params = _employers(flt)
    return await _one(
        reader,
        f"""
        WITH {cte},
        ev AS (
            SELECT e2.to_stage, e2.occurred_at, e2.actor_type,
                   e2.occurred_at - lag(e2.occurred_at) OVER (
                       PARTITION BY e2.application_id ORDER BY e2.occurred_at, e2.id) AS took
              FROM application_events e2
              JOIN applications a ON a.id = e2.application_id
              JOIN o ON o.id = a.tenant_id
             WHERE e2.kind = 'STAGE_CHANGED'
        ),
        firsts AS (
            SELECT extract(epoch FROM min(e3.occurred_at) - a.created_at) / 3600 AS hours
              FROM applications a JOIN o ON o.id = a.tenant_id
              JOIN application_events e3
                ON e3.application_id = a.id AND e3.actor_type = 'EMPLOYER'
             WHERE {_in("a.created_at")}
             GROUP BY a.id, a.created_at
        )
        SELECT
          coalesce((SELECT array_agg(hours) FROM firsts), '{{}}') AS first_action_hours,
          coalesce((SELECT jsonb_object_agg(to_stage, hours) FROM (
              SELECT to_stage, array_agg(extract(epoch FROM took) / 3600) AS hours
                FROM ev
               WHERE took IS NOT NULL AND to_stage = ANY(:steps) AND {_in("occurred_at")}
               GROUP BY to_stage) x), '{{}}'::jsonb) AS step_hours,
          coalesce((SELECT jsonb_agg(jsonb_build_object('key', to_stage, 'count', n)
                                     ORDER BY n DESC)
                      FROM (SELECT to_stage, count(*) AS n FROM ev
                             WHERE to_stage IN ('HIRED', 'REJECTED', 'WITHDRAWN', 'EXPIRED')
                               AND {_in("occurred_at")}
                             GROUP BY 1) x), '[]'::jsonb) AS endings,
          coalesce((SELECT jsonb_agg(jsonb_build_object('key', kind, 'count', n)
                                     ORDER BY n DESC)
                      FROM (SELECT m.kind, count(*) AS n FROM application_messages m
                              JOIN applications a ON a.id = m.application_id
                              JOIN o ON o.id = a.tenant_id
                             WHERE {_in("m.created_at")} GROUP BY 1) x), '[]'::jsonb)
            AS messages
        """,
        s=s,
        e=e,
        steps=list(STEPS),
        **params,
    )


async def employer_discovery(
    reader: AsyncSession, flt: EmployerFilter, *, s: datetime, e: datetime
) -> RowMapping:
    """Use of search and the reveal: people revealed (distinct per
    organisation), by how many organisations, against how many pay now;
    view-anomaly alerts; and the shortlist."""
    cte, params = _employers(flt)
    return await _one(
        reader,
        f"""
        WITH {cte}
        SELECT
          (SELECT count(*) FROM (SELECT DISTINCT v.tenant_id, v.candidate_id
                                   FROM candidate_view_events v JOIN o ON o.id = v.tenant_id
                                  WHERE {_in("v.viewed_at")}) x) AS reveals,
          (SELECT count(DISTINCT v.tenant_id) FROM candidate_view_events v
             JOIN o ON o.id = v.tenant_id WHERE {_in("v.viewed_at")}) AS revealing,
          (SELECT count(*) FROM o WHERE EXISTS (
              SELECT 1 FROM subscriptions s WHERE s.subscriber_type = 'TENANT'
                 AND s.subscriber_id = o.id AND {_LIVE_SUB})) AS paying,
          (SELECT count(*) FROM audit_events ae
            WHERE ae.action = 'candidate_view_anomaly_flagged' AND {_in("ae.occurred_at")}
              {_of_segment(flt, "ae.tenant_id")}) AS anomaly_flags,
          (SELECT count(*) FROM employer_shortlists es JOIN o ON o.id = es.tenant_id
            WHERE {_in("es.created_at")}) AS saved,
          (SELECT count(*) FROM employer_shortlists es JOIN o ON o.id = es.tenant_id
            WHERE es.status IN ('INVITED', 'ACCEPTED', 'DECLINED')
              AND {_in("es.created_at")}) AS invited,
          (SELECT count(*) FROM employer_shortlists es JOIN o ON o.id = es.tenant_id
            WHERE es.status = 'ACCEPTED' AND {_in("es.created_at")}) AS accepted,
          (SELECT count(*) FROM employer_shortlists es JOIN o ON o.id = es.tenant_id
            WHERE es.status = 'DECLINED' AND {_in("es.created_at")}) AS declined
        """,
        s=s,
        e=e,
        **params,
    )


async def employer_subscriptions(
    reader: AsyncSession, flt: EmployerFilter, *, s: datetime, e: datetime
) -> RowMapping:
    """Who pays now and on which plan, how many renew on their own, the
    window's moves, and paying organisations that did nothing in it."""
    cte, params = _employers(flt)
    return await _one(
        reader,
        f"""
        WITH {cte},
        live AS (SELECT s.subscriber_id AS tenant_id, pl.code, s.renews_automatically
                   FROM subscriptions s JOIN plans pl ON pl.id = s.plan_id
                   JOIN o ON o.id = s.subscriber_id
                  WHERE s.subscriber_type = 'TENANT' AND {_LIVE_SUB}),
        moves AS (SELECT se.* FROM subscription_events se
                    JOIN subscriptions s ON s.id = se.subscription_id
                    JOIN o ON o.id = s.subscriber_id
                   WHERE s.subscriber_type = 'TENANT' AND {_in("se.occurred_at")})
        SELECT
          (SELECT count(DISTINCT tenant_id) FROM live) AS paying,
          (SELECT count(DISTINCT tenant_id) FROM live WHERE renews_automatically)
            AS auto_renew,
          coalesce((SELECT jsonb_agg(jsonb_build_object('key', code, 'count', n)
                                     ORDER BY n DESC, code)
                      FROM (SELECT code, count(DISTINCT tenant_id) AS n FROM live
                             GROUP BY 1) x), '[]'::jsonb) AS by_plan,
          (SELECT count(*) FROM moves WHERE reason = 'purchased') AS started,
          (SELECT count(*) FROM moves
            WHERE reason IN ('extended', 'renewed', 'renewed_by_mandate')) AS renewed,
          (SELECT count(*) FROM moves
            WHERE to_state = 'LAPSED' AND from_state IS DISTINCT FROM 'LAPSED') AS lapsed,
          (SELECT count(*) FROM moves
            WHERE to_state = 'CANCELLED' AND from_state IS DISTINCT FROM 'CANCELLED')
            AS cancelled,
          (SELECT count(DISTINCT l.tenant_id) FROM live l
            WHERE NOT EXISTS (SELECT 1 FROM jobs jb WHERE jb.tenant_id = l.tenant_id
                                AND {_in("jb.published_at")})
              AND NOT EXISTS (SELECT 1 FROM candidate_view_events v
                               WHERE v.tenant_id = l.tenant_id AND {_in("v.viewed_at")})
              AND NOT EXISTS (SELECT 1 FROM application_events ev
                                JOIN applications a ON a.id = ev.application_id
                               WHERE a.tenant_id = l.tenant_id AND ev.actor_type = 'EMPLOYER'
                                 AND {_in("ev.occurred_at")})) AS quiet
        """,
        s=s,
        e=e,
        **params,
    )


async def employer_trust(
    reader: AsyncSession, flt: EmployerFilter, *, s: datetime, e: datetime
) -> RowMapping:
    """Disputes against hires, suspensions, and how verification went."""
    cte, params = _employers(flt)
    return await _one(
        reader,
        f"""
        WITH {cte}
        SELECT
          coalesce((SELECT jsonb_agg(jsonb_build_object('key', kind, 'count', n)
                                     ORDER BY n DESC, kind)
                      FROM (SELECT d.kind, count(*) AS n FROM disputes d
                              JOIN o ON o.id = d.tenant_id
                             WHERE {_in("d.created_at")} GROUP BY 1) x), '[]'::jsonb)
            AS disputes,
          (SELECT count(*) FROM disputes d JOIN o ON o.id = d.tenant_id
            WHERE d.kind = 'HIRE' AND {_in("d.created_at")}) AS hire_disputes,
          (SELECT count(*) FROM application_events ev
             JOIN applications a ON a.id = ev.application_id JOIN o ON o.id = a.tenant_id
            WHERE ev.to_stage = 'HIRED' AND {_in("ev.occurred_at")}) AS hires,
          (SELECT count(*) FROM o WHERE status = 'SUSPENDED') AS suspended,
          coalesce((SELECT jsonb_agg(jsonb_build_object('key', decision, 'count', n)
                                     ORDER BY n DESC)
                      FROM (SELECT r.decision, count(*) AS n FROM kyb_reviews r
                              JOIN o ON o.id = r.tenant_id
                             WHERE {_in("r.reviewed_at")} GROUP BY 1) x), '[]'::jsonb)
            AS decisions,
          coalesce((SELECT array_agg(extract(epoch FROM r.reviewed_at - k.submitted_at) / 3600)
                      FROM kyb_reviews r JOIN kyb_submissions k ON k.id = r.submission_id
                      JOIN o ON o.id = r.tenant_id
                     WHERE k.submitted_at IS NOT NULL AND {_in("r.reviewed_at")}),
                   '{{}}') AS review_hours
        """,
        s=s,
        e=e,
        **params,
    )


#: The employer table's sorts: name -> (ORDER BY expression, its default
#: direction). Every sort ends in the id, so a page never repeats a row. The
#: router's `EmployerTableSort` is held equal to this by a test.
EMPLOYER_TABLE_SORTS: Final[dict[str, str]] = {
    "signed_up": "created_at",
    "name": "lower(name)",
    "live_jobs": "live_jobs",
    "applications": "applications",
    "reveals": "reveals",
    "hires": "hires",
    "last_active": "last_active_at",
}


async def employer_table(
    reader: AsyncSession,
    flt: EmployerFilter,
    *,
    s: datetime,
    e: datetime,
    sort: str,
    descending: bool,
    q: str | None,
    limit: int,
    offset: int,
) -> list[RowMapping]:
    """One row per employer organisation: who they are and what they did in
    the window. Organisation names only, as every console list names them;
    nothing about a candidate but counts."""
    order = EMPLOYER_TABLE_SORTS[sort]
    direction = "DESC" if descending else "ASC"
    cte, seg = _employers(flt)
    params: dict[str, Any] = {"s": s, "e": e, "limit": limit + 1, "offset": offset, **seg}
    where = ""
    if q:
        where = "WHERE name ILIKE :q"
        params["q"] = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    return await _rows(
        reader,
        f"""
        WITH {cte},
        r AS (
            SELECT o.*,
                   (SELECT count(*) FROM jobs jb
                     WHERE jb.tenant_id = o.id AND jb.status = 'PUBLISHED') AS live_jobs,
                   (SELECT count(*) FROM jobs jb
                     WHERE jb.tenant_id = o.id AND {_in("jb.published_at")}) AS jobs_published,
                   (SELECT count(*) FROM applications a
                     WHERE a.tenant_id = o.id AND {_in("a.created_at")}) AS applications,
                   (SELECT count(DISTINCT v.candidate_id) FROM candidate_view_events v
                     WHERE v.tenant_id = o.id AND {_in("v.viewed_at")}) AS reveals,
                   (SELECT count(*) FROM application_events ev
                      JOIN applications a ON a.id = ev.application_id
                     WHERE a.tenant_id = o.id AND ev.to_stage = 'HIRED'
                       AND {_in("ev.occurred_at")}) AS hires,
                   (SELECT count(*) FROM disputes dp
                     WHERE dp.tenant_id = o.id AND {_in("dp.created_at")}) AS disputes,
                   (SELECT pl.code FROM subscriptions su JOIN plans pl ON pl.id = su.plan_id
                     WHERE su.subscriber_type = 'TENANT' AND su.subscriber_id = o.id
                       AND su.state IN ('ACTIVE', 'GRACE') AND su.current_period_end > now()
                     ORDER BY su.current_period_end DESC LIMIT 1) AS plan_code,
                   greatest(
                     (SELECT max(ev.occurred_at) FROM application_events ev
                        JOIN applications a ON a.id = ev.application_id
                       WHERE a.tenant_id = o.id AND ev.actor_type = 'EMPLOYER'),
                     (SELECT max(jb.published_at) FROM jobs jb WHERE jb.tenant_id = o.id),
                     (SELECT max(v.viewed_at) FROM candidate_view_events v
                       WHERE v.tenant_id = o.id)) AS last_active_at
              FROM o
        )
        SELECT id, name, employer_type, industry, employee_count_band, state, city,
               kyb_status, status, created_at, live_jobs, jobs_published, applications,
               reveals, hires, disputes, plan_code, last_active_at
          FROM r
          {where}
         ORDER BY ({order}) IS NULL, {order} {direction}, id {direction}
         LIMIT :limit OFFSET :offset
        """,
        **params,
    )
