"""jobs - business rules and transaction boundaries

Composer, validation, publish gate, lifecycle.

Services own the transaction. They never touch `Request`, and anything that
reveals private data writes its audit row on the same session before the
transaction closes.

**Invariant 8 -- no job is published before KYB approval -- is held twice.**
Here, where the error can say what to do about it, and in the database trigger,
where nothing can route around it. The service check is for the message; the
trigger is for the guarantee. If the two ever disagree the trigger wins, and
its error is translated into the same `kyb_required` a client already handles.

**The subscription gate is the router's, not this file's.** Employers get the
portal on signup and can do nothing in it until they pay (R15); every employer
route here carries `require_active_subscription`, a second, independent gate
with its own error code.

**The candidate board** is the second half of this file. It reads
every employer's published jobs, which no tenant binding can express, so it
binds the candidate's own identity instead; see `set_transaction_user` and the
candidate policies in the baseline migration.
"""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from typing import Any, Final, NamedTuple

from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.content_safety import unsafe_content
from app.core.db import set_transaction_tenant, set_transaction_user
from app.core.errors import (
    AppError,
    ConflictError,
    KybRequiredError,
    NotFoundError,
    PermissionDeniedError,
    ValidationError,
)
from app.core.listing import SortOrder, ordering
from app.core.logging import get_logger
from app.core.outbox import emit
from app.core.pagination import (
    IST,
    Page,
    clamp_limit,
    decode_cursor,
    encode_cursor,
    ist_day_range,
)
from app.core.ratelimit import STATIC_POLICIES, hit
from app.core.tenant import TenantContext
from app.modules.ai_interviews import offer as ai_interview_offer
from app.modules.discovery import service as discovery_service
from app.modules.employer import service as employer_service
from app.modules.jobs import engine, ranking, repository
from app.modules.jobs.availability import availability_days
from app.modules.jobs.details import (
    candidate_screening,
    check_against_columns,
    for_candidate,
    parse_stored,
    save_problem,
    with_new_question_ids,
)
from app.modules.jobs.domain import (
    DEFAULT_MATCH_WEIGHTS,
    OWN_JOBS,
    RECOMMENDATIONS_DEFAULT,
    RECOMMENDATIONS_MAX,
    JobFacts,
    MatchTerms,
    MatchWeights,
    MatchWeightsError,
    apply_rank,
    coarse_count,
    education_level_of,
    eligibility,
    eligibility_rank,
    feed_sort_key,
    is_editable,
    match_weights_document,
    match_weights_from_config,
    meets_experience,
    refuse_transition,
    rerank_board_score,
    score_job,
)
from app.modules.jobs.events import MODULE
from app.modules.jobs.schemas import (
    ApplicationStageCounts,
    BoardJobDetail,
    BoardJobSummary,
    CreateJobRequest,
    EmployerJobSort,
    JobDetailResponse,
    JobListItem,
    JobResponse,
    JobSort,
    PartialJobRequest,
    PublicJobSummary,
    RecommendedJob,
    RecommendedJobs,
    SavedJob,
    SavedJobState,
    UpdateJobRequest,
)
from app.modules.profile_images import service as profile_images_service
from app.modules.scoring import service as scoring_service
from app.settings import get_settings

logger = get_logger(__name__)

#: Threshold previews per organisation per hour. Enough for someone composing
#: several jobs and trying thresholds; far too few to binary-search a score.
#: The number lives in `app.core.ratelimit.STATIC_POLICIES`, beside
#: every other limit, so it can be held as one of the two tightest.
THRESHOLD_PREVIEWS_PER_HOUR: Final = STATIC_POLICIES["jobs.threshold_preview"].limit

#: How many of the newest matching jobs are ranked. Generous beside the
#: section's length, and what bounds the work one request costs.
RECOMMENDATION_POOL: Final = 300
#: How many recent applications "similar to what you applied for" learns from.
RECENT_APPLICATIONS: Final = 20
#: A withdrawal says "not for me", so it is not a reason to show more of the
#: same. Every other outcome, rejection included, still says what they want.
NOT_A_PREFERENCE: Final = ("WITHDRAWN",)


class JobNotFoundError(NotFoundError):
    code = "job_not_found"
    title = "Job not found"


class JobTransitionError(ConflictError):
    code = "job_invalid_transition"
    title = "That change is not allowed for this job"


class JobNotEditableError(ConflictError):
    """A live or closed job. Pause it first, which takes it off the board
    while it changes."""

    code = "job_not_editable"
    title = "Pause the job before editing it"


class SalaryRangeError(ValidationError):
    code = "job_salary_range_invalid"
    title = "Salary maximum is below the minimum"


class JobContentError(ValidationError):
    code = "job_content_refused"
    title = "Remove abusive, unsafe or deceptive content before publishing"


def _check_content(title: str, description: str | None, details: Any) -> None:
    if unsafe_content(title) or unsafe_content(description or "") or unsafe_content(str(details)):
        raise JobContentError()


class JobDetailsError(ValidationError):
    code = "job_details_invalid"
    title = "The job's details do not agree with its requirements"


async def _bind(session: AsyncSession, ctx: TenantContext) -> uuid.UUID:
    if ctx.tenant_id is None:
        raise PermissionDeniedError()
    await set_transaction_tenant(session, ctx.tenant_id)
    return ctx.tenant_id


async def _load(
    session: AsyncSession, ctx: TenantContext, job_id: uuid.UUID, *, lock: bool = False
) -> Any:
    tenant_id = await _bind(session, ctx)
    job = await repository.get_job(session, tenant_id=tenant_id, job_id=job_id, lock=lock)
    if job is None:
        # Another organisation's job reads as absent: 404, never 403.
        raise JobNotFoundError()
    return job


async def job_insights(
    session: AsyncSession, *, ctx: TenantContext, job_id: uuid.UUID
) -> dict[str, int | float | None]:
    return await repository.job_insights(
        session, tenant_id=await _bind(session, ctx), job_id=job_id
    )


def _record(job: Any, fields: list[str]) -> None:
    if fields:
        entry = {"at": datetime.now(UTC).isoformat(), "fields": sorted(fields)}
        job.editor_state = {**job.editor_state, "history": [entry, *job.history][:100]}


async def _editor(
    session: AsyncSession, ctx: TenantContext, job: Any, partial: PartialJobRequest | None
) -> None:
    from app.modules.support import service as support

    posting = parse_stored(job.details).posting
    if posting and posting.client_company:
        employer = await employer_service.get_organisation(session, ctx=ctx)
        if employer.employer_type != "STAFFING_AGENCY":
            raise JobDetailsError(params={"reason": "Only staffing agencies may name a client."})
    state = {
        **job.editor_state,
        "incomplete": partial is not None,
        "missing_pay": partial.missing_pay if partial else [],
    }
    if posting and posting.candidate_fee and not state.get("review"):
        ticket = await support.start_thread(
            session,
            user_id=ctx.user_id,
            topic="OTHER",
            subject="Job fee declaration for review",
            body=(
                "Publication blocked. The employer declared a fee or deposit for "
                f"{job.title}. Job {job.id}, organisation {job.tenant_id}. "
                "Please review with the employer."
            ),
        )
        state["review"] = str(ticket.id)
    job.editor_state = state
    await session.flush()


async def create_job(
    session: AsyncSession, *, ctx: TenantContext, payload: CreateJobRequest
) -> Any:
    """A draft. Creating one needs no verification; publishing it does."""
    tenant_id = await _bind(session, ctx)
    partial = payload if isinstance(payload, PartialJobRequest) else None
    fields = payload.model_dump(exclude={"partial", "missing_pay"})
    low, high = payload.salary_min_minor, payload.salary_max_minor
    if problem := save_problem(payload.details, fields, low=low, high=high, draft=bool(partial)):
        raise JobDetailsError(params={"reason": problem})
    # Stored as JSON, so dates become ISO strings and the document reads back
    # through `JobDetails` exactly as it was validated.
    fields["details"] = with_new_question_ids(payload.details).model_dump(mode="json")
    job = await repository.create_job(session, tenant_id=tenant_id, fields=fields)
    _record(job, ["Created draft"])
    await _editor(session, ctx, job, partial)
    await emit(
        session,
        event_type=f"{MODULE}.job_created",
        aggregate_type="job",
        aggregate_id=job.id,
        payload={"tenant_id": str(tenant_id)},
    )
    return job


async def list_jobs(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    statuses: list[str] | None,
    query: str | None = None,
    work_mode: str | None = None,
    skill: str | None = None,
    created_from: date | None = None,
    created_to: date | None = None,
    location: str | None = None,
    has_applicants: bool | None = None,
    sort: EmployerJobSort = "created",
    order: SortOrder | None = None,
    cursor: str | None = None,
    limit: int | None = None,
) -> Page[JobListItem]:
    """The organisation's jobs, newest first unless `sort` says otherwise,
    each with its pipeline counts. Filters combine (AND); the dates are IST
    days, both ends inclusive.

    The counts are a second aggregate over the page, not a query per job. An
    employer's list is the screen every other employer screen is reached
    from, and it is the one place where reading the pipeline per row would
    turn one request into one per job.
    """
    tenant_id = await _bind(session, ctx)
    start, end = ist_day_range(created_from, created_to)
    page_size = clamp_limit(limit)
    ordered = ordering(repository.EMPLOYER_JOB_SORTS, sort=sort, order=order, cursor=cursor)
    rows = await repository.list_jobs(
        session,
        tenant_id=tenant_id,
        statuses=statuses,
        query=query.strip() or None if query is not None else None,
        work_mode=work_mode,
        skill=skill.strip() or None if skill is not None else None,
        created_from=start,
        created_before=end,
        location=location.strip() or None if location is not None else None,
        has_applicants=has_applicants,
        order=ordered,
        limit=page_size + 1,
    )
    page, more = rows[:page_size], len(rows) > page_size
    jobs = [row["Job"] for row in page]
    counts = await repository.stage_counts(
        session, tenant_id=tenant_id, job_ids=[job.id for job in jobs]
    )
    ai_interviews = await ai_interview_offer.labels(session, job_ids=[job.id for job in jobs])
    return Page[JobListItem](
        items=[
            JobListItem(
                **{
                    **JobResponse.model_validate(job).model_dump(),
                    "ai_interview": ai_interviews.get(job.id),
                },
                application_counts=ApplicationStageCounts(
                    total=sum(counts[job.id].values()), by_stage=counts[job.id]
                ),
            )
            for job in jobs
        ],
        next_cursor=ordered.next_cursor(page, page_size) if more else None,
    )


async def job_locations(session: AsyncSession, *, ctx: TenantContext) -> list[str]:
    tenant_id = await _bind(session, ctx)
    return await repository.employer_job_locations(session, tenant_id=tenant_id)


async def get_job(session: AsyncSession, *, ctx: TenantContext, job_id: uuid.UUID) -> Any:
    return await _load(session, ctx, job_id)


async def get_job_detail(
    session: AsyncSession, *, ctx: TenantContext, job_id: uuid.UUID
) -> JobDetailResponse:
    """One job with its insights and where its applications stand now."""
    job = await _load(session, ctx, job_id)
    tenant_id = await _bind(session, ctx)
    counts = await repository.stage_counts(session, tenant_id=tenant_id, job_ids=[job_id])
    response = JobResponse.model_validate(job)
    response.insights = await job_insights(session, ctx=ctx, job_id=job_id)
    labels = await ai_interview_offer.labels(session, job_ids=[job_id])
    response = response.model_copy(update={"ai_interview": labels.get(job_id)})
    return JobDetailResponse(
        **response.model_dump(),
        application_counts=ApplicationStageCounts(
            total=sum(counts[job_id].values()), by_stage=counts[job_id]
        ),
    )


async def status_counts(session: AsyncSession, *, ctx: TenantContext) -> dict[str, int]:
    """The organisation's jobs counted by state, for the employer dashboard."""
    tenant_id = await _bind(session, ctx)
    return await repository.status_counts(session, tenant_id=tenant_id)


async def published_except(
    session: AsyncSession, *, ctx: TenantContext, job_ids: list[uuid.UUID], limit: int
) -> tuple[int, list[tuple[uuid.UUID, str, datetime]]]:
    """The organisation's published jobs outside `job_ids`, for the dashboard's
    "no applicants yet" list."""
    tenant_id = await _bind(session, ctx)
    return await repository.published_except(
        session, tenant_id=tenant_id, job_ids=job_ids, limit=limit
    )


async def titles(
    session: AsyncSession, *, ctx: TenantContext, job_ids: list[uuid.UUID]
) -> dict[uuid.UUID, tuple[str, str]]:
    """`job id -> (title, status)` for the organisation's own jobs among `job_ids`."""
    tenant_id = await _bind(session, ctx)
    return await repository.titles(session, tenant_id=tenant_id, job_ids=job_ids)


async def labels(
    session: AsyncSession, *, ctx: TenantContext, job_ids: list[uuid.UUID]
) -> dict[uuid.UUID, tuple[str, str | None]]:
    """`job id -> (title, location)` for the organisation's own jobs among
    `job_ids`, for the pipeline list's cards."""
    tenant_id = await _bind(session, ctx)
    return await repository.labels(session, tenant_id=tenant_id, job_ids=job_ids)


async def update_job(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    job_id: uuid.UUID,
    payload: UpdateJobRequest | PartialJobRequest,
) -> Any:
    job = await _load(session, ctx, job_id, lock=True)
    if not is_editable(job.status):
        raise JobNotEditableError(params={"status": job.status})

    partial = payload if isinstance(payload, PartialJobRequest) else None
    if partial and job.status != "DRAFT":
        raise JobNotEditableError(params={"status": job.status})
    changes = payload.model_dump(exclude_unset=True, exclude={"partial", "missing_pay"})
    if job.incomplete and not partial:
        # Incomplete forms must pass the full create schema to unlock publishing.
        if (
            not {"title", "description", "salary_min_minor", "salary_max_minor", "details"}
            <= changes.keys()
        ):
            raise JobDetailsError(params={"reason": "Complete the draft before publishing."})
        from pydantic import ValidationError as SchemaError

        try:
            CreateJobRequest.model_validate(changes)
        except SchemaError as exc:
            raise JobDetailsError(params={"reason": "Complete the required job fields."}) from exc

    low = changes.get("salary_min_minor", job.salary_min_minor)
    high = changes.get("salary_max_minor", job.salary_max_minor)
    if high < low:
        # Checked against the merged values: an edit that sends only a new
        # minimum can still invert a range the database would then refuse.
        raise SalaryRangeError(params={"salary_min_minor": low, "salary_max_minor": high})

    if payload.details is not None:
        changes["details"] = with_new_question_ids(payload.details).model_dump(mode="json")
    # The document and the columns beside it are checked together on the
    # merged values: an edit may change the required skills without resending
    # the details that name one of them as primary.
    merged = parse_stored(changes.get("details", job.details))
    problem = save_problem(
        merged, changes, low=low, high=high, draft=bool(partial)
    ) or check_against_columns(
        merged,
        skills=changes.get("skills", job.skills),
        experience_min_months=changes.get("experience_min_months", job.experience_min_months),
    )
    if problem:
        raise JobDetailsError(params={"reason": problem})

    if job.published_at:
        _check_content(
            changes.get("title", job.title),
            changes.get("description", job.description),
            changes.get("details", job.details),
        )
    before = parse_stored(job.details)
    after = parse_stored(changes.get("details", job.details))
    if before.posting and not after.posting:
        raise JobDetailsError(params={"reason": "Retain the job posting fields when editing."})
    if job.published_at:
        from difflib import SequenceMatcher

        new_title = changes.get("title", job.title)
        original = job.editor_state.get("title", job.title)
        if (
            (before.basics.category and before.basics.category != after.basics.category)
            or SequenceMatcher(None, original.casefold(), new_title.casefold()).ratio() < 0.65
            or (
                before.posting
                and before.posting.client_company
                != (after.posting.client_company if after.posting else "")
            )
        ):
            raise JobDetailsError(
                params={"reason": "Duplicate the job to change its role, category or client."}
            )
    changed = [k for k, v in changes.items() if k != "details" and getattr(job, k) != v]
    changed.extend(k for k in type(before).model_fields if getattr(before, k) != getattr(after, k))
    _record(job, changed)
    await repository.apply_changes(session, job=job, changes=changes)
    await _editor(session, ctx, job, partial)
    return job


async def _move(session: AsyncSession, ctx: TenantContext, job_id: uuid.UUID, target: str) -> Any:
    job = await _load(session, ctx, job_id, lock=True)
    if refuse_transition(job.status, target) is not None:
        raise JobTransitionError(params={"from": job.status, "to": target})
    _record(job, [target.title()])
    return job


async def publish_job(session: AsyncSession, *, ctx: TenantContext, job_id: uuid.UUID) -> Any:
    """Put a job on the board. **Invariant 8.**

    Re-publishing a paused job re-checks verification: an employer whose KYB
    was revoked while the job was paused must not be able to bring it back.
    """
    job = await _move(session, ctx, job_id, "PUBLISHED")
    _check_content(job.title, job.description, job.details)

    stored = parse_stored(job.details)
    if job.incomplete:
        raise JobDetailsError(params={"reason": "Finish the draft before publishing."})
    if stored.posting:
        from app.modules.jobs.details import publication_problem

        if stored.posting.experience == "EXPERIENCED" and not job.experience_min_months:
            raise JobDetailsError(params={"reason": "Set the minimum experience."})
        if stored.posting.experience == "FRESHER" and (
            job.experience_min_months or stored.compensation.experience_max_months
        ):
            raise JobDetailsError(params={"reason": "Freshers only requires zero experience."})
        problem = publication_problem(
            stored, job.work_mode, job.salary_min_minor, job.salary_max_minor, datetime.now(IST)
        )
        if problem:
            raise JobDetailsError(params={"reason": problem})
    if "title" not in job.editor_state:
        job.editor_state = {**job.editor_state, "title": job.title}
    kyb_status = await employer_service.kyb_status(session, ctx=ctx)
    if kyb_status != "APPROVED":
        raise KybRequiredError(params={"kyb_status": kyb_status})

    try:
        await repository.set_status(
            session,
            job=job,
            status="PUBLISHED",
            published_at=job.published_at or datetime.now(UTC),
        )
    except DBAPIError as exc:
        # The trigger disagreed with the check above -- a status changed
        # between the read and the write. The database is the authority, and
        # the client gets the same error it would have had a moment earlier.
        if "KYB_REQUIRED" in str(exc):
            raise KybRequiredError(params={"kyb_status": "unverified"}) from exc
        raise

    await emit(
        session,
        event_type=f"{MODULE}.job_published",
        aggregate_type="job",
        aggregate_id=job.id,
        payload={"tenant_id": str(job.tenant_id)},
    )
    logger.info("job_published", job_id=str(job.id))
    return job


async def pause_job(session: AsyncSession, *, ctx: TenantContext, job_id: uuid.UUID) -> Any:
    job = await _move(session, ctx, job_id, "PAUSED")
    await repository.set_status(session, job=job, status="PAUSED")
    await emit(
        session,
        event_type=f"{MODULE}.job_paused",
        aggregate_type="job",
        aggregate_id=job.id,
        payload={"tenant_id": str(job.tenant_id)},
    )
    return job


async def close_job(session: AsyncSession, *, ctx: TenantContext, job_id: uuid.UUID) -> Any:
    """Terminal. A job that reopens is a new job."""
    job = await _move(session, ctx, job_id, "CLOSED")
    await repository.set_status(session, job=job, status="CLOSED", closed_at=datetime.now(UTC))
    await emit(
        session,
        event_type=f"{MODULE}.job_closed",
        aggregate_type="job",
        aggregate_id=job.id,
        payload={"tenant_id": str(job.tenant_id)},
    )
    return job


async def threshold_preview(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    min_score: int,
    skill: str | None = None,
    months: int | None = None,
) -> dict[str, Any]:
    """How many visible candidates clear a threshold -- coarsely, and rarely.

    Rate-limited per organisation, not per user: a team of recruiters sharing
    one limit is the point, because the risk is the organisation learning a
    score, not one person asking too often.
    """
    tenant_id = await _bind(session, ctx)
    await hit(
        bucket="jobs:threshold_preview",
        subject=str(tenant_id),
        limit=THRESHOLD_PREVIEWS_PER_HOUR,
        window_seconds=3600,
    )
    count = await discovery_service.count_visible_at_or_above(
        session, min_score=min_score, skill=skill, months=months
    )
    approximate, fewer = coarse_count(count)
    return {"min_score": min_score, "approximate_count": approximate, "fewer_than_ten": fewer}


# ---------------------------------------------------------------------------
# The candidate board
# ---------------------------------------------------------------------------
async def bind_candidate(session: AsyncSession, ctx: TenantContext) -> uuid.UUID:
    """Bind `app.user_id` for a candidate's transaction, and refuse anyone else.

    Public because `applications` binds the same identity before reading its
    own table, and one definition of "this is a candidate transaction" is
    better than two.
    """
    if ctx.tenant_id is not None or ctx.role != "CANDIDATE":
        raise PermissionDeniedError()
    await set_transaction_user(session, ctx.user_id)
    return ctx.user_id


async def current_score(session: AsyncSession, *, user_id: uuid.UUID) -> int | None:
    """The candidate's stored score, the only value eligibility is judged on.

    `raw_value`, not a display value: the scale's CHECK keeps it within
    700-990, so the two agree today, and if a display rule ever diverged the
    decision should follow what was computed rather than what was drawn.
    """
    row = await scoring_service.get_latest(session, user_id=user_id)
    return None if row is None else int(row.raw_value)


def _cursor_of(job: Any) -> str:
    return encode_cursor({"p": job.published_at.isoformat(), "i": str(job.id)})


def _after(cursor: str | None) -> tuple[datetime, uuid.UUID] | None:
    if cursor is None:
        return None
    payload = decode_cursor(cursor)
    try:
        return datetime.fromisoformat(str(payload["p"])), uuid.UUID(str(payload["i"]))
    except (KeyError, ValueError) as exc:
        raise ValidationError(code="invalid_cursor") from exc


def candidate_experience_months(career: dict[str, Any] | None) -> int | None:
    """Months on the profile. A fresher is 0. Unknown experience does not block.

    A saved profile writes every field, so "never stated" is a blank work
    status with zeros, not missing keys (2026-12-16).
    """
    if not isinstance(career, dict):
        return None
    raw_details = career.get("details")
    details: dict[str, Any] = raw_details if isinstance(raw_details, dict) else {}
    status = str(details.get("work_status") or "").upper()
    years = details.get("experience_years")
    months = details.get("experience_months")
    if status == "FRESHER":
        return 0
    year_count = max(0, int(years)) if isinstance(years, (int, float)) else 0
    month_count = max(0, int(months)) if isinstance(months, (int, float)) else 0
    total = year_count * 12 + month_count
    return total if status == "EXPERIENCED" or total else None


def _experience_met(job: Any, have_months: int | None) -> bool:
    """`domain.meets_experience` for one job row."""
    return meets_experience(
        have_months=have_months,
        minimum_months=job.experience_min_months,
        freshers_only=((job.details or {}).get("posting") or {}).get("experience") == "FRESHER",
    )


def _summary(
    job: Any,
    *,
    employer_name: str | None,
    score: int | None,
    logos: dict[uuid.UUID, str],
    ai_interviews: dict[uuid.UUID, str],
    saved: set[uuid.UUID] | frozenset[uuid.UUID] = frozenset(),
    experience_months: int | None = None,
    terms: MatchTerms | None = None,
) -> dict[str, Any]:
    stored = parse_stored(job.details)
    now = datetime.now(IST)
    dates = stored.posting.active_dates(now.date(), now.strftime("%H:%M")) if stored.posting else []
    found = score_job(terms, job_facts(job)) if terms else None
    return {
        "id": job.id,
        "title": job.title,
        "walk_in_date": dates[0] if dates else None,
        "pay_kind": stored.compensation.salary_type,
        "pay_period": stored.compensation.period,
        "match_band": (
            "High" if found.relevance >= 75 else "Medium" if found.relevance >= 50 else "Low"
        )
        if found
        else None,
        "employer_name": employer_name,
        "employer_logo_url": logos.get(job.tenant_id),
        "skills": list(job.skills),
        "location": job.location,
        "work_mode": job.work_mode,
        "experience_min_months": job.experience_min_months,
        "salary_min_minor": job.salary_min_minor,
        "salary_max_minor": job.salary_max_minor,
        "salary_disclosed": stored.compensation.disclosed,
        "deadline": stored.application.deadline,
        # A saved job that closed keeps its stamp; one never published has
        # none, and its creation time stands in.
        "published_at": job.published_at or job.created_at,
        "eligibility": eligibility(min_score=job.min_score, score=score),
        "experience_met": _experience_met(job, experience_months),
        "saved": job.id in saved,
        "ai_interview": ai_interviews.get(job.id),
    }


def _rank_offset(cursor: str | None) -> int | None:
    if not cursor or not cursor.startswith("rank:"):
        return None
    try:
        offset = int(cursor.split(":", 1)[1])
        return offset if offset >= 0 else None
    except ValueError:
        return None


def _profile_terms_from_career(
    city: str | None, career: dict[str, Any], state_code: str | None = None
) -> MatchTerms | None:
    """Build MatchTerms from `candidate_profiles.career` (details + preferences)."""
    raw_details = career.get("details")
    raw_prefs = career.get("preferences")
    details: dict[str, Any] = raw_details if isinstance(raw_details, dict) else {}
    prefs: dict[str, Any] = raw_prefs if isinstance(raw_prefs, dict) else {}
    if not details and not prefs:
        return None

    work_status = str(details.get("work_status") or "").upper()
    exp_years = int(details.get("experience_years") or 0)
    exp_months = int(details.get("experience_months") or 0)
    if work_status == "FRESHER":
        experience: int | None = 0
    elif work_status == "EXPERIENCED" or exp_years or exp_months:
        experience = exp_years * 12 + exp_months
    else:
        experience = None

    pref_salary = details.get("preferred_salary")
    pref_currency = str(details.get("preferred_salary_currency") or "INR").upper()
    preferred_annual_minor = (
        int(pref_salary) * 100
        if isinstance(pref_salary, (int, float)) and pref_salary > 0 and pref_currency == "INR"
        else None
    )

    skills = [str(s) for s in (details.get("key_skills") or []) if isinstance(s, str)]
    titles = [
        *[str(r) for r in (prefs.get("preferred_roles") or []) if isinstance(r, str)],
        *[
            str(details.get(k))
            for k in ("job_role", "job_title", "role_category")
            if isinstance(details.get(k), str) and details.get(k)
        ],
    ]
    locations = [
        *[str(p) for p in (details.get("preferred_locations") or []) if isinstance(p, str)],
        *[str(p) for p in (prefs.get("preferred_locations") or []) if isinstance(p, str)],
        str(details.get("current_city") or city or ""),
    ]
    industries = [
        *[str(i) for i in (prefs.get("preferred_industries") or []) if isinstance(i, str)],
        *(
            [str(details["industry"])]
            if isinstance(details.get("industry"), str) and details.get("industry")
            else []
        ),
    ]
    work_modes = [str(m) for m in (prefs.get("work_modes") or []) if isinstance(m, str)]
    job_types = [str(t) for t in (prefs.get("job_types") or []) if isinstance(t, str)]
    open_to_relocation = bool(prefs.get("open_to_relocation", False))

    terms = MatchTerms.build(
        skills=skills,
        titles=titles,
        locations=locations,
        experience_months=experience,
        preferred_annual_salary_minor=preferred_annual_minor,
        industries=industries,
        fresher=work_status == "FRESHER",
        work_modes=work_modes,
        job_types=job_types,
        education_level=education_level_of(str(details.get("highest_qualification") or "")),
        qualifications=[
            str(details.get(k) or "") for k in ("course", "specialization", "highest_qualification")
        ],
        commute_origin=tuple(prefs["commute_origin"]) if prefs.get("commute_origin") else None,
        open_to_relocation=open_to_relocation,
        state_code=state_code,
        relocation=prefs.get("relocation", ""),
        shifts=[s for s in (prefs.get("shifts") or []) if isinstance(s, str)],
        travel=prefs.get("travel", ""),
        available_days=availability_days(
            prefs.get("available_from"), details.get("notice_period", "")
        ),
    )
    return None if terms.is_empty else terms


async def _applied_terms_for_candidate(
    session: AsyncSession, *, candidate_id: uuid.UUID
) -> tuple[MatchTerms | None, int]:
    """Build behavioral MatchTerms from the candidate's recent non-withdrawn applications."""
    job_ids = await repository.recently_applied_job_ids(
        session,
        candidate_id=candidate_id,
        exclude_stages=NOT_A_PREFERENCE,
        limit=RECENT_APPLICATIONS,
    )
    if not job_ids:
        return None, 0
    by_id = {job.id: job for job in await repository.jobs_by_id(session, job_ids=job_ids)}
    applied = [by_id[job_id] for job_id in job_ids if job_id in by_id]
    if not applied:
        return None, 0
    facts_list = [job_facts(job) for job in applied]
    terms = MatchTerms.build(
        skills=[skill for job in applied for skill in (job.skills or [])],
        titles=[job.title for job in applied],
        locations=[job.location for job in applied if job.location],
        work_modes=[f.work_mode for f in facts_list if f.work_mode],
        industries=[f.industry for f in facts_list if f.industry],
        job_types=[f.job_type for f in facts_list if f.job_type],
    )
    return (None if terms.is_empty else terms), len(applied)


async def search_board(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    query: str | None = None,
    location: str | None = None,
    work_mode: str | None = None,
    skill: str | None = None,
    min_salary_minor: int | None = None,
    eligible_only: bool = False,
    cursor: str | None = None,
    limit: int | None = None,
    exclude_applied: bool = False,
    sort: JobSort = "relevant",
) -> Page[BoardJobSummary]:
    """Published jobs from every employer, re-ranked by the candidate's profile,
    Job Preferences, and recently applied jobs, with eligibility against the stored score.

    Hard filters (query, location, work_mode, skill, min_salary_minor, eligible_only)
    narrow the candidate pool first; the matching jobs are then grouped by
    `domain.eligibility_rank` -- jobs the candidate can apply to first -- and
    ordered within each group by `domain.rerank_board_score` (Preferences +
    Applied Behavior + Recency). With no profile or applications to match,
    the score is the recency bonus alone, so a group is newest first.

    A first page is always ranked (2026-11-30), so the eligible-first order
    holds for everyone; a keyset cursor from an older client still pages
    newest-first.

    `sort` `newest` or `deadline` (2026-12-15) is the candidate's own choice of order, so it
    is exactly that order -- no eligibility grouping, no ranking -- over the same pool of up
    to `RECOMMENDATION_POOL` jobs, paged by offset like a ranked list. Each card still says
    whether the candidate can apply.
    """
    if get_settings().job_ranking_v2:
        start = _rank_offset(cursor) or 0
        if cursor and _rank_offset(cursor) is None:
            from app.core.errors import ValidationError

            raise ValidationError(code="invalid_cursor")
        size = clamp_limit(limit)
        q = (query or "").strip()
        mode = "search" if q else "feed"
        ranked, _ = await engine.collect(
            session,
            ctx,
            mode=mode,
            query=q,
            location=location,
            work_mode=work_mode,
            skill=skill,
            salary=min_salary_minor,
            eligible=eligible_only,
            exclude=exclude_applied,
            sort=sort,
        )
        return Page[BoardJobSummary](
            items=await engine.present(
                session,
                ctx,
                ranked[start : start + size],
                mode if sort == "relevant" else sort,
                start,
            ),
            next_cursor=f"rank:{start + size}" if start + size < len(ranked) else None,
        )
    user_id = await bind_candidate(session, ctx)
    score = await current_score(session, user_id=user_id)
    page_size = clamp_limit(limit)

    rank_offset = _rank_offset(cursor)
    if sort != "relevant":
        if cursor and rank_offset is None:
            raise ValidationError(code="invalid_cursor")
        keyset_after = None
    else:
        keyset_after = None if rank_offset is not None else _after(cursor)

    # Load personalization signals (profile + Job Preferences + recent applications).
    city, state_code, career = await repository.candidate_matching_snapshot(
        session, candidate_id=user_id
    )
    have_months = candidate_experience_months(career)
    profile_terms = _profile_terms_from_career(city, career, state_code)
    applied_terms, applied_count = await _applied_terms_for_candidate(session, candidate_id=user_id)
    should_rerank = keyset_after is None

    if should_rerank:
        offset = rank_offset or 0
        pool = await repository.search_board(
            session,
            query=query,
            location=location,
            work_mode=work_mode,
            skill=skill,
            min_salary_minor=min_salary_minor,
            eligible_at_score=score,
            eligible_only=eligible_only,
            after=None,
            limit=RECOMMENDATION_POOL,
            exclude_applied_by=user_id if exclude_applied else None,
        )
        if eligible_only:
            pool = [job for job in pool if _experience_met(job, have_months)]
        if sort != "relevant":
            today = datetime.now(IST).date()
            ordered = sorted(
                pool,
                key=lambda job: feed_sort_key(
                    sort,
                    posted=job.published_at or job.created_at,
                    deadline=parse_stored(job.details).application.deadline,
                    source=OWN_JOBS,
                    ident=job.id,
                    today=today,
                ),
            )
            page = ordered[offset : offset + page_size]
            more = len(ordered) > offset + page_size
            next_cursor = f"rank:{offset + page_size}" if more and page else None
            return await _board_page(
                session,
                ctx=ctx,
                user_id=user_id,
                score=score,
                have_months=have_months,
                page=page,
                terms=profile_terms,
                next_cursor=next_cursor,
            )
        weights = await load_match_weights(session)
        now = datetime.now(UTC)
        scored = [
            (
                rerank_board_score(
                    job_facts(job),
                    profile_terms=profile_terms,
                    applied_terms=applied_terms,
                    applied_count=applied_count,
                    age_days=max(0.0, (now - job.created_at).total_seconds() / 86400.0)
                    if job.created_at
                    else 0.0,
                    weights=weights,
                ),
                job,
            )
            for job in pool
        ]
        # Stable sort: pool is already newest-first, so equal scores keep newer
        # jobs first. Jobs that can be applied to come before the rest.
        scored.sort(
            key=lambda entry: (
                apply_rank(
                    min_score=entry[1].min_score,
                    score=score,
                    experience_met=_experience_met(entry[1], have_months),
                ),
                -entry[0],
            )
        )
        ordered = [job for _, job in scored]
        page = ordered[offset : offset + page_size]
        more = len(ordered) > offset + page_size
        next_cursor = f"rank:{offset + page_size}" if more and page else None
    else:
        rows = await repository.search_board(
            session,
            query=query,
            location=location,
            work_mode=work_mode,
            skill=skill,
            min_salary_minor=min_salary_minor,
            eligible_at_score=score,
            eligible_only=eligible_only,
            after=keyset_after,
            limit=page_size + 1,
            exclude_applied_by=user_id if exclude_applied else None,
        )
        if eligible_only:
            rows = [job for job in rows if _experience_met(job, have_months)]
        page, more = rows[:page_size], len(rows) > page_size
        next_cursor = _cursor_of(page[-1]) if more and page else None

    return await _board_page(
        session,
        ctx=ctx,
        user_id=user_id,
        score=score,
        have_months=have_months,
        page=page,
        terms=profile_terms,
        next_cursor=next_cursor,
    )


async def _board_page(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    user_id: uuid.UUID,
    score: int | None,
    have_months: int | None,
    page: list[Any],
    terms: MatchTerms | None,
    next_cursor: str | None,
) -> Page[BoardJobSummary]:
    """The candidate's view of one page of jobs: employer names and logos, where they
    stand on each job, and whether each is saved."""
    tenant_ids = list({job.tenant_id for job in page})
    names = await employer_service.public_names(session, tenant_ids=tenant_ids)
    logos = await profile_images_service.logo_urls(session, tenant_ids=tenant_ids)
    ai_interviews = await ai_interview_offer.labels(session, job_ids=[job.id for job in page])
    from app.modules.applications import service as applications_service

    application_states = await applications_service.states_for_jobs(
        session, ctx=ctx, job_ids=[job.id for job in page]
    )
    saved = await repository.saved_job_ids(
        session, candidate_id=user_id, job_ids=[job.id for job in page]
    )
    return Page[BoardJobSummary](
        items=[
            BoardJobSummary(
                **_summary(
                    job,
                    employer_name=names.get(job.tenant_id),
                    score=score,
                    logos=logos,
                    ai_interviews=ai_interviews,
                    saved=saved,
                    experience_months=have_months,
                    terms=terms,
                ),
                **application_states.get(job.id, {}),
            )
            for job in page
        ],
        next_cursor=next_cursor,
    )


async def count_board(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    query: str | None = None,
    location: str | None = None,
    work_mode: str | None = None,
    skill: str | None = None,
    min_salary_minor: int | None = None,
    eligible_only: bool = False,
    exclude_applied: bool = False,
) -> int:
    """How many jobs `search_board` lists for these filters, all pages (2026-12-15): the
    number on the filter sheet's button.

    A first page ranks at most `RECOMMENDATION_POOL` jobs, so that is as many as scrolling
    can reach, and the count stops there too -- never promise a job the list will not show.
    The same candidate binding, the same filter chain, the same experience rule."""
    user_id = await bind_candidate(session, ctx)
    score = await current_score(session, user_id=user_id)
    asks = await repository.board_experience_asks(
        session,
        query=query,
        location=location,
        work_mode=work_mode,
        skill=skill,
        min_salary_minor=min_salary_minor,
        eligible_at_score=score,
        eligible_only=eligible_only,
        limit=RECOMMENDATION_POOL,
        exclude_applied_by=user_id if exclude_applied else None,
    )
    if not eligible_only:
        return len(asks)
    _, career = await repository.candidate_career_snapshot(session, candidate_id=user_id)
    have_months = candidate_experience_months(career)
    return sum(
        meets_experience(
            have_months=have_months, minimum_months=ask, freshers_only=kind == "FRESHER"
        )
        for ask, kind in asks
    )


async def board_skills(
    session: AsyncSession, *, ctx: TenantContext, query: str | None, limit: int = 50
) -> list[str]:
    """The skill filter's options: skills live jobs ask for, under the same
    candidate binding and policy as the board itself."""
    await bind_candidate(session, ctx)
    return await repository.board_skills(session, query=query, limit=max(1, min(limit, 100)))


async def get_board_job(
    session: AsyncSession, *, ctx: TenantContext, job_id: uuid.UUID
) -> BoardJobDetail:
    user_id = await bind_candidate(session, ctx)
    job = await repository.get_board_job(session, job_id=job_id)
    if job is None:
        raise JobNotFoundError()
    score = await current_score(session, user_id=user_id)
    names = await employer_service.public_names(session, tenant_ids=[job.tenant_id])
    logos = await profile_images_service.logo_urls(session, tenant_ids=[job.tenant_id])
    ai_interviews = await ai_interview_offer.labels(session, job_ids=[job.id])
    # The two conditions `apply` checks, so the employer's own link is never
    # a way round them.
    city, state, career = await repository.candidate_matching_snapshot(
        session, candidate_id=user_id
    )
    terms = _profile_terms_from_career(city, career, state)
    have_months = candidate_experience_months(career)
    eligible = eligibility(min_score=job.min_score, score=score) == "ELIGIBLE"
    may_apply = (
        eligible
        and _experience_met(job, have_months)
        and await discovery_service.is_candidate_visible(session, candidate_id=user_id)
    )
    stored = parse_stored(job.details)
    from app.modules.applications import service as applications_service

    application_states = await applications_service.states_for_jobs(
        session, ctx=ctx, job_ids=[job.id]
    )
    saved = await repository.saved_job_ids(session, candidate_id=user_id, job_ids=[job.id])
    stage = application_states.get(job.id, {}).get("application_stage")
    details = for_candidate(
        stored,
        may_apply=may_apply,
        shortlisted=stage in {"SHORTLISTED", "INTERVIEW", "DECISION", "HIRED"},
    )
    summary = _summary(
        job,
        employer_name=names.get(job.tenant_id),
        score=score,
        logos=logos,
        ai_interviews=ai_interviews,
        saved=saved,
        terms=terms,
        experience_months=have_months,
    )
    if get_settings().job_ranking_v2:
        value, reasons, _ = ranking.profile_fit(
            job_facts(job), terms, preferred_roles(career), await ranking_weights(session)
        )
        summary.update(match_band=ranking.band(round(value, 2)), fit_reasons=reasons)
    return BoardJobDetail(
        **summary,
        **application_states.get(job.id, {}),
        description=job.description,
        details=details,
        screening=candidate_screening(stored),
        can_apply_externally=bool(details.application.external_url or details.application.email),
    )


async def open_job_for_application(
    session: AsyncSession, *, ctx: TenantContext, job_id: uuid.UUID
) -> Any:
    """The published job a candidate is applying to, or `job_not_found`.

    Returns the row, threshold and owning tenant included, to the applications
    service -- which needs both and exposes neither.
    """
    await bind_candidate(session, ctx)
    job = await repository.get_board_job(session, job_id=job_id)
    if job is None:
        raise JobNotFoundError()
    return job


class CandidateJobRef(NamedTuple):
    """A job named on the candidate's own screens: its title and who posted it."""

    title: str | None = None
    employer_name: str | None = None
    #: A presigned link that expires; null when the employer has no logo.
    employer_logo_url: str | None = None


async def jobs_for_candidate(
    session: AsyncSession, *, ctx: TenantContext, job_ids: list[uuid.UUID]
) -> dict[uuid.UUID, CandidateJobRef]:
    """`job id -> (title, employer name, employer logo)` for jobs on the
    candidate's own board, including jobs that closed after they applied."""
    await bind_candidate(session, ctx)
    jobs = await repository.jobs_by_id(session, job_ids=job_ids)
    tenant_ids = list({job.tenant_id for job in jobs})
    names = await employer_service.public_names(session, tenant_ids=tenant_ids)
    logos = await profile_images_service.logo_urls(session, tenant_ids=tenant_ids)
    return {
        job.id: CandidateJobRef(job.title, names.get(job.tenant_id), logos.get(job.tenant_id))
        for job in jobs
    }


class JobToInterviewFor(NamedTuple):
    title: str
    description: str
    responsibilities: tuple[str, ...]
    requirements: tuple[str, ...]


async def job_to_interview_for(
    session: AsyncSession, *, ctx: TenantContext, job_id: uuid.UUID
) -> JobToInterviewFor:
    """What the interviewer of an AI Interview is told about the job: what the
    candidate can read on its page, and nothing an employer keeps to itself."""
    await bind_candidate(session, ctx)
    return await _to_interview_for(session, job_id=job_id)


async def job_for_review(session: AsyncSession, *, job_id: uuid.UUID) -> JobToInterviewFor:
    """The same, for the AI feedback on an interview. The task has bound the
    organisation whose job it is."""
    return await _to_interview_for(session, job_id=job_id)


async def _to_interview_for(session: AsyncSession, *, job_id: uuid.UUID) -> JobToInterviewFor:
    job = next(iter(await repository.jobs_by_id(session, job_ids=[job_id])), None)
    if job is None:
        raise JobNotFoundError()
    content = parse_stored(job.details).content
    return JobToInterviewFor(
        title=job.title,
        description=job.description,
        responsibilities=tuple(content.responsibilities),
        requirements=(*content.required_qualifications, *(job.skills or ())),
    )


async def recommend(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    terms: MatchTerms,
    limit: int | None = None,
    eligible_only: bool = False,
    offset: int = 0,
    min_relevance: int = 0,
) -> RecommendedJobs:
    """Board jobs ranked by the job engine (`domain.score_job`) against
    `terms`, best first, `offset` into the ranking for "see more".

    The candidate's home screen has two sections built on this: jobs like
    the ones they applied to (`similar_to_applied`, below) and jobs that fit
    their career profile (assembled by `candidate.service`, which owns the
    profile). Jobs already applied to are left out of both.

    A job asking for more experience than the profile states is never
    recommended: apply would refuse it (2026-12-16).

    `eligible_only` filters as the board's does. Jobs the candidate can apply
    to come first, best match first within each group: see the note on
    recommendations in `domain`. `min_relevance` drops jobs the
    engine rates below it (the chat assistant's floor, 2026-11-30); the home
    screen passes none.
    """
    user_id = await bind_candidate(session, ctx)
    if terms.is_empty:
        return RecommendedJobs(items=[], has_basis=False)
    size = min(limit or RECOMMENDATIONS_DEFAULT, RECOMMENDATIONS_MAX)
    if get_settings().job_ranking_v2:
        return await engine.suggestions(
            session,
            ctx,
            "profile",
            limit=size,
            offset=offset,
            floor=min_relevance,
            surface="chat_profile" if min_relevance else "profile",
        )
    score = await current_score(session, user_id=user_id)
    _, career = await repository.candidate_career_snapshot(session, candidate_id=user_id)
    pool = await repository.recommendation_pool(
        session,
        candidate_id=user_id,
        terms=terms,
        have_months=candidate_experience_months(career),
        pool=RECOMMENDATION_POOL,
    )
    if eligible_only:
        pool = [j for j in pool if eligibility(min_score=j.min_score, score=score) == "ELIGIBLE"]
    weights = await load_match_weights(session)
    ranked = _eligible_first(
        _ranked(terms, pool, weights=weights, min_relevance=min_relevance), score=score
    )
    top = ranked[offset : offset + size]
    return RecommendedJobs(
        items=await _recommended(session, top, score=score, candidate_id=user_id),
        has_basis=True,
        next_offset=offset + size if len(ranked) > offset + size else None,
    )


MATCH_WEIGHTS_CONFIG_KEY: Final = "jobs.match_weights"


class MatchWeightsInvalidError(AppError):
    """A bad `jobs.match_weights` row is a 500, never the defaults: ranking on
    numbers nobody chose is the silent failure config rows exist to prevent."""

    status_code = 500
    code = "match_weights_invalid"
    title = "Job matching is misconfigured."


async def load_match_weights(session: AsyncSession, *, now: datetime | None = None) -> MatchWeights:
    row = await repository.current_config(
        session, key=MATCH_WEIGHTS_CONFIG_KEY, now=now or datetime.now(UTC)
    )
    if row is None:
        return DEFAULT_MATCH_WEIGHTS
    try:
        return match_weights_from_config(row.value)
    except MatchWeightsError as exc:
        raise MatchWeightsInvalidError() from exc


def preferred_roles(career: dict[str, Any]) -> list[str]:
    prefs = career.get("preferences")
    roles = prefs.get("preferred_roles") if isinstance(prefs, dict) else None
    return [r for r in roles if isinstance(r, str) and r.strip()] if isinstance(roles, list) else []


async def ranking_weights(session: AsyncSession) -> MatchWeights:
    row = await repository.current_config(
        session, key=MATCH_WEIGHTS_CONFIG_KEY, now=datetime.now(UTC)
    )
    if row is None or (row.version == 1 and row.value == match_weights_document()):
        return MatchWeights(role=25, salary=5, education=4, industry=3, job_type=3)
    try:
        return match_weights_from_config(row.value)
    except MatchWeightsError as exc:
        raise MatchWeightsInvalidError() from exc


def job_facts(job: Any) -> JobFacts:
    """What the engine reads about a job: its columns and the parts of its
    `details` document a candidate may see anyway. A document that does not
    parse is read as empty rather than failing the whole list."""
    try:
        details = parse_stored(job.details)
    except Exception:  # one bad posting must not empty a list
        details = None
    p = details.posting if details else None
    return JobFacts(
        places=[*details.location.additional_locations, *([p.state, p.territory] if p else [])]
        if details
        else [],
        accepts_relocation=p.accepts_relocation if p else None,
        radius_km=p.radius_km if p else None,
        pin=(p.latitude, p.longitude)
        if p and p.latitude is not None and p.longitude is not None
        else None,
        degrees=p.degrees if p else [],
        requested_industries=p.industries if p else [],
        experience_kind=p.experience if p else "",
        title=job.title,
        skills=list(job.skills or []),
        location=job.location,
        experience_min_months=job.experience_min_months,
        experience_max_months=details.compensation.experience_max_months if details else None,
        description=job.description or "",
        responsibilities=list(details.content.responsibilities) if details else [],
        preferred_skills=(
            [*details.skills.preferred, *details.content.nice_to_have_skills] if details else []
        ),
        work_mode=job.work_mode,
        salary_max_minor=job.salary_max_minor,
        salary_period=details.compensation.period if details else "",
        industry=details.basics.industry if details else "",
        minimum_education=details.education.minimum if details else "",
        job_type=details.basics.job_type if details else "",
        employment_type=details.basics.employment_type if details else "",
        shift=details.requirements.shift if details else "",
        travel=details.requirements.travel if details else "",
        notice_period=details.requirements.notice_period if details else "",
    )


def _ranked(
    terms: MatchTerms,
    pool: list[Any],
    *,
    weights: MatchWeights = DEFAULT_MATCH_WEIGHTS,
    min_relevance: int = 0,
) -> list[tuple[Any, tuple[str, ...], tuple[str, ...]]]:
    """`(job, matched skills, reasons)` best match first, dropping jobs that
    share no term or rate below `min_relevance` (0..100). The pool is newest
    first and the sort is stable, so equal relevance keeps the newer job
    first."""
    ranked: list[tuple[int, Any, tuple[str, ...], tuple[str, ...]]] = []
    for job in pool:
        found = score_job(terms, job_facts(job), weights=weights)
        if found is not None and found.relevance >= min_relevance:
            ranked.append((found.relevance, job, found.matched_skills, found.reasons))
    ranked.sort(key=lambda entry: entry[0], reverse=True)
    return [(job, matched, reasons) for _, job, matched, reasons in ranked]


def _eligible_first(
    ranked: list[tuple[Any, tuple[str, ...], tuple[str, ...]]], *, score: int | None
) -> list[tuple[Any, tuple[str, ...], tuple[str, ...]]]:
    """`ranked` regrouped so jobs the candidate can apply to come first, then
    score-pending, then not eligible. Stable, so each group keeps its
    best-match-first order (2026-11-30)."""
    return sorted(
        ranked, key=lambda entry: eligibility_rank(min_score=entry[0].min_score, score=score)
    )


async def _recommended(
    session: AsyncSession,
    entries: list[tuple[Any, tuple[str, ...], tuple[str, ...]]],
    *,
    score: int | None,
    candidate_id: uuid.UUID,
) -> list[RecommendedJob]:
    tenant_ids = list({job.tenant_id for job, _, _ in entries})
    names = await employer_service.public_names(session, tenant_ids=tenant_ids)
    logos = await profile_images_service.logo_urls(session, tenant_ids=tenant_ids)
    ai_interviews = await ai_interview_offer.labels(
        session, job_ids=[job.id for job, _, _ in entries]
    )
    saved = await repository.saved_job_ids(
        session, candidate_id=candidate_id, job_ids=[job.id for job, _, _ in entries]
    )
    city, state, career = await repository.candidate_matching_snapshot(
        session, candidate_id=candidate_id
    )
    terms = _profile_terms_from_career(city, career, state)
    have_months = candidate_experience_months(career)
    return [
        RecommendedJob(
            **_summary(
                job,
                employer_name=names.get(job.tenant_id),
                score=score,
                logos=logos,
                ai_interviews=ai_interviews,
                saved=saved,
                terms=terms,
                experience_months=have_months,
            ),
            matched_skills=list(matched),
            match_reasons=list(reasons),
        )
        for job, matched, reasons in entries
    ]


async def search_ranked(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    query: str = "",
    terms: MatchTerms,
    locations: tuple[str, ...] = (),
    work_mode: str | None = None,
    min_salary_minor: int | None = None,
    max_experience_months: int | None = None,
    eligible_only: bool = False,
    offset: int = 0,
    limit: int = RECOMMENDATIONS_DEFAULT,
    min_relevance: int = 0,
) -> tuple[list[RecommendedJob], bool]:
    """The chat assistant's search (2026-10-13): one page of board jobs and
    whether there is another.

    Ranked by `domain.match` when there are terms, as recommendations are;
    newest first when there are none. The filters are the board's, and hard:
    asking for Pune is not asking for Pune first. Jobs already applied to
    are left out. Jobs the candidate can apply to come first.

    Paged by offset into the ranking, not by cursor: the ranking is computed
    over a bounded pool each time, so an offset into it is as stable as the
    pool, and a chat's "show me more" never goes far.

    `min_relevance` applies only when there are terms to rate against: a
    search by place or work mode alone has nothing to be similar to, and its
    filters are already exact.
    """
    if get_settings().job_ranking_v2:
        chat_page = await engine.suggestions(
            session,
            ctx,
            "chat",
            limit=limit,
            offset=offset,
            floor=min_relevance,
            query=query or " ".join(sorted(terms.title_words or terms.skills)),
            chat_terms=terms,
            location=",".join(locations),
            salary=min_salary_minor,
            work_mode=work_mode,
            experience=max_experience_months,
        )
        return chat_page.items, chat_page.next_offset is not None
    user_id = await bind_candidate(session, ctx)
    score = await current_score(session, user_id=user_id)
    _, career = await repository.candidate_career_snapshot(session, candidate_id=user_id)
    pool = await repository.search_pool(
        session,
        candidate_id=user_id,
        terms=terms,
        locations=locations,
        work_mode=work_mode,
        min_salary_minor=min_salary_minor,
        max_experience_months=max_experience_months,
        have_months=candidate_experience_months(career),
        eligible_at_score=score,
        eligible_only=eligible_only,
        pool=RECOMMENDATION_POOL,
    )
    ranked: list[tuple[Any, tuple[str, ...], tuple[str, ...]]] = _eligible_first(
        [(job, (), ()) for job in pool]
        if terms.is_empty
        else _ranked(
            terms, pool, weights=await load_match_weights(session), min_relevance=min_relevance
        ),
        score=score,
    )
    page = ranked[offset : offset + limit]
    more = len(ranked) > offset + limit
    return await _recommended(session, page, score=score, candidate_id=user_id), more


async def board_jobs(
    session: AsyncSession, *, ctx: TenantContext, job_ids: list[uuid.UUID]
) -> list[BoardJobDetail]:
    """Several published jobs as `get_board_job` returns one, in the order
    asked, leaving out any no longer on the board. For the chat assistant's
    jobs in view, which may have been paused or closed since they were shown.
    """
    user_id = await bind_candidate(session, ctx)
    found = {
        job.id: job
        for job in await repository.jobs_by_id(session, job_ids=job_ids, visible_only=True)
        if job.status == "PUBLISHED"
    }
    jobs = [found[job_id] for job_id in dict.fromkeys(job_ids) if job_id in found]
    if not jobs:
        return []
    score = await current_score(session, user_id=user_id)
    tenant_ids = list({job.tenant_id for job in jobs})
    names = await employer_service.public_names(session, tenant_ids=tenant_ids)
    logos = await profile_images_service.logo_urls(session, tenant_ids=tenant_ids)
    ai_interviews = await ai_interview_offer.labels(session, job_ids=[job.id for job in jobs])
    city, state, career = await repository.candidate_matching_snapshot(
        session, candidate_id=user_id
    )
    terms = _profile_terms_from_career(city, career, state)
    have_months = candidate_experience_months(career)
    visible = await discovery_service.is_candidate_visible(session, candidate_id=user_id)
    from app.modules.applications import service as applications_service

    application_states = await applications_service.states_for_jobs(
        session, ctx=ctx, job_ids=job_ids
    )
    saved = await repository.saved_job_ids(
        session, candidate_id=user_id, job_ids=[job.id for job in jobs]
    )
    out = []
    for job in jobs:
        # The same two conditions as `get_board_job`, for the same reason.
        eligible = eligibility(min_score=job.min_score, score=score) == "ELIGIBLE"
        experience_ok = _experience_met(job, have_months)
        stored = parse_stored(job.details)
        details = for_candidate(
            stored,
            may_apply=eligible and experience_ok and visible,
            shortlisted=application_states.get(job.id, {}).get("application_stage")
            in {"SHORTLISTED", "INTERVIEW", "DECISION", "HIRED"},
        )
        out.append(
            BoardJobDetail(
                **_summary(
                    job,
                    employer_name=names.get(job.tenant_id),
                    score=score,
                    logos=logos,
                    ai_interviews=ai_interviews,
                    saved=saved,
                    terms=terms,
                    experience_months=have_months,
                ),
                **application_states.get(job.id, {}),
                description=job.description,
                details=details,
                screening=candidate_screening(stored),
                can_apply_externally=bool(
                    details.application.external_url or details.application.email
                ),
            )
        )
    return out


async def similar_to_applied(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    limit: int | None = None,
    eligible_only: bool = False,
    min_relevance: int = 0,
) -> RecommendedJobs:
    """Jobs like the ones the candidate recently applied to.

    The applied jobs' skills, title words and places are the terms. They are
    read through `jobs_by_id`, so a job that has since closed still says what
    the candidate was looking for. Experience is not a term here: an
    application says what someone wants, not what they have done.
    """
    if get_settings().job_ranking_v2:
        return await engine.suggestions(
            session,
            ctx,
            "similar",
            limit=min(limit or RECOMMENDATIONS_DEFAULT, RECOMMENDATIONS_MAX),
            floor=min_relevance,
            surface="chat_similar" if min_relevance else "similar",
        )
    user_id = await bind_candidate(session, ctx)
    job_ids = await repository.recently_applied_job_ids(
        session, candidate_id=user_id, exclude_stages=NOT_A_PREFERENCE, limit=RECENT_APPLICATIONS
    )
    by_id = {job.id: job for job in await repository.jobs_by_id(session, job_ids=job_ids)}
    applied = [by_id[job_id] for job_id in job_ids if job_id in by_id]
    terms = MatchTerms.build(
        skills=[skill for job in applied for skill in job.skills],
        titles=[job.title for job in applied],
        locations=[job.location for job in applied if job.location],
    )
    return await recommend(
        session,
        ctx=ctx,
        terms=terms,
        limit=limit,
        eligible_only=eligible_only,
        min_relevance=min_relevance,
    )


async def public_job_summaries(
    session: AsyncSession, *, cursor: str | None, limit: int | None
) -> Page[PublicJobSummary]:
    size = clamp_limit(limit)
    before, before_id = None, None
    if cursor:
        try:
            decoded = decode_cursor(cursor)
            if decoded.get("surface") != "public_jobs":
                raise ValueError("wrong cursor surface")
            before = datetime.fromisoformat(decoded["published_at"])
            if before.tzinfo is None:
                raise ValueError("timezone required")
            if not isinstance(decoded.get("id"), str):
                raise ValueError("job id required")
            before_id = uuid.UUID(decoded["id"])
        except (ValueError, TypeError, KeyError) as exc:
            raise ValidationError(code="invalid_cursor") from exc
    rows = await repository.public_summaries(
        session, limit=size + 1, before=before, before_id=before_id
    )
    items = [PublicJobSummary.model_validate(row) for row in rows[:size]]
    labels = await ai_interview_offer.labels(session, job_ids=[job.id for job in items])
    items = [job.model_copy(update={"ai_interview": labels.get(job.id)}) for job in items]
    next_cursor = None
    if len(rows) > size:
        last = items[-1]
        next_cursor = encode_cursor(
            {"surface": "public_jobs", "published_at": last.published_at, "id": last.id}
        )
    return Page(items=items, next_cursor=next_cursor)


# ---------------------------------------------------------------------------
# Saved jobs (2026-12-01)
# ---------------------------------------------------------------------------
# The candidate's bookmarks. Theirs alone: no employer is told, and nothing
# ranks, recommends or scores on them.


async def save_job(
    session: AsyncSession, *, ctx: TenantContext, job_id: uuid.UUID
) -> SavedJobState:
    """Save a job on the board. Idempotent: saving it twice is one bookmark.

    Only a job the candidate can open now -- published, by an organisation
    that is not suspended -- can be saved, so a closed job's id is
    `job_not_found` here as on its detail screen. The insert policy checks
    the same through `job_accepts_applications`.
    """
    user_id = await bind_candidate(session, ctx)
    if await repository.get_board_job(session, job_id=job_id) is None:
        raise JobNotFoundError()
    try:
        saved_at = await repository.save_job(session, candidate_id=user_id, job_id=job_id)
    except DBAPIError as exc:
        # The policy refusing a job that closed (or whose organisation was
        # suspended) between the read above and the insert.
        if "row-level security" in str(exc.orig):
            raise JobNotFoundError() from exc
        raise
    from app.modules.notifications.outcomes import record as record_marketing_action

    await record_marketing_action(session, user_id, "save", job=job_id, at=saved_at)
    return SavedJobState(job_id=job_id, saved=True, saved_at=saved_at)


async def unsave_job(
    session: AsyncSession, *, ctx: TenantContext, job_id: uuid.UUID
) -> SavedJobState:
    """Remove a bookmark, whatever has happened to the job since. Idempotent:
    a job that was never saved answers the same."""
    user_id = await bind_candidate(session, ctx)
    await repository.unsave_job(session, candidate_id=user_id, job_id=job_id)
    return SavedJobState(job_id=job_id, saved=False)


def _saved_cursor(saved_at: datetime, row_id: uuid.UUID) -> str:
    return encode_cursor({"surface": "saved_jobs", "s": saved_at.isoformat(), "i": str(row_id)})


def _saved_after(cursor: str | None) -> tuple[datetime, uuid.UUID] | None:
    if cursor is None:
        return None
    payload = decode_cursor(cursor)
    try:
        if payload.get("surface") != "saved_jobs":
            raise ValueError("wrong cursor surface")
        return datetime.fromisoformat(str(payload["s"])), uuid.UUID(str(payload["i"]))
    except (KeyError, ValueError) as exc:
        raise ValidationError(code="invalid_cursor") from exc


async def list_saved(
    session: AsyncSession, *, ctx: TenantContext, cursor: str | None, limit: int | None
) -> Page[SavedJob]:
    """The candidate's saved jobs, most recently saved first.

    A job that closed, paused or lost its organisation stays on the list
    with `is_open: false` rather than vanishing: the candidate saved it, and
    a bookmark that silently disappears reads as a bug. Eligibility is
    worked out as on the board, against the stored score.
    """
    user_id = await bind_candidate(session, ctx)
    page_size = clamp_limit(limit)
    rows = await repository.list_saved(
        session, candidate_id=user_id, after=_saved_after(cursor), limit=page_size + 1
    )
    page, more = rows[:page_size], len(rows) > page_size
    score = await current_score(session, user_id=user_id)
    tenant_ids = list({job.tenant_id for job, _, _, _ in page})
    names = await employer_service.public_names(session, tenant_ids=tenant_ids)
    logos = await profile_images_service.logo_urls(session, tenant_ids=tenant_ids)
    ai_interviews = await ai_interview_offer.labels(
        session, job_ids=[job.id for job, _, _, _ in page]
    )
    from app.modules.applications import service as applications_service

    application_states = await applications_service.states_for_jobs(
        session, ctx=ctx, job_ids=[job.id for job, _, _, _ in page]
    )
    items = [
        SavedJob(
            **{
                **_summary(
                    job,
                    employer_name=names.get(job.tenant_id),
                    score=score,
                    logos=logos,
                    ai_interviews=ai_interviews,
                ),
                "saved": True,
            },
            **application_states.get(job.id, {}),
            saved_at=saved_at,
            is_open=is_open,
        )
        for job, saved_at, _, is_open in page
    ]
    last = page[-1] if more and page else None
    return Page[SavedJob](
        items=items, next_cursor=_saved_cursor(last[1], last[2]) if last else None
    )
