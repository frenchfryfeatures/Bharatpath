from collections import Counter
from datetime import UTC, datetime
from hashlib import sha256
from typing import Any, NamedTuple
from uuid import UUID, uuid4

import httpx
from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditAction, audit_event
from app.core.cache import get_redis
from app.core.db import tenant_session
from app.core.errors import ValidationError
from app.core.logging import get_logger
from app.core.pagination import decode_cursor, encode_cursor
from app.core.tenant import TenantContext

from . import domain, repository
from .adapters import RESTRICTION, FetchContext, IngestError, fetch_jobs, https_url, seeded_places
from .analytics import click_day
from .models import ExternalJob, ExternalJobClick, ExternalJobRun, ExternalPlace, ExternalSource
from .schemas import (
    AdminJob,
    AdminJobDetail,
    AdminJobPage,
    ClickSurface,
    ImportedJob,
    JobDetail,
    JobPage,
    JobPatch,
    JobSummary,
    JobWrite,
    ModerationItem,
    PlacePage,
    PlaceView,
    RunView,
    SourceInput,
    SourceView,
)

logger = get_logger(__name__)


def source_view(source: ExternalSource, listings: int = 0) -> SourceView:
    return SourceView(
        id=source.id,
        enabled=source.enabled,
        blocked=source.blocked,
        blocked_by=source.blocked_by,
        employer_match=source.employer_match_override or "auto",
        listings=listings,
        **source.config,
    )


async def record_change(
    session: AsyncSession, user: TenantContext, target: UUID, operation: str
) -> None:
    await audit_event(
        session,
        action=AuditAction.EXTERNAL_JOBS_CHANGED,
        actor_id=user.user_id,
        actor_role=user.role,
        target_type="external_jobs",
        target_id=str(target),
        metadata={"operation": operation},
    )


async def list_sources(session: AsyncSession) -> list[SourceView]:
    counts = await repository.source_counts(session)
    return [
        source_view(row, counts.get(row.id, 0))
        for row in await session.scalars(
            select(ExternalSource).order_by(ExternalSource.config["company"].astext)
        )
    ]


def source_key(config: SourceInput) -> str:
    """A board's identity. Lower-cased, so `Meesho` and `meesho` are one board."""
    return f"{config.provider}:{(config.workday_host or '').lower()}:{config.board.lower()}"


async def all_places(session: AsyncSession) -> frozenset[str]:
    """Every Indian city we recognise by name alone: the catalogue's, plus those learned."""
    learned = await repository.known_places(session)
    return seeded_places() | learned


async def employer_index(session: AsyncSession) -> domain.OnboardedIndex:
    return domain.OnboardedIndex.build(await repository.onboarded_employers(session))


async def create_source(
    session: AsyncSession,
    user: TenantContext,
    config: SourceInput,
    *,
    index: domain.OnboardedIndex | None = None,
) -> SourceView | None:
    key = source_key(config)
    taken = await session.scalar(
        select(ExternalSource.id).where(func.lower(ExternalSource.key) == key)
    )
    if taken is not None:
        return None
    match = (index or await employer_index(session)).match(config.company, config.website)
    reason = domain.block_reason(None, match)
    statement = (
        insert(ExternalSource)
        .values(
            key=key,
            config=config.model_dump(mode="json"),
            enabled=False,
            company_key=domain.company_key(config.company),
            website=config.website,
            blocked=reason is not None,
            blocked_by=reason,
        )
        .on_conflict_do_nothing(index_elements=[ExternalSource.key])
        .returning(ExternalSource)
    )
    source = await session.scalar(statement)
    if source is None:
        return None
    await record_change(session, user, source.id, "create_source")
    return source_view(source)


async def get_source(session: AsyncSession, source_id: UUID) -> SourceView | None:
    row = await session.get(ExternalSource, source_id)
    return source_view(row) if row else None


async def update_source_settings(
    session: AsyncSession,
    user: TenantContext,
    source_id: UUID,
    *,
    enabled: bool | None = None,
    publish_description: bool | None = None,
    employer_match: str | None = None,
) -> SourceView | None:
    source = await session.get(ExternalSource, source_id, with_for_update=True)
    if source is None:
        return None
    if enabled is not None and source.enabled != enabled:
        source.version += 1
    if enabled is not None:
        source.enabled = enabled
        await record_change(
            session, user, source.id, "enable_source" if enabled else "pause_source"
        )
    if enabled is False:
        await close_imported(session, source_id)
    if publish_description is not None:
        source.config = {**source.config, "publish_description": publish_description}
        await record_change(
            session,
            user,
            source.id,
            "publish_descriptions" if publish_description else "hide_descriptions",
        )
    if employer_match is not None:
        source.employer_match_override = None if employer_match == "auto" else employer_match
        await record_change(session, user, source.id, f"employer_match_{employer_match}")
        # Sessions here do not autoflush: the comparison below reads the row from the database.
        await session.flush()
        await refresh_employer_blocks(session, only=source_id)
    return source_view(source)


async def close_imported(session: AsyncSession, source_id: UUID) -> None:
    """Take a board's read listings down until a fresh inventory is read.

    Only what was *read* closes. A listing staff wrote under the source has no inventory
    to wait for: it returns with the source."""
    await session.execute(
        update(ExternalJob)
        .where(
            ExternalJob.source_id == source_id,
            ExternalJob.origin == "import",
            ExternalJob.active,
        )
        .values(active=False)
    )


async def refresh_employer_blocks(
    session: AsyncSession, *, only: UUID | None = None
) -> tuple[list[UUID], list[UUID]]:
    """Hold back every board of a company already on BharatPath with approved verification.

    Returns the boards newly blocked and newly released. A blocked board is not read and
    its listings close; a released one has nothing until the next read. Staff overrule
    the name comparison either way (`employer_match_override`)."""
    index = await employer_index(session)
    statement = select(
        ExternalSource.id,
        ExternalSource.config["company"].astext,
        ExternalSource.website,
        ExternalSource.employer_match_override,
        ExternalSource.blocked,
        ExternalSource.blocked_by,
    )
    if only is not None:
        statement = statement.where(ExternalSource.id == only)
    blocked: list[UUID] = []
    released: list[UUID] = []
    # One read for every board; only a board whose state must change is locked.
    for source_id, company, website, override, is_blocked, was_by in (
        await session.execute(statement)
    ).all():
        reason = domain.block_reason(override, index.match(company or "", website))
        if (reason is not None) == is_blocked:
            if reason is not None and reason != was_by:
                await session.execute(
                    update(ExternalSource)
                    .where(ExternalSource.id == source_id)
                    .values(blocked_by=reason)
                )
            continue
        source = await session.get(ExternalSource, source_id, with_for_update=True)
        if source is None:
            continue
        source.blocked = reason is not None
        source.blocked_by = reason
        source.version += 1
        if reason is not None:
            await close_imported(session, source_id)
            blocked.append(source_id)
            logger.info("external_source_blocked", source_id=str(source_id), reason=reason)
        else:
            released.append(source_id)
            logger.info("external_source_released", source_id=str(source_id))
    return blocked, released


async def reconcile_employers() -> list[UUID]:
    """The beat task's work: re-check every board. Returns the released, enabled boards."""
    async with tenant_session(None) as session:
        _, released = await refresh_employer_blocks(session)
        if not released:
            return []
        return list(
            await session.scalars(
                select(ExternalSource.id).where(
                    ExternalSource.id.in_(released), ExternalSource.enabled
                )
            )
        )


async def enabled_source_ids() -> list[UUID]:
    async with tenant_session(None) as session:
        return list(
            await session.scalars(
                select(ExternalSource.id).where(
                    ExternalSource.enabled, ExternalSource.blocked.is_(False)
                )
            )
        )


def ingest_error(exc: Exception) -> str:
    if isinstance(exc, IngestError):
        return str(exc)
    if isinstance(exc, httpx.HTTPStatusError):
        return f"Provider returned HTTP {exc.response.status_code}"
    if isinstance(exc, (TimeoutError, httpx.TimeoutException)):
        return "Provider did not respond before the timeout"
    if isinstance(exc, httpx.RequestError):
        return "Could not reach provider"
    return "Provider returned an unexpected response"


async def sync_source(source_id: UUID) -> None:
    started = datetime.now(UTC)
    async with tenant_session(None) as session:
        if not await repository.claim_sync(session, source_id):
            return
        source = await session.get(ExternalSource, source_id)
        if source is None or not source.enabled or source.blocked:
            return
        config = SourceInput.model_validate(source.config)
        version = source.version
        ctx = FetchContext(places=await all_places(session))
        run = ExternalJobRun(source_id=source_id, started_at=started, found=0, held=0, closed=0)
        try:
            imported = await fetch_jobs(config, ctx=ctx)
            snapshot = {job.external_id: job for job in imported}
            if len(snapshot) != len(imported):
                raise IngestError("Provider returned duplicate posting IDs")
        except (
            IngestError,
            httpx.HTTPError,
            ValueError,
            TypeError,
            KeyError,
            AttributeError,
            TimeoutError,
        ) as exc:
            run.error = ingest_error(exc)
            logger.warning("external_jobs_sync_failed", source_id=str(source_id), reason=run.error)
        else:
            await session.refresh(source, with_for_update=True)
            if not source.enabled or source.blocked or source.version != version:
                return
            run.found = len(snapshot)
            await repository.remember_places(session, ctx.learned)
            run.closed, run.held = await apply_snapshot(session, source_id, snapshot)
        run.skipped = ctx.skipped
        run.unmatched = [name for name, _ in ctx.unmatched.most_common(25)] or None
        run.finished_at = datetime.now(UTC)
        session.add(run)


def _requisition(job: ExternalJob) -> str:
    value = job.payload.get("requisition_id")
    return value.strip() if isinstance(value, str) else ""


def rekey_by_requisition(
    existing: dict[str, ExternalJob], snapshot: dict[str, ImportedJob]
) -> None:
    """Follow a posting whose ID changed but whose requisition did not.

    Workday's ID is its URL, which holds the city and the title: moving a job or fixing
    its title changes it. Without this the old row closes and a new one opens, so the
    link a candidate saved and the clicks counted on it are lost. Only an unambiguous
    pair is joined: one requisition on each side, no other row holding it."""
    arrivals = Counter(
        (p.requisition_id or "").strip() for k, p in snapshot.items() if k not in existing
    )
    leavers = {k: job for k, job in existing.items() if k not in snapshot and _requisition(job)}
    departures = Counter(_requisition(job) for job in leavers.values())
    for new_id, posting in snapshot.items():
        requisition = (posting.requisition_id or "").strip()
        if new_id in existing or not requisition:
            continue
        if arrivals[requisition] != 1 or departures[requisition] != 1:
            continue
        old_id, job = next((k, j) for k, j in leavers.items() if _requisition(j) == requisition)
        job.external_id = new_id
        existing[new_id] = existing.pop(old_id)


async def apply_snapshot(
    session: AsyncSession, source_id: UUID, snapshot: dict[str, ImportedJob]
) -> tuple[int, int]:
    company = (
        await session.scalar(
            select(ExternalSource.company_key).where(ExternalSource.id == source_id)
        )
    ) or ""
    rows = await session.scalars(
        select(ExternalJob).where(ExternalJob.source_id == source_id).with_for_update()
    )
    # Only what was read is reconciled with what the source lists. A listing staff wrote
    # is not in any inventory, so it is never closed by one.
    existing = {row.external_id: row for row in rows if row.origin == "import"}
    rekey_by_requisition(existing, snapshot)
    closed = 0
    held = 0
    verified = datetime.now(UTC)
    for external_id, posting in snapshot.items():
        job = existing.pop(external_id, None)
        if job is None:
            job = ExternalJob(source_id=source_id, external_id=external_id, origin="import")
            session.add(job)
        if job.deleted_at is not None:
            # Staff removed it. The source still lists it; it stays removed.
            continue
        if not job.admin_edited:
            digest = sha256(posting.model_dump_json().encode()).hexdigest()
            if job.content_hash != digest:
                if job.moderation == "approved":
                    job.moderation = None
                job.content_hash = digest
                job.title = posting.title
                job.location_search = " ".join(posting.locations)
                job.payload = posting.model_dump(mode="json")
                job.review_reason = posting.review_reason
                job.valid_through = posting.valid_through
            job.fingerprint = domain.fingerprint(company, posting.title, posting.locations)
            job.apply_key = domain.apply_key(posting.apply_url)
        job.rank = domain.source_rank("import")
        job.last_verified_at = verified
        job.active = True
        held += int(
            job.moderation == "hidden" or (bool(job.review_reason) and job.moderation != "approved")
        )
    for job in existing.values():
        if job.active and job.deleted_at is None:
            job.active = False
            closed += 1
    return closed, held


async def run_history(session: AsyncSession, source_id: UUID) -> list[RunView]:
    rows = await session.scalars(
        select(ExternalJobRun)
        .where(ExternalJobRun.source_id == source_id)
        .order_by(ExternalJobRun.started_at.desc())
        .limit(15)
    )
    return [RunView.model_validate(row) for row in rows]


async def needs_review(session: AsyncSession) -> list[ModerationItem]:
    rows = await session.scalars(
        select(ExternalJob)
        .join(ExternalSource, ExternalJob.source_id == ExternalSource.id)
        .where(
            ExternalJob.active,
            ExternalJob.deleted_at.is_(None),
            ExternalSource.blocked.is_(False),
            ExternalJob.review_reason.is_not(None),
            ExternalJob.moderation.is_(None),
        )
        .order_by(ExternalJob.last_verified_at.desc(), ExternalJob.id)
        .limit(50)
    )
    return [
        ModerationItem(
            id=row.id,
            title=row.title,
            description=row.payload["description"],
            source_url=row.payload["source_url"],
            review_reason=row.review_reason,
        )
        for row in rows
        if row.review_reason is not None
    ]


async def moderate(
    session: AsyncSession, user: TenantContext, job_id: UUID, approved: bool
) -> bool:
    row = await session.get(ExternalJob, job_id, with_for_update=True)
    if row is None or row.review_reason is None:
        return False
    row.moderation = "approved" if approved else "hidden"
    await record_change(session, user, job_id, row.moderation)
    return True


# -- staff: the listings of one source ----------------------------------------

STATUS_NOTES = {
    "held": "Waiting for a review (possible age or gender restriction)",
    "duplicate": "Another source lists the same job, so this one is not shown",
    "paused": "This source is paused",
    "closed": "No longer on the source's career site",
    "expired": "Past its closing date",
    "aged": f"Posted more than {domain.MAX_LISTING_AGE_MONTHS} months ago, so it is not shown",
    "hidden": "Hidden by a reviewer",
    "deleted": "Removed by staff",
}


def _to_admin_job(
    job: ExternalJob, state: str, twin: UUID | None, source: ExternalSource
) -> AdminJob:
    note = source.blocked_by if state == "blocked" else STATUS_NOTES.get(state)
    if state == "held" and job.review_reason:
        note = job.review_reason
    return AdminJob(
        id=job.id,
        external_id=job.external_id,
        title=job.title,
        locations=job.payload.get("locations", []),
        origin=job.origin,
        status=state,
        status_note=note,
        apply_url=job.payload.get("apply_url", ""),
        source_url=job.payload.get("source_url", ""),
        posted_at=job.payload.get("posted_at"),
        first_seen_at=job.first_seen_at,
        last_verified_at=job.last_verified_at,
        admin_edited=job.admin_edited,
        duplicate_of=twin,
        review_reason=job.review_reason,
    )


def _to_admin_detail(
    job: ExternalJob, state: str, twin: UUID | None, source: ExternalSource
) -> AdminJobDetail:
    base = _to_admin_job(job, state, twin, source).model_dump()
    payload = job.payload
    return AdminJobDetail(
        **base,
        description=payload.get("description", ""),
        work_mode=payload.get("work_mode"),
        employment_type=payload.get("employment_type"),
        department=payload.get("department"),
        experience_min_years=payload.get("experience_min_years"),
        experience_max_years=payload.get("experience_max_years"),
        valid_through=payload.get("valid_through"),
        compensation=payload.get("compensation"),
        skills=payload.get("skills", []),
    )


def _after(cursor: str | None) -> tuple[datetime, UUID] | None:
    if not cursor:
        return None
    data = decode_cursor(cursor)
    try:
        return datetime.fromisoformat(data["t"]), UUID(data["id"])
    except (KeyError, ValueError, TypeError) as exc:
        raise ValidationError(code="invalid_cursor") from exc


async def admin_jobs(
    session: AsyncSession,
    source_id: UUID,
    *,
    status: str,
    q: str,
    limit: int,
    cursor: str | None,
) -> AdminJobPage | None:
    source = await session.get(ExternalSource, source_id)
    if source is None:
        return None
    rows, total, counts = await repository.admin_rows(
        session, source_id, status=status, q=q, limit=limit + 1, after=_after(cursor)
    )
    page = rows[:limit]
    last = page[-1][0] if len(rows) > limit else None
    return AdminJobPage(
        items=[_to_admin_job(job, state, twin, source) for job, state, twin in page],
        total=total,
        counts=counts,
        next_cursor=(
            encode_cursor({"t": last.first_seen_at.isoformat(), "id": str(last.id)})
            if last
            else None
        ),
    )


async def admin_job(session: AsyncSession, source_id: UUID, job_id: UUID) -> AdminJobDetail | None:
    source = await session.get(ExternalSource, source_id)
    row = await repository.admin_row(session, source_id, job_id)
    if source is None or row is None:
        return None
    return _to_admin_detail(*row, source)


def _india_locations(labels: list[str], places: frozenset[str]) -> list[str]:
    """Every place a listing names must be in India. There is no list of cities: a place
    is accepted when it says so (`Pune, Maharashtra`) or has been seen in India."""
    for label in labels:
        if not domain.is_india_location(label, places=places):
            raise ValidationError(
                code="location_not_in_india",
                title="Listings are for jobs in India: add the state, for example 'Lucknow, "
                "Uttar Pradesh', or an Indian city already seen on the board",
                params={"location": label},
            )
    return list(dict.fromkeys(labels))


def _safe_link(url: str, field: str) -> str:
    link = https_url(url)
    if link is None or not domain.link_host_allowed(link):
        raise ValidationError(
            code="invalid_link",
            title="Use the company's own https link, not another job board or a link shortener",
            params={"field": field},
        )
    return link


def _screen(posting: dict[str, Any]) -> str | None:
    """The age and gender screen every listing passes, however it arrived."""
    text = f"{posting.get('title', '')}\n{posting.get('description', '')}"
    return "Possible age or gender restriction" if RESTRICTION.search(text) else None


async def _teach_staff_places(session: AsyncSession, locations: list[str]) -> None:
    await repository.remember_places(
        session,
        domain.learn_places(label for label in locations if domain.explicit_india_signal(label)),
        origin="staff",
    )


def _stamp(job: ExternalJob, posting: dict[str, Any], company: str) -> None:
    """Write a validated posting onto its row, with everything derived from it."""
    model = ImportedJob.model_validate(posting)
    job.title = model.title
    job.location_search = " ".join(model.locations)
    job.payload = model.model_dump(mode="json")
    job.content_hash = sha256(model.model_dump_json().encode()).hexdigest()
    job.valid_through = model.valid_through
    job.fingerprint = domain.fingerprint(company, model.title, model.locations)
    job.apply_key = domain.apply_key(model.apply_url)
    reason = _screen(job.payload)
    if reason != job.review_reason:
        job.review_reason = reason
        job.moderation = None


async def create_manual_job(
    session: AsyncSession, user: TenantContext, source_id: UUID, data: JobWrite
) -> AdminJobDetail | None:
    source = await session.get(ExternalSource, source_id)
    if source is None:
        return None
    locations = _india_locations(data.locations, await all_places(session))
    apply_url = _safe_link(data.apply_url, "apply_url")
    posting = ImportedJob(
        external_id=f"manual-{uuid4()}",
        source_url=_safe_link(data.source_url, "source_url") if data.source_url else apply_url,
        apply_url=apply_url,
        **data.model_dump(exclude={"apply_url", "source_url", "locations"}),
        locations=locations,
    ).model_dump(mode="json")
    job = ExternalJob(
        source_id=source_id,
        external_id=posting["external_id"],
        origin="manual",
        rank=domain.source_rank("manual"),
        admin_edited=True,
        active=True,
    )
    _stamp(job, posting, source.company_key)
    session.add(job)
    await session.flush()
    await _teach_staff_places(session, locations)
    await record_change(session, user, job.id, "create_job")
    return await admin_job(session, source_id, job.id)


REQUIRED_FIELDS = frozenset({"title", "locations", "apply_url"})


async def update_job(
    session: AsyncSession, user: TenantContext, source_id: UUID, job_id: UUID, patch: JobPatch
) -> AdminJobDetail | None:
    source = await session.get(ExternalSource, source_id)
    job = await repository.locked_job(session, source_id, job_id)
    if source is None or job is None or job.deleted_at is not None:
        return None
    changes = patch.model_dump(exclude_unset=True, mode="json")
    if not changes:
        raise ValidationError(code="nothing_to_update", title="Provide a field to change")
    if any(changes.get(name, "") is None for name in REQUIRED_FIELDS):
        raise ValidationError(code="required_field", title="Title, locations and link are required")
    posting = dict(job.payload)
    if "locations" in changes:
        changes["locations"] = _india_locations(changes["locations"], await all_places(session))
    for name in ("apply_url", "source_url"):
        if changes.get(name):
            changes[name] = _safe_link(changes[name], name)
    posting.update(changes)
    if (
        "source_url" not in changes and "apply_url" in changes and job.origin == "manual"
    ) or not posting.get("source_url"):
        # Not given for a link that moved, or cleared in the form: the page is the apply link.
        posting["source_url"] = posting["apply_url"]
    try:
        _stamp(job, posting, source.company_key)
    except ValueError as exc:
        raise ValidationError(code="invalid_listing", title=str(exc)[:200]) from exc
    job.admin_edited = True
    if "locations" in changes:
        await _teach_staff_places(session, posting["locations"])
    await record_change(session, user, job.id, "update_job")
    await session.flush()
    return await admin_job(session, source_id, job.id)


async def delete_job(
    session: AsyncSession, user: TenantContext, source_id: UUID, job_id: UUID
) -> bool:
    """Soft delete: clicks and saved links point at the row, and a deleted import must
    stay deleted when the source still lists it."""
    job = await repository.locked_job(session, source_id, job_id)
    if job is None:
        return False
    if job.deleted_at is None:
        job.deleted_at = datetime.now(UTC)
        await record_change(session, user, job.id, "delete_job")
    return True


async def restore_job(
    session: AsyncSession, user: TenantContext, source_id: UUID, job_id: UUID
) -> AdminJobDetail | None:
    job = await repository.locked_job(session, source_id, job_id)
    if job is None:
        return None
    if job.deleted_at is not None:
        job.deleted_at = None
        await record_change(session, user, job.id, "restore_job")
        await session.flush()
    return await admin_job(session, source_id, job.id)


# -- places in India ----------------------------------------------------------


async def list_places(session: AsyncSession, q: str, limit: int, cursor: str | None) -> PlacePage:
    rows = await repository.list_places(session, q, limit + 1, cursor)
    page = rows[:limit]
    return PlacePage(
        items=[PlaceView.model_validate(row) for row in page],
        total=await repository.count_places(session),
        next_cursor=page[-1].name_key if len(rows) > limit else None,
    )


async def add_place(session: AsyncSession, user: TenantContext, name: str) -> PlaceView:
    if not domain.looks_like_place(name):
        raise ValidationError(code="invalid_place", title="Enter the name of an Indian city")
    name = domain.clean_place(name)
    key = domain.place_key(name)
    await repository.remember_places(session, {key: name}, origin="staff")
    await record_change(session, user, uuid4(), "add_place")
    row = await session.get(ExternalPlace, key)
    assert row is not None
    return PlaceView.model_validate(row)


async def remove_place(session: AsyncSession, user: TenantContext, name_key: str) -> bool:
    removed = await repository.delete_place(session, name_key)
    if removed:
        await record_change(session, user, uuid4(), "remove_place")
    return removed


def job_summary(row: ExternalJob, source: ExternalSource) -> JobSummary:
    fields = {key: row.payload[key] for key in JobSummary.model_fields if key in row.payload}
    return JobSummary(
        id=row.id, company=source.config["company"], provider=source.config["provider"], **fields
    )


async def public_jobs(
    session: AsyncSession,
    limit: int,
    cursor: UUID | None,
    q: str,
    location: str,
    *,
    work_mode: str | None = None,
    skill: str = "",
    min_salary_minor: int | None = None,
) -> JobPage:
    rows = await repository.public_rows(
        session,
        limit + 1,
        cursor,
        q,
        location,
        work_mode=work_mode,
        skill=skill,
        min_salary_minor=min_salary_minor,
    )
    items = [job_summary(*row) for row in rows[:limit]]
    return JobPage(items=items, next_cursor=items[-1].id if len(rows) > limit else None)


class OrderedListings(NamedTuple):
    """A page of company listings in the feed's order, where each one sits, and whether more
    follow it."""

    items: list[JobSummary]
    positions: list[domain.Position]
    more: bool


async def ordered_public_jobs(
    session: AsyncSession,
    limit: int,
    sort: str,
    after: domain.Position | None,
    q: str,
    location: str,
    *,
    work_mode: str | None = None,
    skill: str = "",
    min_salary_minor: int | None = None,
) -> OrderedListings:
    """The candidate feed's read of company listings: newest first, or closing soonest first
    (`sort="deadline"`), continuing after `after`."""
    rows = await repository.ordered_rows(
        session,
        limit + 1,
        sort,
        after,
        q,
        location,
        work_mode=work_mode,
        skill=skill,
        min_salary_minor=min_salary_minor,
    )
    page = rows[:limit]
    return OrderedListings(
        items=[job_summary(job, source) for job, source, _ in page],
        positions=[position for _, _, position in page],
        more=len(rows) > limit,
    )


async def count_public_jobs(
    session: AsyncSession,
    q: str = "",
    location: str = "",
    *,
    work_mode: str | None = None,
    skill: str = "",
    min_salary_minor: int | None = None,
) -> int:
    return await repository.count_public(
        session,
        q,
        location,
        work_mode=work_mode,
        skill=skill,
        min_salary_minor=min_salary_minor,
    )


async def public_job(session: AsyncSession, job_id: UUID) -> JobDetail | None:
    rows = await repository.public_rows(session, 1, job_id=job_id)
    if not rows:
        return None
    job, source = rows[0]
    return JobDetail(
        **job_summary(job, source).model_dump(),
        source_url=job.payload["source_url"],
        apply_url=job.payload["apply_url"],
        description=job.payload["description"] if source.config["publish_description"] else "",
        source_updated_at=job.payload.get("source_updated_at"),
        last_verified_at=job.last_verified_at,
    )


async def _first_click_today(job_id: UUID, address: str) -> bool:
    """Whether this address is still to be counted for this listing today, so
    one phone counts once however often it taps (2026-12-24). What is kept is a
    digest, for a day: neither it nor the count says who clicked."""
    digest = sha256(f"{click_day()}:{job_id}:{address}".encode()).hexdigest()
    try:
        return bool(await get_redis().set(f"external-click:{digest}", 1, nx=True, ex=86_400))
    except Exception:
        # Only a statistic: better counted twice than lost with Redis.
        logger.warning("external_click_counted_unchecked")
        return True


async def record_apply_click(
    session: AsyncSession, job_id: UUID, surface: ClickSurface, *, address: str | None
) -> bool:
    """False when the listing is not shown. A repeat is True and adds nothing:
    whoever clicked is on their way to the company's site either way."""
    if not await repository.public_rows(session, 1, job_id=job_id):
        return False
    if address and not await _first_click_today(job_id, address):
        return True
    statement = (
        insert(ExternalJobClick)
        .values(job_id=job_id, day=click_day(), surface=surface, clicks=1)
        .on_conflict_do_update(
            index_elements=[
                ExternalJobClick.job_id,
                ExternalJobClick.day,
                ExternalJobClick.surface,
            ],
            set_={"clicks": ExternalJobClick.clicks + 1},
        )
    )
    await session.execute(statement)
    return True
