"""jobs - HTTP layer

Composer, validation, publish gate, lifecycle.

Routes only. No business logic, no repository access.
import-linter enforces the second half of that sentence.

**Roles.** Owners and recruiters compose, edit and move jobs; viewers read
them. Publishing needs approved KYB (invariant 8), enforced in the service and
by a database trigger. Every job belongs to the caller's organisation and
another organisation's job is a 404.

**Route order matters.** `/locations` and `/threshold-preview` are declared
before `/{job_id}`, or the literal path would be matched as a job id and
answered with a 422.
"""

from __future__ import annotations

import uuid
from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status

from app.core.deps import (
    CANDIDATE,
    EMPLOYER_OWNER,
    EMPLOYER_RECRUITER,
    EMPLOYER_VIEWER,
    CurrentUser,
    DbSession,
    require_active_subscription,
    require_role,
)
from app.core.listing import SortOrder
from app.core.pagination import MAX_PAGE_SIZE, Page
from app.modules.jobs import engine, service
from app.modules.jobs.domain import THRESHOLD_STEP
from app.modules.jobs.schemas import (
    MAX_SALARY_MINOR,
    BoardJobDetail,
    BoardJobSummary,
    BoardSkillOptions,
    CreateJobRequest,
    EmployerJobSort,
    JobDetailResponse,
    JobListItem,
    JobLocationOptions,
    JobResponse,
    JobStatus,
    PartialJobRequest,
    PublicJobSummary,
    RankingEvent,
    RecommendedJobs,
    SavedJob,
    SavedJobState,
    ThresholdPreviewResponse,
    UpdateJobRequest,
    WorkMode,
)

router = APIRouter()

#: The candidate job board, mounted at `/candidate/jobs` (see `jobs/__init__.py`).
candidate_router = APIRouter()

Composers = Depends(require_role(EMPLOYER_OWNER, EMPLOYER_RECRUITER))
#: R15: an employer sees the portal without paying, and does nothing in it.
#: After the role guard, so the wrong role hears 403 rather than "pay us".
PayingEmployer = Depends(require_active_subscription)
Readers = Depends(require_role(EMPLOYER_OWNER, EMPLOYER_RECRUITER, EMPLOYER_VIEWER))


def _job(row: object) -> JobResponse:
    return JobResponse.model_validate(row)


@router.post(
    "",
    response_model=JobResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Composers, PayingEmployer],
    summary="Create a draft job",
)
async def create_job(
    payload: CreateJobRequest | PartialJobRequest, user: CurrentUser, session: DbSession
) -> JobResponse:
    return _job(await service.create_job(session, ctx=user, payload=payload))


@router.get(
    "",
    response_model=Page[JobListItem],
    dependencies=[Readers, PayingEmployer],
    summary="The organisation's jobs, cursor-paginated, each with its pipeline counts",
)
async def list_jobs(
    user: CurrentUser,
    session: DbSession,
    status_filter: Annotated[
        list[JobStatus] | None,
        Query(alias="status", description="Repeat for several: `?status=DRAFT&status=PAUSED`"),
    ] = None,
    q: Annotated[
        str | None, Query(max_length=100, description="Part of the title or location")
    ] = None,
    work_mode: Annotated[WorkMode | None, Query()] = None,
    skill: Annotated[
        str | None, Query(max_length=80, description="One skill the job asks for, whole")
    ] = None,
    created_from: Annotated[
        date | None, Query(description="Created on or after this IST day")
    ] = None,
    created_to: Annotated[
        date | None, Query(description="Created on or before this IST day")
    ] = None,
    location: Annotated[
        str | None,
        Query(max_length=255, description="A whole location, as `/locations` lists them"),
    ] = None,
    has_applicants: Annotated[
        bool | None, Query(description="Only jobs with (true) or without (false) applications")
    ] = None,
    sort: Annotated[EmployerJobSort, Query()] = "created",
    order: Annotated[
        SortOrder | None,
        Query(description="Left out: newest, A to Z, most applicants, highest pay"),
    ] = None,
    cursor: Annotated[str | None, Query(max_length=512)] = None,
    limit: Annotated[int | None, Query(ge=1, le=MAX_PAGE_SIZE)] = None,
) -> Page[JobListItem]:
    """`application_counts` is where each job's applications stand now, so the
    list draws its funnel without a request per row.

    Filters combine (AND) and, like `sort`, apply to every job the
    organisation has, not to one page. `pay` compares the top of the range by
    the year; a job with no figure (incentive only, or not filled in yet) sorts
    last either way, as does an untitled draft under `title`. A range that
    ends before it starts is 422 `invalid_date_range`. A cursor belongs to the
    filters, `sort` and `order` it was issued under; keep them the same while
    paging."""
    return await service.list_jobs(
        session,
        ctx=user,
        statuses=list(status_filter) if status_filter else None,
        query=q,
        work_mode=work_mode,
        skill=skill,
        created_from=created_from,
        created_to=created_to,
        location=location,
        has_applicants=has_applicants,
        sort=sort,
        order=order,
        cursor=cursor,
        limit=limit,
    )


@router.get(
    "/locations",
    response_model=JobLocationOptions,
    dependencies=[Readers, PayingEmployer],
    summary="The places the organisation's jobs name, for the list's filter",
)
async def job_locations(user: CurrentUser, session: DbSession) -> JobLocationOptions:
    return JobLocationOptions(items=await service.job_locations(session, ctx=user))


@router.get(
    "/threshold-preview",
    response_model=ThresholdPreviewResponse,
    dependencies=[Composers, PayingEmployer],
    summary="Roughly how many visible candidates clear a score threshold",
)
async def threshold_preview(
    user: CurrentUser,
    session: DbSession,
    min_score: Annotated[int, Query(ge=700, le=990, multiple_of=THRESHOLD_STEP)],
    skill: Annotated[str | None, Query(max_length=80)] = None,
    months: Annotated[int | None, Query(ge=0, le=600)] = None,
) -> ThresholdPreviewResponse:
    """A coarse count only, in steps of ten, rate-limited per organisation. An
    exact count would let an employer binary-search one candidate's score."""
    return ThresholdPreviewResponse(
        **await service.threshold_preview(
            session, ctx=user, min_score=min_score, skill=skill, months=months
        )
    )


@router.get(
    "/{job_id}",
    response_model=JobDetailResponse,
    dependencies=[Readers, PayingEmployer],
    summary="One job, with where its applications stand",
)
async def get_job(job_id: uuid.UUID, user: CurrentUser, session: DbSession) -> JobDetailResponse:
    """`application_counts` is the same count the list carries, so the job's
    own page can lay its stages out."""
    return await service.get_job_detail(session, ctx=user, job_id=job_id)


@router.patch(
    "/{job_id}",
    response_model=JobResponse,
    dependencies=[Composers, PayingEmployer],
    summary="Edit a draft or paused job",
)
async def update_job(
    job_id: uuid.UUID,
    payload: UpdateJobRequest | PartialJobRequest,
    user: CurrentUser,
    session: DbSession,
) -> JobResponse:
    """409 for a published or closed job. A live job is paused before it
    changes, so nobody applies on terms that are then altered."""
    return _job(await service.update_job(session, ctx=user, job_id=job_id, payload=payload))


@router.post(
    "/{job_id}/publish",
    response_model=JobResponse,
    dependencies=[Composers, PayingEmployer],
    summary="Put a job on the board (requires approved KYB)",
)
async def publish_job(job_id: uuid.UUID, user: CurrentUser, session: DbSession) -> JobResponse:
    """403 `kyb_required` until the organisation is verified. Invariant 8."""
    return _job(await service.publish_job(session, ctx=user, job_id=job_id))


@router.post(
    "/{job_id}/pause",
    response_model=JobResponse,
    dependencies=[Composers, PayingEmployer],
    summary="Take a published job off the board",
)
async def pause_job(job_id: uuid.UUID, user: CurrentUser, session: DbSession) -> JobResponse:
    return _job(await service.pause_job(session, ctx=user, job_id=job_id))


@router.post(
    "/{job_id}/close",
    response_model=JobResponse,
    dependencies=[Composers, PayingEmployer],
    summary="Close a job for good",
)
async def close_job(job_id: uuid.UUID, user: CurrentUser, session: DbSession) -> JobResponse:
    return _job(await service.close_job(session, ctx=user, job_id=job_id))


# ---------------------------------------------------------------------------
# The candidate board
# ---------------------------------------------------------------------------
# Pay-first (R13): the role guard runs first, so an employer is told 403
# rather than asked to pay for a surface they cannot use.
PayingCandidate = [Depends(require_role(CANDIDATE)), Depends(require_active_subscription)]


@candidate_router.post(
    "/ranking-events",
    dependencies=PayingCandidate,
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
async def ranking_event(payload: RankingEvent, user: CurrentUser, session: DbSession) -> Response:
    await engine.record(session, user, payload.event, payload.exposure_ids)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@candidate_router.get(
    "/{job_id}/similar", response_model=RecommendedJobs, dependencies=PayingCandidate
)
async def similar_jobs(
    job_id: uuid.UUID,
    user: CurrentUser,
    session: DbSession,
    limit: Annotated[int, Query(ge=1, le=20)] = 5,
) -> RecommendedJobs:
    return await engine.suggestions(session, user, "detail", reference=job_id, limit=limit)


@candidate_router.get(
    "",
    response_model=Page[BoardJobSummary],
    dependencies=PayingCandidate,
    summary="Search published jobs",
)
async def search_board(
    user: CurrentUser,
    session: DbSession,
    q: Annotated[
        str | None, Query(max_length=100, description="Title, text, place, skill, employer")
    ] = None,
    location: Annotated[str | None, Query(max_length=300)] = None,
    work_mode: WorkMode | None = None,
    skill: Annotated[str | None, Query(max_length=300)] = None,
    min_salary_minor: Annotated[
        int | None, Query(ge=0, le=MAX_SALARY_MINOR, description="Paise")
    ] = None,
    eligible_only: bool = False,
    exclude_applied: Annotated[
        bool,
        Query(description="Leave out jobs this candidate already applied to"),
    ] = False,
    cursor: Annotated[str | None, Query(max_length=512)] = None,
    limit: Annotated[int | None, Query(ge=1, le=MAX_PAGE_SIZE)] = None,
) -> Page[BoardJobSummary]:
    """Every employer's published jobs, newest first.

    Each carries `eligibility` against the candidate's **stored** score -- no
    request parameter can stand in for it. The threshold itself is never
    shown: beside the candidate's own score it would tell them the gap, and
    the score is never explained.
    """
    return await service.search_board(
        session,
        ctx=user,
        query=q,
        location=location,
        work_mode=work_mode,
        skill=skill,
        min_salary_minor=min_salary_minor,
        eligible_only=eligible_only,
        cursor=cursor,
        limit=limit,
        exclude_applied=exclude_applied,
    )


@candidate_router.get(
    "/skills",
    response_model=BoardSkillOptions,
    dependencies=PayingCandidate,
    summary="Skills to filter the board by",
)
async def board_skills(
    user: CurrentUser,
    session: DbSession,
    q: Annotated[str | None, Query(max_length=80, description="Part of a skill")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> BoardSkillOptions:
    """Skills published jobs ask for, most asked-for first. Declared before
    `/{job_id}` so the literal path is not read as a job id."""
    return BoardSkillOptions(
        items=await service.board_skills(session, ctx=user, query=q, limit=limit)
    )


@candidate_router.get(
    "/{job_id}",
    response_model=BoardJobDetail,
    dependencies=PayingCandidate,
    summary="One published job",
)
async def get_board_job(job_id: uuid.UUID, user: CurrentUser, session: DbSession) -> BoardJobDetail:
    """404 for anything not on the board -- a draft, a paused or closed job, or
    no job at all look the same."""
    return await service.get_board_job(session, ctx=user, job_id=job_id)


# ---------------------------------------------------------------------------
# Saved jobs (2026-12-01)
# ---------------------------------------------------------------------------
# Saving is a board action, so it is paid for like the board. Reading the
# list and removing a bookmark are not: a lapsed subscriber loses access,
# not their data -- the rule applications follow.
Candidates = [Depends(require_role(CANDIDATE))]


@candidate_router.put(
    "/{job_id}/saved",
    response_model=SavedJobState,
    dependencies=PayingCandidate,
    summary="Save a job",
)
async def save_job(job_id: uuid.UUID, user: CurrentUser, session: DbSession) -> SavedJobState:
    """Bookmark a job on the board. Idempotent. 404 for a job not on the
    board, as its detail screen answers."""
    return await service.save_job(session, ctx=user, job_id=job_id)


@candidate_router.delete(
    "/{job_id}/saved",
    response_model=SavedJobState,
    dependencies=Candidates,
    summary="Remove a saved job",
)
async def unsave_job(job_id: uuid.UUID, user: CurrentUser, session: DbSession) -> SavedJobState:
    """Idempotent, and works for a job that has since closed."""
    return await service.unsave_job(session, ctx=user, job_id=job_id)


#: Mounted at `/candidate/saved-jobs` (see `jobs/__init__.py`).
saved_router = APIRouter()


@saved_router.get(
    "",
    response_model=Page[SavedJob],
    dependencies=Candidates,
    summary="The candidate's saved jobs",
)
async def list_saved_jobs(
    user: CurrentUser,
    session: DbSession,
    cursor: Annotated[str | None, Query(max_length=512)] = None,
    limit: Annotated[int | None, Query(ge=1, le=MAX_PAGE_SIZE)] = None,
) -> Page[SavedJob]:
    """Most recently saved first. A job that has closed stays, with
    `is_open: false`. No total, as on the board."""
    return await service.list_saved(session, ctx=user, cursor=cursor, limit=limit)


public_router = APIRouter()


@public_router.get(
    "", response_model=Page[PublicJobSummary], summary="Public published job summaries"
)
async def public_job_summaries(
    session: DbSession,
    cursor: Annotated[str | None, Query(max_length=512)] = None,
    limit: Annotated[int | None, Query(ge=1, le=MAX_PAGE_SIZE)] = None,
) -> Page[PublicJobSummary]:
    return await service.public_job_summaries(session, cursor=cursor, limit=limit)
