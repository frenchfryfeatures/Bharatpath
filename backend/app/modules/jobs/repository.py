"""jobs - data access

Composer, validation, publish gate, lifecycle.

All database access for this module lives here. Private to the module:
no other module may import it (import-linter contract `module-privacy`).

**`jobs` is under Row-Level Security**, and every function assumes the service
has bound `app.tenant_id` first. The `tenant_id` predicates are belt and
braces, not the isolation.

**The publish gate does not live here, and cannot be bypassed from here.**
`set_status` writes whatever it is given; the Postgres trigger
`enforce_kyb_before_publish` refuses `PUBLISHED` for an unverified employer on
the flush. Invariant 8 requires exactly that: a direct repository call fails
too.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import Any, Final

from sqlalchemy import (
    DateTime,
    Select,
    String,
    Text,
    and_,
    bindparam,
    column,
    delete,
    exists,
    false,
    func,
    literal,
    literal_column,
    or_,
    select,
    table,
    text,
    true,
    tuple_,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.listing import Key, Ordering, SortField
from app.core.models import ConfigValue
from app.modules.applications.domain import STAGES
from app.modules.jobs.domain import PERIODS_PER_YEAR, SKILL_SYNONYMS, MatchTerms, skill_key
from app.modules.jobs.models import JOB_STATES, Job, SavedJob

#: The fields an edit may change. `status`, `published_at` and `closed_at` are
#: absent: they move only through `set_status`, the one path the lifecycle
#: rules and the publish gate sit in front of.
EDITABLE_FIELDS: Final[frozenset[str]] = frozenset(
    {
        "title",
        "description",
        "skills",
        "location",
        "work_mode",
        "experience_min_months",
        "salary_min_minor",
        "salary_max_minor",
        "min_score",
        "details",
    }
)


async def create_job(session: AsyncSession, *, tenant_id: uuid.UUID, fields: dict[str, Any]) -> Job:
    unexpected = set(fields) - EDITABLE_FIELDS
    if unexpected:
        raise ValueError(f"not settable on creation: {sorted(unexpected)}")
    job = Job(tenant_id=tenant_id, status="DRAFT", **fields)
    session.add(job)
    await session.flush()
    return job


async def get_job(
    session: AsyncSession, *, tenant_id: uuid.UUID, job_id: uuid.UUID, lock: bool = False
) -> Job | None:
    stmt = select(Job).where(Job.id == job_id, Job.tenant_id == tenant_id)
    result = await session.execute(stmt.with_for_update() if lock else stmt)
    return result.scalar_one_or_none()


def _has_skill(skill: str) -> Any:
    """The job asks for `skill` (or any of comma-separated skills), compared
    case-insensitively and whole."""
    skills = [part.strip().lower() for part in skill.split(",") if part.strip()]
    keys = {skill_key(s) for s in skills}
    skills = sorted(
        keys | {name for family in SKILL_SYNONYMS if family[0] in keys for name in family}
    )
    if len(skills) <= 1:
        target = skills[0] if skills else skill.lower()
        return text(
            "EXISTS (SELECT 1 FROM jsonb_array_elements_text(jobs.skills) AS s(name) "
            "WHERE lower(s.name) = :skill)"
        ).bindparams(skill=target)
    return text(
        "EXISTS (SELECT 1 FROM jsonb_array_elements_text(jobs.skills) AS s(name) "
        "WHERE lower(s.name) = ANY(:skills))"
    ).bindparams(bindparam("skills", value=skills, type_=ARRAY(Text)))


def _employer_job_filters(
    *,
    tenant_id: uuid.UUID,
    statuses: Sequence[str] | None,
    query: str | None,
    work_mode: str | None = None,
    skill: str | None = None,
    created_from: datetime | None = None,
    created_before: datetime | None = None,
    location: str | None = None,
    has_applicants: bool | None = None,
) -> list[Any]:
    filters: list[Any] = [Job.tenant_id == tenant_id]
    if statuses:
        filters.append(Job.status.in_(list(statuses)))
    if query:
        pattern = _contains(query)
        filters.append(
            or_(
                Job.title.ilike(pattern, escape="\\"),
                Job.location.ilike(pattern, escape="\\"),
            )
        )
    if work_mode is not None:
        filters.append(Job.work_mode == work_mode)
    if skill:
        filters.append(_has_skill(skill))
    if created_from is not None:
        filters.append(Job.created_at >= created_from)
    if created_before is not None:
        filters.append(Job.created_at < created_before)
    if location:
        filters.append(
            func.lower(func.btrim(Job.location)) == func.lower(func.btrim(literal(location)))
        )
    if has_applicants is not None:
        applied = exists(
            select(literal(1)).where(
                _applications.c.job_id == Job.id, _applications.c.tenant_id == tenant_id
            )
        )
        filters.append(applied if has_applicants else ~applied)
    return filters


# ---------------------------------------------------------------------------
# How the employer's list sorts
# ---------------------------------------------------------------------------
# The expressions are ours, never request text (`app.core.listing`).
_APPLICANT_COUNT: Final = (
    "(SELECT count(*) FROM applications a "
    "WHERE a.job_id = jobs.id AND a.tenant_id = jobs.tenant_id)"
)
#: A posted range is per period, so pay is compared by the year.
_PERIOD_WHENS: Final = " ".join(
    f"WHEN '{period}' THEN {int(times)}" for period, times in PERIODS_PER_YEAR.items() if period
)
_PAY_FACTOR: Final = (
    f"CASE jobs.details -> 'compensation' ->> 'period' {_PERIOD_WHENS} "
    f"ELSE {int(PERIODS_PER_YEAR[''])} END"
)
#: "Incentive only" and "Pay pending" on the list: no figure to compare.
_NO_PAY_FIGURE: Final = (
    "jobs.details -> 'compensation' ->> 'salary_type' = 'INCENTIVE_ONLY' "
    "OR COALESCE(jsonb_array_length(jobs.editor_state -> 'missing_pay'), 0) > 0"
)


def _yearly(column_name: str) -> str:
    return (
        f"CASE WHEN {_NO_PAY_FIGURE} THEN NULL "
        f"ELSE CAST(jobs.{column_name} AS bigint) * ({_PAY_FACTOR}) END"
    )


_BY_ID: Final = Key("jobs.id", "uuid", "k_id")

#: Held equal to the router's `JobSort` by a test.
EMPLOYER_JOB_SORTS: Final[dict[str, SortField]] = {
    "created": SortField(
        (Key("jobs.created_at", "timestamptz", "k_created"), _BY_ID), default_order="desc"
    ),
    "title": SortField(
        (Key("NULLIF(lower(jobs.title), '')", "text", "k_title", nullable=True), _BY_ID),
        default_order="asc",
    ),
    "applicants": SortField(
        (
            Key(_APPLICANT_COUNT, "bigint", "k_applicants"),
            Key("jobs.created_at", "timestamptz", "k_created", fixed="desc"),
            Key("jobs.id", "uuid", "k_id", fixed="desc"),
        ),
        default_order="desc",
    ),
    "pay": SortField(
        (
            Key(_yearly("salary_max_minor"), "bigint", "k_pay_max", nullable=True),
            Key(_yearly("salary_min_minor"), "bigint", "k_pay_min", nullable=True),
            _BY_ID,
        ),
        default_order="desc",
    ),
}


async def list_jobs(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    statuses: Sequence[str] | None,
    query: str | None,
    work_mode: str | None = None,
    skill: str | None = None,
    created_from: datetime | None = None,
    created_before: datetime | None = None,
    location: str | None = None,
    has_applicants: bool | None = None,
    order: Ordering,
    limit: int,
) -> list[dict[str, Any]]:
    """Rows of `{"Job": job, <sort key>: value, ...}`, sorted and filtered in
    the database so both hold across every page. The key values are what the
    next cursor is made of."""
    after_sql, after_params = order.where()
    stmt = (
        select(Job, *(literal_column(key.sql).label(key.column) for key in order.field.keys))
        .where(
            *_employer_job_filters(
                tenant_id=tenant_id,
                statuses=statuses,
                query=query,
                work_mode=work_mode,
                skill=skill,
                created_from=created_from,
                created_before=created_before,
                location=location,
                has_applicants=has_applicants,
            )
        )
        .where(text(after_sql).bindparams(**after_params))
        .order_by(text(order.order_by()))
        .limit(limit)
    )
    result = await session.execute(stmt)
    return [dict(row) for row in result.mappings()]


async def employer_job_locations(session: AsyncSession, *, tenant_id: uuid.UUID) -> list[str]:
    """Every place this organisation's jobs name, one spelling each."""
    place = func.btrim(Job.location)
    result = await session.execute(
        select(func.min(place))
        .where(Job.tenant_id == tenant_id, place != "")
        .group_by(func.lower(place))
        .order_by(func.lower(place))
    )
    return list(result.scalars().all())


# ---------------------------------------------------------------------------
# The pipeline counts beside each job
# ---------------------------------------------------------------------------
# `applications` is the applications module's table, so it is read here as a
# table rather than through its ORM model, and the stage names come from that
# module's pure `domain` rather than being retyped. The dependency cannot run
# the other way round: `applications.service` already imports `jobs.service`,
# and a mutual import is what makes a module unextractable later.
_applications = table(
    "applications",
    column("tenant_id", PGUUID(as_uuid=True)),
    column("job_id", PGUUID(as_uuid=True)),
    column("stage", String),
    column("candidate_id", PGUUID(as_uuid=True)),
    column("created_at", DateTime(timezone=True)),
)

# Read-only view of `candidate_profiles` for re-ranking the candidate's own
# job board without importing the `candidate` module (same boundary rule as
# `_applications` and `_employers`).
_candidate_profiles = table(
    "candidate_profiles",
    column("user_id", PGUUID(as_uuid=True)),
    column("city", String),
    column("career", JSONB),
    column("state_code", String),
)


async def candidate_career_snapshot(
    session: AsyncSession, *, candidate_id: uuid.UUID
) -> tuple[str | None, dict[str, Any]]:
    """Return `(city, career_json)` for the signed-in candidate, or `(None, {})`."""
    city, _, career = await candidate_matching_snapshot(session, candidate_id=candidate_id)
    return city, career


async def candidate_matching_snapshot(
    session: AsyncSession, *, candidate_id: uuid.UUID
) -> tuple[str | None, str | None, dict[str, Any]]:
    row = (
        await session.execute(
            select(
                _candidate_profiles.c.city,
                _candidate_profiles.c.career,
                _candidate_profiles.c.state_code,
            )
            .where(_candidate_profiles.c.user_id == candidate_id)
            .limit(1)
        )
    ).first()
    if row is None:
        return None, None, {}
    career = row.career if isinstance(row.career, dict) else {}
    return row.city, row.state_code, career


#: Every stage at zero. A stage missing from the map would leave a caller
#: guessing whether nobody is at it or it has stopped existing.
NO_APPLICATIONS: Final[dict[str, int]] = dict.fromkeys(STAGES, 0)


async def stage_counts(
    session: AsyncSession, *, tenant_id: uuid.UUID, job_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, dict[str, int]]:
    """How many of each job's applications sit at each stage.

    **One aggregate for the whole page, not one query per job.** The list is
    what an employer lands on and it draws a funnel on every row, so a query
    per row would make the page cost grow with the number of jobs they have.

    The tenant predicate is belt and braces beside the RLS policy on
    `applications`, in the same way every query in this file is.
    """
    counts = {job_id: dict(NO_APPLICATIONS) for job_id in job_ids}
    if not counts:
        return counts
    rows = await session.execute(
        select(_applications.c.job_id, _applications.c.stage, func.count())
        .where(
            _applications.c.tenant_id == tenant_id,
            _applications.c.job_id.in_(list(counts)),
        )
        .group_by(_applications.c.job_id, _applications.c.stage)
    )
    for job_id, stage, at_stage in rows:
        counts[job_id][stage] = at_stage
    return counts


# ---------------------------------------------------------------------------
# The employer dashboard
# ---------------------------------------------------------------------------
async def status_counts(session: AsyncSession, *, tenant_id: uuid.UUID) -> dict[str, int]:
    """How many of the organisation's jobs are in each state, every state present."""
    counts = dict.fromkeys(JOB_STATES, 0)
    rows = await session.execute(
        select(Job.status, func.count()).where(Job.tenant_id == tenant_id).group_by(Job.status)
    )
    for state, in_state in rows:
        counts[state] = in_state
    return counts


async def published_except(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    job_ids: Sequence[uuid.UUID],
    limit: int,
) -> tuple[int, list[tuple[uuid.UUID, str, datetime]]]:
    """This organisation's PUBLISHED jobs outside `job_ids`: how many there
    are, and `(id, title, published_at)` of the longest published."""
    where = [Job.tenant_id == tenant_id, Job.status == "PUBLISHED"]
    if job_ids:
        where.append(Job.id.not_in(list(job_ids)))
    total = await session.execute(select(func.count()).select_from(Job).where(*where))
    rows = await session.execute(
        select(Job.id, Job.title, Job.published_at)
        .where(*where)
        .order_by(Job.published_at.asc(), Job.id)
        .limit(limit)
    )
    return total.scalar_one(), [(job_id, title, at) for job_id, title, at in rows]


async def titles(
    session: AsyncSession, *, tenant_id: uuid.UUID, job_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, tuple[str, str]]:
    """`job id -> (title, status)` for this organisation's jobs among `job_ids`."""
    if not job_ids:
        return {}
    rows = await session.execute(
        select(Job.id, Job.title, Job.status).where(
            Job.tenant_id == tenant_id, Job.id.in_(list(job_ids))
        )
    )
    return {job_id: (title, state) for job_id, title, state in rows}


async def labels(
    session: AsyncSession, *, tenant_id: uuid.UUID, job_ids: Sequence[uuid.UUID]
) -> dict[uuid.UUID, tuple[str, str | None]]:
    """`job id -> (title, location)` for this organisation's jobs among `job_ids`."""
    if not job_ids:
        return {}
    rows = await session.execute(
        select(Job.id, Job.title, Job.location).where(
            Job.tenant_id == tenant_id, Job.id.in_(list(job_ids))
        )
    )
    return {job_id: (title, location) for job_id, title, location in rows}


async def apply_changes(session: AsyncSession, *, job: Job, changes: dict[str, Any]) -> Job:
    unexpected = set(changes) - EDITABLE_FIELDS
    if unexpected:
        raise ValueError(f"not editable: {sorted(unexpected)}")
    for field, value in changes.items():
        setattr(job, field, value)
    await session.flush()
    return job


async def set_status(
    session: AsyncSession,
    *,
    job: Job,
    status: str,
    published_at: datetime | None = None,
    closed_at: datetime | None = None,
) -> Job:
    """Move a job. The trigger checks KYB on the flush when `status` is PUBLISHED."""
    job.status = status
    if published_at is not None:
        job.published_at = published_at
    if closed_at is not None:
        job.closed_at = closed_at
    await session.flush()
    return job


# ---------------------------------------------------------------------------
# The candidate board
# ---------------------------------------------------------------------------
# These run with `app.user_id` bound and no tenant, under the
# `jobs_candidate_board` policy. That policy also shows jobs the candidate has
# applied to, whatever their status -- so every board query below says
# `status = 'PUBLISHED'` itself rather than trusting the policy to.


def _contains(value: str) -> str:
    """An ILIKE pattern matching `value` literally, wildcards and all."""
    escaped = value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


#: Read-only, three columns: the name a candidate searches by. `jobs` may
#: not import `employer`'s models, and needs nothing else of the row.
_employers = table(
    "employers",
    column("tenant_id", PGUUID(as_uuid=True)),
    column("legal_name", String),
    column("trade_name", String),
)


def _matches_query(query: str) -> Any:
    """The board's search box (widened 2026-11-23): every word must appear in
    the title, description, location, a skill, or the employer's name.

    Before, `q` read only the title and description, so typing a company, a
    city or a skill found nothing whenever the description did not repeat
    it. The employer name is read through `employers` under whatever policy
    the caller bound -- for a candidate, `employers_candidate_board`, which
    shows only employers with a job they can see.
    """
    clauses: list[Any] = []
    for word in query.split()[:8]:
        pattern = _contains(word)
        skill = func.jsonb_array_elements_text(Job.skills).table_valued("value").alias("qs")
        clauses.append(
            or_(
                Job.title.ilike(pattern, escape="\\"),
                Job.description.ilike(pattern, escape="\\"),
                Job.location.ilike(pattern, escape="\\"),
                exists(
                    select(literal(1))
                    .select_from(skill)
                    .where(skill.c.value.ilike(pattern, escape="\\"))
                ),
                exists(
                    select(literal(1))
                    .where(
                        _employers.c.tenant_id == Job.tenant_id,
                        or_(
                            _employers.c.legal_name.ilike(pattern, escape="\\"),
                            _employers.c.trade_name.ilike(pattern, escape="\\"),
                        ),
                    )
                    .correlate(Job)
                ),
            )
        )
    return and_(*clauses) if clauses else true()


def _employer_active() -> Any:
    """The job's organisation is not suspended (`job_accepts_applications`:
    published, tenant ACTIVE).

    The board policy only checks the tenant on its PUBLISHED branch; the
    applied and saved branches admit a job whatever its organisation's
    state, so a published job of a suspended employer would come back on the
    board for anyone who applied to or saved it. Every board query says so
    itself, as it says `status = 'PUBLISHED'` (2026-12-01)."""
    return func.job_accepts_applications(Job.id)


def _visible_employer() -> Any:
    """Use the bound viewer for both search results and direct links."""
    return ~func.employer_contact_blocked(
        func.nullif(func.current_setting("app.user_id", True), "").cast(PGUUID(as_uuid=True)),
        Job.tenant_id,
    )


def _listed() -> Any:
    """Only PUBLIC jobs of an active organisation are searchable. PRIVATE
    and INVITE_ONLY jobs are published but unlisted: reachable by id (a
    shared link, an invitation), never by browsing. A row written before
    `details` existed is `{}` and therefore public, which is what every job
    was then."""
    return and_(
        func.coalesce(Job.details["settings"]["visibility"].astext, "PUBLIC") == "PUBLIC",
        _employer_active(),
        _visible_employer(),
    )


def _board_filters(
    stmt: Select[Any],
    *,
    query: str | None,
    location: str | None,
    work_mode: str | None,
    skill: str | None,
    min_salary_minor: int | None,
    eligible_at_score: int | None,
    eligible_only: bool,
    exclude_applied_by: uuid.UUID | None,
) -> Select[Any]:
    """The candidate's filters on published jobs. One chain for the page of jobs and for
    the count behind the filter sheet, so a number never answers another question than the
    list under it."""
    if query:
        stmt = stmt.where(_matches_query(query))
    if location:
        cities = [part.strip() for part in location.split(",") if part.strip()]
        if len(cities) == 1:
            stmt = stmt.where(Job.location.ilike(_contains(cities[0]), escape="\\"))
        elif len(cities) > 1:
            stmt = stmt.where(or_(*[Job.location.ilike(_contains(c), escape="\\") for c in cities]))
    if work_mode:
        stmt = stmt.where(Job.work_mode == work_mode)
    if skill:
        stmt = stmt.where(_has_skill(skill))
    if min_salary_minor is not None:
        # A range that reaches the asked-for figure, not one that starts at it.
        stmt = stmt.where(literal_column(_yearly("salary_max_minor")) >= min_salary_minor * 12)
    if eligible_only:
        if eligible_at_score is None:
            stmt = stmt.where(false())
        else:
            stmt = stmt.where(or_(Job.min_score.is_(None), Job.min_score <= eligible_at_score))
    if exclude_applied_by is not None:
        applied = select(_applications.c.job_id).where(
            _applications.c.candidate_id == exclude_applied_by,
            _applications.c.job_id == Job.id,
        )
        stmt = stmt.where(~applied.exists())
    return stmt


async def search_board(
    session: AsyncSession,
    *,
    query: str | None,
    location: str | None,
    work_mode: str | None,
    skill: str | None,
    min_salary_minor: int | None,
    eligible_at_score: int | None,
    eligible_only: bool,
    after: tuple[datetime, uuid.UUID] | None,
    limit: int,
    exclude_applied_by: uuid.UUID | None = None,
) -> list[Job]:
    """A page of published jobs, newest first, keyset-paginated.

    `eligible_only` with no score returns nothing: a candidate without a score
    can apply to nothing yet, so there is nothing eligible to show.

    `exclude_applied_by` leaves out jobs that candidate applied to, before the
    limit, as `recommendation_pool` does. A client that hides applied jobs
    itself would otherwise get pages it shows nothing of (2026-12-03).

    Substring matching is enough for a board this size and is honest about
    what it is. The indexed search is for candidates, which is the
    query that grows; this one is bounded by how many jobs are live.
    """
    stmt = _board_filters(
        select(Job).where(Job.status == "PUBLISHED", _listed()),
        query=query,
        location=location,
        work_mode=work_mode,
        skill=skill,
        min_salary_minor=min_salary_minor,
        eligible_at_score=eligible_at_score,
        eligible_only=eligible_only,
        exclude_applied_by=exclude_applied_by,
    )
    if after is not None:
        stmt = stmt.where(
            tuple_(Job.published_at, Job.id)
            < tuple_(literal(after[0], Job.published_at.type), literal(after[1], Job.id.type))
        )
    result = await session.execute(
        stmt.order_by(Job.published_at.desc(), Job.id.desc()).limit(limit)
    )
    return list(result.scalars().all())


async def board_experience_asks(
    session: AsyncSession,
    *,
    query: str | None,
    location: str | None,
    work_mode: str | None,
    skill: str | None,
    min_salary_minor: int | None,
    eligible_at_score: int | None,
    eligible_only: bool,
    limit: int,
    exclude_applied_by: uuid.UUID | None = None,
) -> list[tuple[int | None, str | None]]:
    """What each job `search_board` would return asks of a candidate's experience, newest
    first and no more than `limit` of them. The count behind the filters needs only these:
    whether the candidate meets the ask is the domain's rule, applied by the caller."""
    stmt = _board_filters(
        select(Job.experience_min_months, Job.details["posting"]["experience"].astext).where(
            Job.status == "PUBLISHED", _listed()
        ),
        query=query,
        location=location,
        work_mode=work_mode,
        skill=skill,
        min_salary_minor=min_salary_minor,
        eligible_at_score=eligible_at_score,
        eligible_only=eligible_only,
        exclude_applied_by=exclude_applied_by,
    )
    result = await session.execute(
        stmt.order_by(Job.published_at.desc(), Job.id.desc()).limit(limit)
    )
    return [(minimum, kind) for minimum, kind in result]


async def board_skills(session: AsyncSession, *, query: str | None, limit: int) -> list[str]:
    """Skills that listed, published jobs ask for, most asked-for first
    (2026-11-23). For the candidate's filter: every option leads to at
    least one job. One spelling per skill, compared case-insensitively.
    Job skills are what employers published; nothing here is a candidate's.
    """
    skill = func.jsonb_array_elements_text(Job.skills).table_valued("value").alias("bs")
    key = func.lower(func.btrim(skill.c.value))
    stmt = (
        select(func.min(func.btrim(skill.c.value)).label("label"))
        .select_from(Job)
        .join(skill, true())
        .where(Job.status == "PUBLISHED", _listed(), func.btrim(skill.c.value) != "")
        .group_by(key)
        .order_by(func.count(func.distinct(Job.id)).desc(), key)
        .limit(limit)
    )
    if query:
        stmt = stmt.where(skill.c.value.ilike(_contains(query.strip()), escape="\\"))
    return [str(row) for row in (await session.execute(stmt)).scalars().all()]


async def get_board_job(session: AsyncSession, *, job_id: uuid.UUID) -> Job | None:
    """One published job, or None -- a draft, paused or closed job reads as absent."""
    result = await session.execute(
        select(Job).where(
            Job.id == job_id, Job.status == "PUBLISHED", _employer_active(), _visible_employer()
        )
    )
    return result.scalar_one_or_none()


async def jobs_by_id(
    session: AsyncSession, *, job_ids: list[uuid.UUID], visible_only: bool = False
) -> list[Job]:
    """Jobs by id, **whatever their status**, as far as the policy allows.

    For the candidate's Application Board, which must still name a job that
    closed after they applied. The policy limits this to published jobs and
    jobs the candidate applied to or saved.
    """
    if not job_ids:
        return []
    stmt = select(Job).where(Job.id.in_(job_ids))
    if visible_only:
        stmt = stmt.where(_visible_employer())
    result = await session.execute(stmt)
    return list(result.scalars().all())


# ---------------------------------------------------------------------------
# Saved jobs (2026-12-01)
# ---------------------------------------------------------------------------
# Under the candidate binding: the `saved_jobs` policies show a row to its
# candidate alone and admit an insert only for a job that accepts
# applications, so the `candidate_id` filters below are belt and braces.


async def save_job(
    session: AsyncSession, *, candidate_id: uuid.UUID, job_id: uuid.UUID
) -> datetime:
    """Save a job, or find it already saved; returns when it was saved."""
    stmt = (
        pg_insert(SavedJob)
        .values(id=uuid.uuid4(), candidate_id=candidate_id, job_id=job_id)
        .on_conflict_do_nothing(constraint="uq_saved_jobs_candidate_job")
    )
    await session.execute(stmt)
    saved_at = await session.scalar(
        select(SavedJob.created_at).where(
            SavedJob.candidate_id == candidate_id, SavedJob.job_id == job_id
        )
    )
    assert saved_at is not None
    return saved_at


async def unsave_job(session: AsyncSession, *, candidate_id: uuid.UUID, job_id: uuid.UUID) -> None:
    await session.execute(
        delete(SavedJob).where(SavedJob.candidate_id == candidate_id, SavedJob.job_id == job_id)
    )


async def saved_job_ids(
    session: AsyncSession, *, candidate_id: uuid.UUID, job_ids: Sequence[uuid.UUID]
) -> set[uuid.UUID]:
    """Which of `job_ids` this candidate has saved."""
    if not job_ids:
        return set()
    result = await session.execute(
        select(SavedJob.job_id).where(
            SavedJob.candidate_id == candidate_id, SavedJob.job_id.in_(list(job_ids))
        )
    )
    return set(result.scalars().all())


async def list_saved(
    session: AsyncSession,
    *,
    candidate_id: uuid.UUID,
    after: tuple[datetime, uuid.UUID] | None,
    limit: int,
) -> list[tuple[Job, datetime, uuid.UUID, bool]]:
    """`(job, saved_at, saved row id, still open)`, most recently saved first.

    Whatever the job's status: the board policy admits a saved job after it
    closes, so the list can still name it. "Open" is
    `job_accepts_applications` -- published, by an organisation that is not
    suspended -- the same test the apply and save policies make.
    """
    still_open = func.job_accepts_applications(Job.id)
    stmt = (
        select(Job, SavedJob.created_at, SavedJob.id, still_open)
        .join(SavedJob, SavedJob.job_id == Job.id)
        .where(
            SavedJob.candidate_id == candidate_id,
            ~func.employer_contact_blocked(candidate_id, Job.tenant_id),
        )
    )
    if after is not None:
        stmt = stmt.where(
            tuple_(SavedJob.created_at, SavedJob.id)
            < tuple_(
                literal(after[0], SavedJob.created_at.type), literal(after[1], SavedJob.id.type)
            )
        )
    result = await session.execute(
        stmt.order_by(SavedJob.created_at.desc(), SavedJob.id.desc()).limit(limit)
    )
    return [(job, saved_at, row_id, bool(is_open)) for job, saved_at, row_id, is_open in result]


# ---------------------------------------------------------------------------
# Recommendations
# ---------------------------------------------------------------------------
# Same binding and same policy as the board above. The database narrows the
# board to jobs sharing a skill or a title word; `domain.match` ranks what
# comes back. Ranking in Python keeps the rule pure and tested in one place,
# and the pool bound keeps it cheap: the board is bounded by how many jobs are
# live, and the newest `pool` of the matching ones are the ones worth showing.


def _shares_a_term(terms: MatchTerms) -> Any:
    """The job asks for one of the skills, or its title has one of the words.

    The words are letters and digits only (`domain.title_words`), so they go
    inside the word-boundary pattern without escaping.
    """
    clauses: list[Any] = []
    if terms.skills:
        clauses.append(
            text(
                "EXISTS (SELECT 1 FROM jsonb_array_elements_text(jobs.skills) AS s(name) "
                "WHERE lower(btrim(s.name)) = ANY(:rec_skills))"
            ).bindparams(bindparam("rec_skills", sorted(terms.skills), type_=ARRAY(Text)))
        )
    if terms.narrowing_words:
        pattern = r"\m(" + "|".join(sorted(terms.narrowing_words)) + r")\M"
        clauses.append(func.lower(Job.title).regexp_match(pattern))
    return or_(*clauses) if clauses else false()


def _within_experience(have_months: int | None) -> Any:
    """`domain.meets_experience` as a filter, so it applies before the pool's
    limit and jobs out of reach never crowd out ones within it. Unknown
    experience rules nothing out."""
    if have_months is None:
        return true()
    freshers_only = func.coalesce(Job.details["posting"]["experience"].astext, "") == "FRESHER"
    asks = func.coalesce(Job.experience_min_months, 0)
    if have_months == 0:
        return or_(freshers_only, asks <= 0)
    return and_(~freshers_only, asks <= have_months)


async def recommendation_pool(
    session: AsyncSession,
    *,
    candidate_id: uuid.UUID,
    terms: MatchTerms,
    have_months: int | None,
    pool: int,
) -> list[Job]:
    """Listed, published jobs that share a term and whose experience ask the
    candidate meets, newest first, leaving out every job they already applied
    to -- whatever became of it."""
    applied = select(_applications.c.job_id).where(
        _applications.c.candidate_id == candidate_id,
        _applications.c.job_id == Job.id,
    )
    stmt = (
        select(Job)
        .where(
            Job.status == "PUBLISHED",
            _listed(),
            _shares_a_term(terms),
            _within_experience(have_months),
            ~applied.exists(),
        )
        .order_by(Job.published_at.desc(), Job.id.desc())
        .limit(pool)
    )
    result = await session.execute(stmt)
    return list(result.scalars().all())


async def search_pool(
    session: AsyncSession,
    *,
    candidate_id: uuid.UUID,
    terms: MatchTerms,
    locations: Sequence[str],
    work_mode: str | None,
    min_salary_minor: int | None,
    max_experience_months: int | None,
    have_months: int | None,
    eligible_at_score: int | None,
    eligible_only: bool,
    pool: int,
) -> list[Job]:
    """The chat assistant's search (2026-10-13): the recommendation pool with
    the board's filters on it, newest first.

    Terms narrow only when there are some; with none this is the board's
    newest jobs under the filters. Locations are any-of, each a substring of
    the job's location as the board's filter matches one. Jobs already
    applied to, and ones asking for more experience than the profile states,
    are left out, as in `recommendation_pool`. `max_experience_months` is the
    separate figure the candidate typed into the chat.
    """
    applied = select(_applications.c.job_id).where(
        _applications.c.candidate_id == candidate_id,
        _applications.c.job_id == Job.id,
    )
    stmt = select(Job).where(
        Job.status == "PUBLISHED", _listed(), _within_experience(have_months), ~applied.exists()
    )
    if not terms.is_empty:
        stmt = stmt.where(_shares_a_term(terms))
    if locations:
        stmt = stmt.where(
            or_(*(Job.location.ilike(_contains(place), escape="\\") for place in locations))
        )
    if work_mode:
        stmt = stmt.where(Job.work_mode == work_mode)
    if min_salary_minor is not None:
        stmt = stmt.where(literal_column(_yearly("salary_max_minor")) >= min_salary_minor * 12)
    if max_experience_months is not None:
        stmt = stmt.where(
            or_(
                Job.experience_min_months.is_(None),
                Job.experience_min_months <= max_experience_months,
            )
        )
    if eligible_only:
        if eligible_at_score is None:
            stmt = stmt.where(false())
        else:
            stmt = stmt.where(or_(Job.min_score.is_(None), Job.min_score <= eligible_at_score))
    result = await session.execute(
        stmt.order_by(Job.published_at.desc(), Job.id.desc()).limit(pool)
    )
    return list(result.scalars().all())


async def recently_applied_job_ids(
    session: AsyncSession, *, candidate_id: uuid.UUID, exclude_stages: Sequence[str], limit: int
) -> list[uuid.UUID]:
    """The jobs behind the candidate's latest applications, newest first.

    The `candidate_id` predicate is belt and braces beside
    `applications_candidate_read`, as the tenant predicates are above.
    """
    rows = await session.execute(
        select(_applications.c.job_id)
        .where(
            _applications.c.candidate_id == candidate_id,
            _applications.c.stage.not_in(list(exclude_stages)),
        )
        .order_by(_applications.c.created_at.desc())
        .limit(limit)
    )
    return list(rows.scalars().all())


async def current_config(session: AsyncSession, *, key: str, now: datetime) -> ConfigValue | None:
    """The highest version of a config key in effect by `now`."""
    result = await session.execute(
        select(ConfigValue)
        .where(ConfigValue.key == key, ConfigValue.effective_from <= now)
        .order_by(ConfigValue.version.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()


async def public_summaries(
    session: AsyncSession, *, limit: int, before: datetime | None, before_id: uuid.UUID | None
) -> list[dict[str, Any]]:
    result = await session.execute(
        text("SELECT public_job_summaries(:limit, :before, :before_id)"),
        {"limit": limit, "before": before, "before_id": before_id},
    )
    return list(result.scalars().all())


async def job_insights(
    session: AsyncSession, *, tenant_id: uuid.UUID, job_id: uuid.UUID
) -> dict[str, int | float | None]:
    """Distinct applications ever reaching a stage, including those since closed."""
    result = await session.execute(
        text("""
    WITH funnel AS (
      SELECT a.id, a.created_at, a.stage,
        min(e.occurred_at) FILTER (WHERE e.actor_type='EMPLOYER') AS first_response,
        bool_or(e.to_stage='SHORTLISTED') AS shortlisted,
        bool_or(e.to_stage='INTERVIEW') AS interviewed,
        min(e.occurred_at) FILTER (WHERE e.to_stage='HIRED') AS hired_at
      FROM applications a LEFT JOIN application_events e ON e.application_id=a.id
      WHERE a.job_id=:job AND a.tenant_id=:tenant
      GROUP BY a.id, a.created_at, a.stage
    )
    SELECT count(*) AS total,
      count(*) FILTER (WHERE created_at >= now()-interval '7 days') AS recent,
      count(*) FILTER (WHERE created_at >= now()-interval '14 days'
        AND created_at < now()-interval '7 days') AS previous,
      count(*) FILTER (WHERE stage='SUBMITTED' AND created_at<now()-interval '48 hours') AS waiting,
      count(first_response) AS reviewed,
      count(*) FILTER (WHERE shortlisted) AS shortlisted,
      count(*) FILTER (WHERE interviewed) AS interviewed,
      count(*) FILTER (WHERE stage='HIRED') AS hired,
      count(*) FILTER (WHERE stage='WITHDRAWN') AS withdrawn,
      percentile_cont(0.5) WITHIN GROUP
        (ORDER BY extract(epoch FROM first_response-created_at)/3600) AS response_hours,
      percentile_cont(0.5) WITHIN GROUP
        (ORDER BY extract(epoch FROM hired_at-created_at)/86400) AS hire_days
    FROM funnel
    """),
        {"job": job_id, "tenant": tenant_id},
    )
    return dict(result.mappings().one())


async def inventory(
    session: AsyncSession,
    *,
    candidate_id: uuid.UUID,
    score: int | None,
    have: int | None,
    eligible: bool,
    exclude: bool,
    location: str | None,
    work_mode: str | None,
    salary: int | None,
    experience: int | None,
    today: str,
) -> list[Job]:
    """Hard constraints precede ranking. A publication date is never a retrieval cutoff."""
    stmt = _board_filters(
        select(Job).where(Job.status == "PUBLISHED", _listed()),
        query=None,
        location=location,
        work_mode=work_mode,
        skill=None,
        min_salary_minor=salary,
        eligible_at_score=score,
        eligible_only=eligible,
        exclude_applied_by=candidate_id if exclude else None,
    )
    if eligible:
        stmt = stmt.where(_within_experience(have))
    if experience is not None:
        stmt = stmt.where(func.coalesce(Job.experience_min_months, 0) <= experience)
    deadline = Job.details["application"]["deadline"].astext
    stmt = stmt.where(or_(deadline.is_(None), deadline == "", deadline >= today))
    return list(await session.scalars(stmt))


async def interests(session: AsyncSession, candidate_id: uuid.UUID) -> list[Any]:
    return list(
        (
            await session.execute(
                text("""
    WITH signals AS (
        (SELECT job_id,created_at AS at, 'apply' AS kind FROM applications
        WHERE candidate_id=:user AND stage!='WITHDRAWN' ORDER BY created_at DESC LIMIT 20)
        UNION ALL
        (SELECT job_id,created_at,'save' FROM saved_jobs WHERE candidate_id=:user
         ORDER BY created_at DESC LIMIT 20)
        UNION ALL
        (SELECT listing_id,max(opened_at),'view' FROM job_exposures
        WHERE candidate_id=:user AND opened_at IS NOT NULL
        GROUP BY listing_id HAVING count(*)>=2 ORDER BY max(opened_at) DESC LIMIT 10)
    ) SELECT * FROM signals WHERE at > greatest(now()-interval '90 days',
        coalesce((SELECT max(created_at) FROM job_exposures
                  WHERE candidate_id=:user AND feedback='reset'),'-infinity'))
    ORDER BY at DESC
    """),
                {"user": candidate_id},
            )
        ).all()
    )
