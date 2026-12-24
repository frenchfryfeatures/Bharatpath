from collections.abc import Sequence
from datetime import date, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    ColumnElement,
    Date,
    DateTime,
    ScalarSelect,
    Select,
    and_,
    case,
    cast,
    func,
    not_,
    or_,
    select,
    text,
    tuple_,
)
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from . import domain
from .models import ExternalJob, ExternalPlace, ExternalSource


async def claim_sync(session: AsyncSession, source_id: UUID) -> bool:
    return bool(
        await session.scalar(
            text("SELECT pg_try_advisory_xact_lock(hashtext(:scope))"),
            {"scope": f"external-jobs:{source_id}"},
        )
    )


# -- what is shown ------------------------------------------------------------


def posted_on(job: Any) -> ColumnElement[datetime]:
    """When a listing went up: the company's own date, else the day we first read it.

    Every `posted_at` was written from a datetime, so it always parses. The second
    date is why a listing with no posted date still ages out instead of staying forever."""
    return func.coalesce(
        cast(job.payload["posted_at"].astext, DateTime(timezone=True)), job.first_seen_at
    )


def is_recent(job: Any) -> ColumnElement[bool]:
    """Posted within `MAX_LISTING_AGE_MONTHS`. Calendar months, so no fixed day count."""
    return posted_on(job) >= func.now() - func.make_interval(0, domain.MAX_LISTING_AGE_MONTHS)


def publishable(job: Any, source: Any) -> list[ColumnElement[bool]]:
    """Everything that must be true for a listing to be shown, except being the first of
    its duplicates. One rule: the public read, the duplicate check and the staff
    status all use it, so they cannot disagree about what is live."""
    return [
        source.enabled,
        source.blocked.is_(False),
        job.active,
        job.deleted_at.is_(None),
        or_(job.moderation.is_(None), job.moderation != "hidden"),
        or_(job.review_reason.is_(None), job.moderation == "approved"),
        or_(job.valid_through.is_(None), job.valid_through >= func.now()),
        is_recent(job),
    ]


def _better_twins() -> tuple[Select[tuple[UUID]], Any]:
    """Listings from *another* source that describe the same job and win over this one.

    Same fingerprint (company, title, cities) or same apply page. The winner is the one
    staff wrote, then the earliest seen, then the lowest id; a loser is hidden only while
    its winner is itself shown, so closing the winner brings the other back. Inside one
    source nothing is merged: two openings with one title are two jobs."""
    other = aliased(ExternalJob)
    other_source = aliased(ExternalSource)
    same_job = or_(
        and_(ExternalJob.fingerprint != "", other.fingerprint == ExternalJob.fingerprint),
        # The same page counts only for the same company: a staffing firm's one generic
        # apply page must not merge the unrelated jobs of two different employers.
        and_(
            ExternalJob.apply_key != "",
            other.apply_key == ExternalJob.apply_key,
            ExternalSource.company_key != "",
            other_source.company_key == ExternalSource.company_key,
        ),
    )
    twins = (
        select(other.id)
        .join(other_source, other.source_id == other_source.id)
        .where(
            other.source_id != ExternalJob.source_id,
            same_job,
            *publishable(other, other_source),
            tuple_(other.rank, other.first_seen_at, other.id)
            < tuple_(ExternalJob.rank, ExternalJob.first_seen_at, ExternalJob.id),
        )
        .correlate(ExternalJob, ExternalSource)
    )
    return twins, other


def is_not_a_duplicate() -> ColumnElement[bool]:
    twins, _ = _better_twins()
    return ~twins.exists()


def winning_twin() -> ScalarSelect[UUID]:
    """The listing that outranks this one, for the staff view."""
    twins, other = _better_twins()
    return twins.order_by(other.rank, other.first_seen_at, other.id).limit(1).scalar_subquery()


def job_status() -> ColumnElement[str]:
    """What staff see: the first reason a listing is not shown, else `live`."""
    return case(
        (ExternalJob.deleted_at.is_not(None), "deleted"),
        (ExternalSource.blocked, "blocked"),
        (ExternalSource.enabled.is_(False), "paused"),
        (ExternalJob.active.is_(False), "closed"),
        (
            and_(ExternalJob.valid_through.is_not(None), ExternalJob.valid_through < func.now()),
            "expired",
        ),
        (not_(is_recent(ExternalJob)), "aged"),
        (ExternalJob.moderation == "hidden", "hidden"),
        (
            and_(
                ExternalJob.review_reason.is_not(None),
                or_(ExternalJob.moderation.is_(None), ExternalJob.moderation != "approved"),
            ),
            "held",
        ),
        (_better_twins()[0].exists(), "duplicate"),
        else_="live",
    )


def _words(value: str) -> list[str]:
    """`"Pune, Noida"` -> `["Pune", "Noida"]`: the clients send several cities or skills as
    one comma-separated string, as BharatPath's own board accepts them."""
    return [part.strip() for part in value.split(",") if part.strip()]


def _filters(
    q: str,
    location: str,
    work_mode: str | None,
    skill: str,
    min_salary_minor: int | None,
) -> list[ColumnElement[bool]]:
    """The candidate's filters on company listings. One place, so the list and the count
    behind the filters can never answer different questions."""
    conditions: list[ColumnElement[bool]] = []
    if q:
        conditions.append(
            or_(
                ExternalJob.title.icontains(q, autoescape=True),
                ExternalSource.config["company"].astext.icontains(q, autoescape=True),
                ExternalJob.location_search.icontains(q, autoescape=True),
                ExternalJob.payload["skills"].astext.icontains(q, autoescape=True),
            )
        )
    cities = _words(location)
    # "India" is the whole country: no narrowing, whatever else is listed with it.
    if cities and not any(city.casefold() == "india" for city in cities):
        conditions.append(
            or_(*[ExternalJob.location_search.icontains(city, autoescape=True) for city in cities])
        )
    if work_mode:
        conditions.append(func.upper(ExternalJob.payload["work_mode"].astext) == work_mode)
    wanted = [name.lower() for name in _words(skill)]
    if wanted:
        skills = func.jsonb_array_elements_text(ExternalJob.payload["skills"]).column_valued(
            "job_skill", joins_implicitly=True
        )
        conditions.append(select(1).where(func.lower(skills).in_(wanted)).exists())
    if min_salary_minor:
        pay = ExternalJob.payload["compensation"]
        conditions.extend(
            [
                cast(pay["maximum_minor"].astext, BigInteger)
                * case(
                    {"annual": 1, "monthly": 12, "daily": 260, "hourly": 2080},
                    value=pay["period"].astext,
                    else_=0,
                )
                >= min_salary_minor * 12,
            ]
        )
    return conditions


async def public_rows(
    session: AsyncSession,
    limit: int | None,
    cursor: UUID | None = None,
    q: str = "",
    location: str = "",
    job_id: UUID | None = None,
    work_mode: str | None = None,
    skill: str = "",
    min_salary_minor: int | None = None,
) -> Sequence[tuple[ExternalJob, ExternalSource]]:
    statement = (
        select(ExternalJob, ExternalSource)
        .join(ExternalSource, ExternalJob.source_id == ExternalSource.id)
        .where(*publishable(ExternalJob, ExternalSource), is_not_a_duplicate())
        .where(*_filters(q, location, work_mode, skill, min_salary_minor))
        .order_by(ExternalJob.id)
        .limit(limit)
    )
    if cursor:
        statement = statement.where(ExternalJob.id > cursor)
    if job_id:
        statement = statement.where(ExternalJob.id == job_id)
    return (await session.execute(statement)).tuples().all()


async def matching_ids(
    session: AsyncSession, *, location: str, work_mode: str | None, min_salary_minor: int | None
) -> set[UUID]:
    """The listings these filters let through, shown or not."""
    statement = (
        select(ExternalJob.id)
        .join(ExternalSource, ExternalJob.source_id == ExternalSource.id)
        .where(*_filters("", location, work_mode, "", min_salary_minor))
    )
    return set(await session.scalars(statement))


async def listings_version(session: AsyncSession) -> tuple[Any, ...]:
    """Different whenever `public_rows` could answer differently, and cheap to ask.

    `xmin` is the transaction that last wrote a row, so any insert, edit or delete changes
    the count or the sum, whichever column it was and whoever made it. The minute covers
    what changes by itself: a listing closing, or passing three months."""
    row = await session.execute(
        text(
            "SELECT date_trunc('minute', now()), "
            "(SELECT (count(*), sum(xmin::text::bigint))::text FROM external_jobs), "
            "(SELECT (count(*), sum(xmin::text::bigint))::text FROM external_job_sources)"
        )
    )
    return tuple(row.one())


def _after(columns: list[tuple[Any, bool]], values: list[Any]) -> ColumnElement[bool]:
    """Rows strictly after `values` in an order given as (column, descending) pairs. Written
    out, because a row comparison cannot mix ascending and descending columns."""
    clauses: list[ColumnElement[bool]] = []
    for index, ((column, descending), value) in enumerate(zip(columns, values, strict=True)):
        ahead = column < value if descending else column > value
        clauses.append(
            and_(
                *[col == val for (col, _), val in zip(columns[:index], values, strict=False)], ahead
            )
        )
    return or_(*clauses)


async def ordered_rows(
    session: AsyncSession,
    limit: int,
    sort: str,
    after: domain.Position | None = None,
    q: str = "",
    location: str = "",
    work_mode: str | None = None,
    skill: str = "",
    min_salary_minor: int | None = None,
) -> list[tuple[ExternalJob, ExternalSource, domain.Position]]:
    """`public_rows` in the order the candidate's feed reads them (2026-12-15), keyset-paged.

    `deadline`: listings that close first, soonest first (the day, in India), then those with
    no closing date; either way newest first within a day. Anything else: newest first. The
    numbers computed here are the ones `jobs.domain.feed_sort_key` computes in Python, so the
    two sources merge into one order."""
    posted = posted_on(ExternalJob)
    closes = func.timezone("Asia/Kolkata", ExternalJob.valid_through)
    bucket = case((ExternalJob.valid_through.is_(None), 1), else_=0)
    day = case(
        (ExternalJob.valid_through.is_(None), 0),
        else_=cast(cast(closes, Date) - date(2000, 1, 1), BigInteger),
    )
    if sort == "deadline":
        columns: list[tuple[Any, bool]] = [
            (bucket, False),
            (day, False),
            (posted, True),
            (ExternalJob.id, True),
        ]
    else:
        columns = [(posted, True), (ExternalJob.id, True)]
    statement = (
        select(ExternalJob, ExternalSource, posted, bucket, day)
        .join(ExternalSource, ExternalJob.source_id == ExternalSource.id)
        .where(*publishable(ExternalJob, ExternalSource), is_not_a_duplicate())
        .where(*_filters(q, location, work_mode, skill, min_salary_minor))
        .order_by(
            *[column.desc() if descending else column.asc() for column, descending in columns]
        )
        .limit(limit)
    )
    if after is not None:
        values = (
            [after.bucket, after.deadline_day, after.posted, after.id]
            if sort == "deadline"
            else [after.posted, after.id]
        )
        statement = statement.where(_after(columns, values))
    rows = (await session.execute(statement)).all()
    return [
        (
            job,
            source,
            domain.Position(
                bucket=int(row_bucket) if sort == "deadline" else 0,
                deadline_day=int(row_day) if sort == "deadline" else 0,
                posted=row_posted,
                id=job.id,
            ),
        )
        for job, source, row_posted, row_bucket, row_day in rows
    ]


async def count_public(
    session: AsyncSession,
    q: str = "",
    location: str = "",
    work_mode: str | None = None,
    skill: str = "",
    min_salary_minor: int | None = None,
) -> int:
    """How many listings `public_rows` would return for these filters, all pages."""
    statement = (
        select(func.count())
        .select_from(ExternalJob)
        .join(ExternalSource, ExternalJob.source_id == ExternalSource.id)
        .where(*publishable(ExternalJob, ExternalSource), is_not_a_duplicate())
        .where(*_filters(q, location, work_mode, skill, min_salary_minor))
    )
    return int(await session.scalar(statement) or 0)


# -- staff: one source's listings ---------------------------------------------


async def source_counts(session: AsyncSession) -> dict[UUID, int]:
    """Open, undeleted listings per source."""
    rows = await session.execute(
        select(ExternalJob.source_id, func.count())
        .where(ExternalJob.active, ExternalJob.deleted_at.is_(None))
        .group_by(ExternalJob.source_id)
    )
    return dict(rows.tuples().all())


async def admin_rows(
    session: AsyncSession,
    source_id: UUID,
    *,
    status: str,
    q: str,
    limit: int,
    after: tuple[datetime, UUID] | None,
) -> tuple[list[tuple[ExternalJob, str, UUID | None]], int, dict[str, int]]:
    """(rows with status and the id of the listing that outranks a duplicate, total, counts)."""
    state = job_status().label("status")
    search = (
        or_(
            ExternalJob.title.icontains(q, autoescape=True),
            ExternalJob.location_search.icontains(q, autoescape=True),
            ExternalJob.external_id.icontains(q, autoescape=True),
        )
        if q
        else None
    )
    scope = [ExternalJob.source_id == source_id, *([search] if search is not None else [])]
    inner = (
        select(ExternalJob.id, state)
        .join(ExternalSource, ExternalJob.source_id == ExternalSource.id)
        .where(*scope)
        .subquery()
    )
    counts = dict(
        (await session.execute(select(inner.c.status, func.count()).group_by(inner.c.status)))
        .tuples()
        .all()
    )
    total = sum(counts.values()) if status == "all" else counts.get(status, 0)

    page = (
        select(ExternalJob, state, winning_twin())
        .join(ExternalSource, ExternalJob.source_id == ExternalSource.id)
        .where(*scope)
    )
    if status != "all":
        page = page.where(job_status() == status)
    if after is not None:
        seen_at, last_id = after
        page = page.where(
            or_(
                ExternalJob.first_seen_at < seen_at,
                and_(ExternalJob.first_seen_at == seen_at, ExternalJob.id < last_id),
            )
        )
    page = page.order_by(ExternalJob.first_seen_at.desc(), ExternalJob.id.desc()).limit(limit)
    rows = (await session.execute(page)).tuples().all()
    return (
        [(job, name, twin if name == "duplicate" else None) for job, name, twin in rows],
        total,
        counts,
    )


async def admin_row(
    session: AsyncSession, source_id: UUID, job_id: UUID
) -> tuple[ExternalJob, str, UUID | None] | None:
    row = (
        await session.execute(
            select(ExternalJob, job_status().label("status"), winning_twin())
            .join(ExternalSource, ExternalJob.source_id == ExternalSource.id)
            .where(ExternalJob.source_id == source_id, ExternalJob.id == job_id)
        )
    ).first()
    if row is None:
        return None
    job, state, twin = row
    return job, state, twin if state == "duplicate" else None


async def locked_job(session: AsyncSession, source_id: UUID, job_id: UUID) -> ExternalJob | None:
    result: ExternalJob | None = await session.scalar(
        select(ExternalJob)
        .where(ExternalJob.source_id == source_id, ExternalJob.id == job_id)
        .with_for_update()
    )
    return result


# -- employers already on BharatPath ------------------------------------------


async def onboarded_employers(
    session: AsyncSession,
) -> list[tuple[str | None, str | None, str | None]]:
    """Name and website of every approved, active employer.

    Through a SECURITY DEFINER function: `employers` is under FORCE row-level security
    and a plain SELECT from a session with no tenant bound returns nothing, which would
    block nobody and say nothing. The function returns no tenant id."""
    rows = await session.execute(
        text("SELECT legal_name, trade_name, website FROM onboarded_employer_names()")
    )
    return [(row[0], row[1], row[2]) for row in rows]


# -- places in India ------------------------------------------------------------


async def known_places(session: AsyncSession) -> frozenset[str]:
    return frozenset(await session.scalars(select(ExternalPlace.name_key)))


async def remember_places(
    session: AsyncSession, places: dict[str, str], *, origin: str = "learned"
) -> int:
    """Record cities seen in India. Returns how many were new."""
    if not places:
        return 0
    known = await known_places(session)
    new = [key for key in places if key not in known]
    statement = insert(ExternalPlace).values(
        [{"name_key": key, "name": name[:80], "origin": origin} for key, name in places.items()]
    )
    await session.execute(
        statement.on_conflict_do_update(
            index_elements=[ExternalPlace.name_key],
            set_={
                "jobs_seen": ExternalPlace.jobs_seen + 1,
                "last_seen_at": func.now(),
                # A city staff added stays theirs.
                "origin": case((ExternalPlace.origin == "staff", "staff"), else_=origin),
            },
        )
    )
    return len(new)


async def list_places(
    session: AsyncSession, q: str, limit: int, after: str | None
) -> list[ExternalPlace]:
    statement = select(ExternalPlace).order_by(ExternalPlace.name_key).limit(limit)
    if q:
        statement = statement.where(ExternalPlace.name.icontains(q, autoescape=True))
    if after:
        statement = statement.where(ExternalPlace.name_key > after)
    return list(await session.scalars(statement))


async def count_places(session: AsyncSession) -> int:
    return int(await session.scalar(select(func.count()).select_from(ExternalPlace)) or 0)


async def delete_place(session: AsyncSession, name_key: str) -> bool:
    place = await session.get(ExternalPlace, name_key)
    if place is None:
        return False
    await session.delete(place)
    return True
