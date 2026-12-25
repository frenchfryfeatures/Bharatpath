"""Compose the student feed from marketplace jobs and company listings.

V2 ranks active listings together. The legacy rollout fallback uses three orders:

* `relevant`, the default: BharatPath's own jobs as the job engine ranks them, with company
  listings -- which the engine does not rank -- slotted in newest first, about one in four.
* `newest`: everything by posted date, latest first.
* `deadline`: what closes soonest first, then what has no deadline, then what has passed.

The last two are ONE order across both sources, built by merging two lists that are each
already in that order. Each source continues from where it stopped (BharatPath's jobs by
offset, company listings by position), so a page never repeats a job or skips one.
"""

from dataclasses import replace
from datetime import datetime
from hashlib import sha256
from itertools import zip_longest
from typing import Any
from uuid import UUID

from pydantic import ValidationError as PydanticError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ValidationError
from app.core.pagination import IST, Page, decode_cursor, encode_cursor
from app.core.schemas import ApiSchema
from app.core.tenant import TenantContext
from app.modules.jobs import engine
from app.modules.jobs import service as jobs
from app.modules.jobs.domain import (
    COMPANY_LISTINGS,
    OWN_JOBS,
    JobFacts,
    feed_sort_key,
    posted_micros,
)
from app.modules.jobs.ranking import Listing, Ranked
from app.modules.jobs.schemas import BoardJobSummary, JobSort
from app.settings import get_settings

from . import repository
from .domain import Position
from .models import ExternalJob, ExternalSource
from .schemas import JobSummary
from .service import OrderedListings, count_public_jobs, job_summary, ordered_public_jobs

FeedJob = BoardJobSummary | JobSummary


class FeedPosition(ApiSchema):
    """Where the last company listing handed out sits in the order being read."""

    bucket: int = 0
    deadline_day: int = 0
    posted: datetime
    id: UUID


class FeedCursor(ApiSchema):
    sort: JobSort = "relevant"
    marketplace: str | None = None
    external: FeedPosition | None = None
    marketplace_done: bool = False
    external_done: bool = False
    external_turn: bool = False


def _position(value: FeedPosition | None) -> Position | None:
    return None if value is None else Position(**value.model_dump())


def _feed_position(value: Position) -> FeedPosition:
    return FeedPosition(
        bucket=value.bucket,
        deadline_day=value.deadline_day,
        posted=value.posted,
        id=value.id,
    )


def _offset(cursor: str | None) -> int:
    """Where BharatPath's own jobs continue: the `rank:N` cursor of `jobs.search_board`."""
    if not cursor:
        return 0
    try:
        offset = int(cursor.removeprefix("rank:")) if cursor.startswith("rank:") else -1
    except ValueError:
        offset = -1
    if offset < 0:
        raise ValidationError(code="invalid_cursor")
    return offset


async def candidate_feed(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    cursor: str | None,
    limit: int,
    query: str | None = None,
    location: str | None = None,
    work_mode: str | None = None,
    skill: str | None = None,
    min_salary_minor: int | None = None,
    verified_only: bool = False,
    eligible_only: bool = False,
    exclude_applied: bool = False,
    sort: JobSort = "relevant",
) -> Page[FeedJob]:
    try:
        state = (
            FeedCursor.model_validate(decode_cursor(cursor)) if cursor else FeedCursor(sort=sort)
        )
    except PydanticError as exc:
        raise ValidationError(code="invalid_cursor") from exc
    if state.sort != sort:
        # A cursor is a place in one order; it means nothing in another.
        raise ValidationError(code="invalid_cursor")
    if get_settings().job_ranking_v2:
        q = (query or "").strip()
        mode = "search" if q else "feed"
        mixed = await _mixed(
            session,
            ctx,
            mode,
            q,
            location,
            work_mode,
            skill,
            min_salary_minor,
            eligible_only,
            verified_only,
            exclude_applied,
            sort,
        )
        start = _offset(state.marketplace)
        state.marketplace = f"rank:{start + limit}"
        return Page[FeedJob](
            items=await engine.present(
                session,
                ctx,
                mixed[start : start + limit],
                mode if sort == "relevant" else sort,
                start,
            ),
            next_cursor=encode_cursor(state.model_dump(mode="json"))
            if start + limit < len(mixed)
            else None,
            total=len(mixed),
        )
    if eligible_only or verified_only:
        state.external_done = True

    if sort == "relevant":
        page = await _relevant(
            session,
            ctx=ctx,
            state=state,
            limit=limit,
            query=query,
            location=location,
            work_mode=work_mode,
            skill=skill,
            min_salary_minor=min_salary_minor,
            eligible_only=eligible_only,
            exclude_applied=exclude_applied,
        )
    else:
        page = await _sorted(
            session,
            ctx=ctx,
            state=state,
            sort=sort,
            limit=limit,
            query=query,
            location=location,
            work_mode=work_mode,
            skill=skill,
            min_salary_minor=min_salary_minor,
            eligible_only=eligible_only,
            exclude_applied=exclude_applied,
        )
    next_cursor = (
        None
        if state.marketplace_done and state.external_done
        else encode_cursor(state.model_dump(mode="json"))
    )
    return Page[FeedJob](items=page, next_cursor=next_cursor)


async def _relevant(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    state: FeedCursor,
    limit: int,
    query: str | None,
    location: str | None,
    work_mode: str | None,
    skill: str | None,
    min_salary_minor: int | None,
    eligible_only: bool,
    exclude_applied: bool,
) -> list[FeedJob]:
    marketplace: list[BoardJobSummary] = []
    external: list[JobSummary] = []

    async def load_external(size: int) -> None:
        if not size or state.external_done:
            return
        page = await ordered_public_jobs(
            session,
            size,
            "newest",
            _position(state.external),
            (query or "").strip(),
            (location or "").strip(),
            work_mode=work_mode,
            skill=(skill or "").strip(),
            min_salary_minor=min_salary_minor,
        )
        external.extend(page.items)
        if page.items:
            state.external = _feed_position(page.positions[-1])
        state.external_done = not page.items or not page.more

    if state.marketplace_done:
        await load_external(limit)
    elif limit > 1:
        await load_external(max(1, limit // 4))
    elif state.external_turn:
        await load_external(1)

    if len(external) < limit and not state.marketplace_done:
        board = await jobs.search_board(
            session,
            ctx=ctx,
            query=query,
            location=location,
            work_mode=work_mode,
            skill=skill,
            min_salary_minor=min_salary_minor,
            eligible_only=eligible_only,
            cursor=state.marketplace,
            limit=limit - len(external),
            exclude_applied=exclude_applied,
        )
        marketplace = board.items
        state.marketplace = board.next_cursor
        state.marketplace_done = board.next_cursor is None
    await load_external(limit - len(marketplace) - len(external))
    state.external_turn = bool(marketplace)
    return [
        listing
        for pair in zip_longest(marketplace, external)
        for listing in pair
        if listing is not None
    ]


async def _sorted(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    state: FeedCursor,
    sort: JobSort,
    limit: int,
    query: str | None,
    location: str | None,
    work_mode: str | None,
    skill: str | None,
    min_salary_minor: int | None,
    eligible_only: bool,
    exclude_applied: bool,
) -> list[FeedJob]:
    """One page of `newest` or `deadline`: ask each source for a page's worth from where it
    stopped, order the two together, keep the first `limit`, and move each source on by the
    number of its jobs that were kept. What was asked for and not kept is asked for again."""
    offset = _offset(state.marketplace)
    own: list[BoardJobSummary] = []
    own_more = False
    if not state.marketplace_done:
        board = await jobs.search_board(
            session,
            ctx=ctx,
            query=query,
            location=location,
            work_mode=work_mode,
            skill=skill,
            min_salary_minor=min_salary_minor,
            eligible_only=eligible_only,
            cursor=state.marketplace,
            limit=limit,
            exclude_applied=exclude_applied,
            sort=sort,
        )
        own, own_more = board.items, board.next_cursor is not None

    company = OrderedListings(items=[], positions=[], more=False)
    if not state.external_done:
        company = await ordered_public_jobs(
            session,
            limit,
            sort,
            _position(state.external),
            (query or "").strip(),
            (location or "").strip(),
            work_mode=work_mode,
            skill=(skill or "").strip(),
            min_salary_minor=min_salary_minor,
        )

    today = datetime.now(IST).date()
    entries: list[tuple[tuple[int, int, int, int, int], FeedJob, bool]] = [
        (
            feed_sort_key(
                sort,
                posted=job.published_at,
                deadline=job.deadline,
                source=OWN_JOBS,
                ident=job.id,
                today=today,
            ),
            job,
            True,
        )
        for job in own
    ] + [
        (
            (
                position.bucket,
                position.deadline_day,
                -posted_micros(position.posted),
                COMPANY_LISTINGS,
                -position.id.int,
            ),
            listing,
            False,
        )
        for listing, position in zip(company.items, company.positions, strict=True)
    ]
    entries.sort(key=lambda entry: entry[0])
    kept = entries[:limit]
    own_kept = sum(1 for _, _, is_own in kept if is_own)
    company_kept = len(kept) - own_kept

    state.marketplace = f"rank:{offset + own_kept}"
    state.marketplace_done = state.marketplace_done or (own_kept == len(own) and not own_more)
    if company_kept:
        state.external = _feed_position(company.positions[company_kept - 1])
    state.external_done = state.external_done or (
        company_kept == len(company.items) and not company.more
    )
    return [job for _, job, _ in kept]


async def candidate_feed_count(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    query: str | None = None,
    location: str | None = None,
    work_mode: str | None = None,
    skill: str | None = None,
    min_salary_minor: int | None = None,
    verified_only: bool = False,
    eligible_only: bool = False,
    exclude_applied: bool = False,
) -> int:
    """How many jobs `candidate_feed` lists for these filters, from the first page to the
    last: BharatPath's own jobs, plus company listings unless the candidate asked for
    BharatPath's verified jobs only, which the feed leaves them out of too. The same in
    every order: a sort changes which job is first, never how many there are."""
    if get_settings().job_ranking_v2:
        q = (query or "").strip()
        mode = "search" if q else "feed"
        mixed = await _mixed(
            session,
            ctx,
            mode,
            q,
            location,
            work_mode,
            skill,
            min_salary_minor,
            eligible_only,
            verified_only,
            exclude_applied,
            "count",
        )
        return len(mixed)
    own = await jobs.count_board(
        session,
        ctx=ctx,
        query=query,
        location=location,
        work_mode=work_mode,
        skill=skill,
        min_salary_minor=min_salary_minor,
        eligible_only=eligible_only,
        exclude_applied=exclude_applied,
    )
    if eligible_only or verified_only:
        return own
    company = await count_public_jobs(
        session,
        (query or "").strip(),
        (location or "").strip(),
        work_mode=work_mode,
        skill=(skill or "").strip(),
        min_salary_minor=min_salary_minor,
    )
    return own + company


#: Every listing now shown, as the ranking reads them, and the version they were read at.
#: Reading them unpacks each posting's whole text, which was most of a page's time, and they
#: change a few times a day. Replaced whole, never edited.
_shown: tuple[tuple[Any, ...], list[Listing]] | None = None


async def _company_listings(
    session: AsyncSession, *, location: str, work_mode: str | None, salary: int | None
) -> list[Listing]:
    global _shown
    # Asked before the rows are read: a change in between is then read twice, never missed.
    version = await repository.listings_version(session)
    if _shown is None or _shown[0] != version:
        rows = await repository.public_rows(session, None)
        _shown = (version, [_listing(row, source) for row, source in rows])
    listings = _shown[1]
    if location or work_mode or salary:
        wanted = await repository.matching_ids(
            session, location=location, work_mode=work_mode, min_salary_minor=salary
        )
        listings = [listing for listing in listings if listing.id in wanted]
    # Copies: the ranking writes each candidate's own group on them.
    return [replace(listing) for listing in listings]


def _listing(row: ExternalJob, source: ExternalSource) -> Listing:
    card = job_summary(row, source)
    pay = card.compensation
    facts = JobFacts(
        title=card.title,
        skills=card.skills,
        places=card.locations,
        location=next(iter(card.locations), None),
        work_mode=(card.work_mode or "").upper(),
        employment_type=(card.employment_type or "").upper(),
        experience_min_months=card.experience_min_years * 12
        if card.experience_min_years is not None
        else None,
        experience_max_months=card.experience_max_years * 12
        if card.experience_max_years is not None
        else None,
        description=row.payload.get("description") or "",
        salary_max_minor=pay.maximum_minor if pay else None,
        salary_period=(pay.period or "").upper() if pay else "",
    )
    return Listing(
        card.id,
        card.company,
        sha256((source.company_key or card.company.casefold()).encode()).hexdigest(),
        card.posted_at or row.first_seen_at,
        facts,
        card,
        0,
        True,
    )


async def _mixed(
    session: AsyncSession,
    ctx: TenantContext,
    mode: str,
    q: str,
    location: str | None,
    work_mode: str | None,
    skill: str | None,
    salary: int | None,
    eligible: bool,
    verified: bool,
    exclude: bool,
    sort: str,
) -> list[Ranked]:
    listings: list[Listing] = []
    if not (verified or eligible):
        listings = await _company_listings(
            session, location=location or "", work_mode=work_mode, salary=salary
        )
    ranked, _ = await engine.collect(
        session,
        ctx,
        mode=mode,
        query=q,
        location=location,
        work_mode=work_mode,
        skill=skill,
        salary=salary,
        eligible=eligible,
        exclude=exclude,
        sort=sort,
        external=listings,
    )
    return ranked
