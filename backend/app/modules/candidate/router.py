"""candidate - HTTP layer

Candidate profile, settings, language preference.

Routes only. No business logic, no repository access.
import-linter enforces the second half of that sentence.
"""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request

from app.core import ratelimit
from app.core.deps import (
    CANDIDATE,
    EMPLOYER_OWNER,
    EMPLOYER_RECRUITER,
    CurrentUser,
    DbSession,
    get_request_id,
    rate_limit,
    require_active_access_window,
    require_active_subscription,
    require_role,
)
from app.core.pagination import MAX_PAGE_SIZE, Page
from app.modules.candidate import (
    career_lists,
    career_service,
    onboarding_service,
    referrals,
    service,
)
from app.modules.candidate.career import CareerResponse, CareerSaveRequest, form_fields
from app.modules.candidate.preferences import (
    PreferenceOptions,
    PreferencesPayload,
    PreferencesResponse,
)
from app.modules.candidate.schemas import (
    ApproveRequest,
    CandidateProfileResponse,
    LocationRequest,
    NameRequest,
    OnboardingState,
    RevealedCandidate,
)
from app.modules.discovery.schemas import ProfileView
from app.modules.jobs.domain import RECOMMENDATIONS_DEFAULT, RECOMMENDATIONS_MAX
from app.modules.jobs.schemas import RecommendedJobs

router = APIRouter()
#: Mounted at `/employer/discovery`, beside masked search (`__init__.py`).
employer_router = APIRouter()

CandidateOnly = Depends(require_role(CANDIDATE))


@router.get("/onboarding", dependencies=[CandidateOnly], summary="The next student onboarding step")
async def onboarding(user: CurrentUser, session: DbSession, check: bool = False) -> OnboardingState:
    """`check` is for Check your details: what is still missing from what is on
    that page, not from the profile as saved."""
    return await onboarding_service.state(session, user, checking=check)


@router.post(
    "/onboarding/approve",
    dependencies=[CandidateOnly],
    summary="Approve the checked details as my resume",
)
async def approve_onboarding(
    payload: ApproveRequest, user: CurrentUser, session: DbSession
) -> OnboardingState:
    """Not paywalled: it comes before payment. An upload nobody changed keeps
    its own file, and anything else becomes a new PDF. Missing profile answers
    never refuse it. 422
    `resume_details_missing` without a name or any content."""
    return await onboarding_service.approve(session, user, payload)


@router.post(
    "/onboarding/finish",
    dependencies=[CandidateOnly, Depends(require_active_subscription)],
    summary="Send my approved resume for its first score",
)
async def finish_onboarding(user: CurrentUser, session: DbSession) -> OnboardingState:
    """Called when payment or a college seat opens access, and safe to repeat."""
    return await onboarding_service.finish(session, user)


@router.get("/referrals", dependencies=[CandidateOnly])
async def my_referrals(
    user: CurrentUser, session: DbSession, offset: int = Query(0, ge=0, le=10000000)
) -> referrals.Summary:
    return await referrals.summary(session, user.user_id, offset)


@router.post("/referrals/claim", status_code=204, dependencies=[CandidateOnly])
async def claim_referral(payload: referrals.Claim, user: CurrentUser, session: DbSession) -> None:
    """A friend's code, typed on the plans page rather than at sign-up."""
    await ratelimit.enforce("referrals.claim", subject=str(user.user_id))
    await referrals.claim(session, user.user_id, payload.code)


@router.get("/profile/form", dependencies=[CandidateOnly])
async def profile_form() -> list[dict[str, Any]]:
    return form_fields()


@router.get("/profile/details", response_model=CareerResponse, dependencies=[CandidateOnly])
async def career_details(user: CurrentUser, session: DbSession) -> CareerResponse:
    return await career_service.get_details(session, ctx=user)


@router.put("/profile/details", response_model=CareerResponse, dependencies=[CandidateOnly])
async def save_career_details(
    payload: CareerSaveRequest, user: CurrentUser, session: DbSession
) -> CareerResponse:
    return await career_service.save_details(session, ctx=user, payload=payload)


@router.get("/profile/career", dependencies=[CandidateOnly])
async def career_entries(user: CurrentUser, session: DbSession) -> career_lists.CareerListsResponse:
    """Every job, internship, project and study, in the order they are printed,
    with what each holds beside the resume. Only the student's own."""
    return await career_lists.read(session, ctx=user)


@router.put("/profile/career", dependencies=[CandidateOnly])
async def save_career_entries(
    payload: career_lists.CareerListsRequest, user: CurrentUser, session: DbSession
) -> career_lists.CareerListsSaved:
    """Replace the three lists. A resume we built is drawn again. With a file or
    a text of their own, 409 `resume_choice_needed` asks whether to keep it."""
    return await career_lists.save(session, ctx=user, payload=payload)


@router.get(
    "/profile/preferences", response_model=PreferencesResponse, dependencies=[CandidateOnly]
)
async def job_preferences(user: CurrentUser, session: DbSession) -> PreferencesResponse:
    """The profile's Preferences tab: what the candidate wants from a job."""
    return await career_service.get_preferences(session, ctx=user)


@router.put(
    "/profile/preferences", response_model=PreferencesResponse, dependencies=[CandidateOnly]
)
async def save_job_preferences(
    payload: PreferencesPayload, user: CurrentUser, session: DbSession
) -> PreferencesResponse:
    """Replace the preferences the job engine ranks by, finished profile or not."""
    return await career_service.save_preferences(session, ctx=user, payload=payload)


@router.get(
    "/profile/preferences/options",
    response_model=PreferenceOptions,
    dependencies=[CandidateOnly],
)
async def job_preference_options(user: CurrentUser, session: DbSession) -> PreferenceOptions:
    """Every option for the tab's dropdowns: work modes, job types, and the
    industries and roles of the job taxonomy."""
    return await career_service.preference_options(session, ctx=user)


@router.get("/profile/resume/{version_id}/changes", dependencies=[CandidateOnly])
async def review_resume_import(
    version_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> dict[str, Any]:
    return await career_service.review_upload(session, user, version_id)


@router.post(
    "/profile/resume/{version_id}/save", response_model=CareerResponse, dependencies=[CandidateOnly]
)
async def save_primary_resume(
    version_id: uuid.UUID, user: CurrentUser, session: DbSession, revision: str | None = None
) -> CareerResponse:
    """Merge reviewed career facts and save the original document without scoring."""
    return await career_service.save_primary(
        session, ctx=user, version_id=version_id, revision=revision
    )


@router.post(
    "/profile/prefill/{resume_version_id}",
    response_model=CareerResponse,
    # A model reads the CV here too, so it counts with every other reading.
    dependencies=[CandidateOnly, Depends(rate_limit("resume.read"))],
)
async def prefill_career_details(
    resume_version_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> CareerResponse:
    return await career_service.prefill(session, ctx=user, resume_version_id=resume_version_id)


#: The same two roles as search, then the access window: one check, one place
#: (invariant 7). The window is the employer's subscription, read live.
Revealers = [
    Depends(require_role(EMPLOYER_OWNER, EMPLOYER_RECRUITER)),
    Depends(require_active_access_window),
]


@router.get(
    "/profile",
    response_model=CandidateProfileResponse,
    dependencies=[CandidateOnly],
    summary="The candidate's own profile",
)
async def get_profile(user: CurrentUser, session: DbSession) -> CandidateProfileResponse:
    return await service.get_profile(session, ctx=user)


@router.put(
    "/profile/location",
    response_model=CandidateProfileResponse,
    dependencies=[CandidateOnly],
    summary="Set where the candidate is",
)
async def set_location(
    payload: LocationRequest, user: CurrentUser, session: DbSession
) -> CandidateProfileResponse:
    """A city and a state, both optional. Employers see them on a masked card
    and filter by them, so a city carrying digits or `@` is refused (422)."""
    return await service.set_location(session, ctx=user, payload=payload)


@router.put(
    "/profile/name",
    response_model=CandidateProfileResponse,
    dependencies=[CandidateOnly],
    summary="Set the candidate's name",
)
async def set_name(
    payload: NameRequest, user: CurrentUser, session: DbSession
) -> CandidateProfileResponse:
    """Asked at sign-up. Only an employer who opens the profile sees it, never
    a masked card. Digits and `@` are refused (422)."""
    return await service.set_full_name(session, ctx=user, payload=payload)


@router.get(
    "/profile/views",
    response_model=Page[ProfileView],
    dependencies=[CandidateOnly],
    summary="Which organisations viewed the candidate's profile",
)
async def profile_views(
    user: CurrentUser,
    session: DbSession,
    cursor: str | None = None,
    limit: Annotated[int | None, Query(ge=1, le=MAX_PAGE_SIZE)] = None,
) -> Page[ProfileView]:
    """One entry per organisation that opened the profile in the last 90 days,
    latest first: its name and when it last looked. Never which recruiter,
    and no count of opens. Not paywalled. A bad cursor is 422
    `invalid_cursor`."""
    return await service.profile_views(session, ctx=user, cursor=cursor, limit=limit)


# ---------------------------------------------------------------------------
# Recommended jobs, the home screen's two sections (2026-10-09)
# ---------------------------------------------------------------------------
# Paywalled like the board they are drawn from (R13), role guard first so an
# employer hears 403 rather than "pay us".
PayingCandidate = [CandidateOnly, Depends(require_active_subscription)]
SectionLength = Annotated[
    int | None,
    Query(ge=1, le=RECOMMENDATIONS_MAX, description=f"Default {RECOMMENDATIONS_DEFAULT}"),
]


@router.get(
    "/recommended-jobs/similar-to-applied",
    response_model=RecommendedJobs,
    dependencies=PayingCandidate,
    summary="Jobs like the ones the candidate recently applied to",
)
async def jobs_similar_to_applied(
    user: CurrentUser,
    session: DbSession,
    limit: SectionLength = None,
    eligible_only: bool = False,
) -> RecommendedJobs:
    """Matched on the skills, title words and places of the candidate's
    latest applications (withdrawn ones aside). Best match first; jobs
    already applied to never appear. `has_basis: false` with no
    applications yet. Each job carries `eligibility` as on the board, and
    never the threshold."""
    return await service.jobs_similar_to_applied(
        session, ctx=user, limit=limit, eligible_only=eligible_only
    )


@router.get(
    "/recommended-jobs/matching-profile",
    response_model=RecommendedJobs,
    dependencies=PayingCandidate,
    summary="Jobs that fit the candidate's career profile",
)
async def jobs_matching_profile(
    user: CurrentUser,
    session: DbSession,
    limit: SectionLength = None,
    eligible_only: bool = False,
    offset: Annotated[int, Query(ge=0, le=500)] = 0,
) -> RecommendedJobs:
    """Ranked by the job engine on the profile's skills (and the roles they
    imply), desired role, experience, preferred places, preferred salary,
    industry and education (`PUT /candidate/profile/details`), against each
    job's skills, title, description, responsibilities, location and work
    mode, salary, minimum education, industry and type. Best match first,
    with `match_reasons`; never a relevance number. Jobs already applied to
    never appear. `next_offset` pages further. `has_basis: false` until the
    profile names a skill or a role."""
    return await career_service.jobs_matching_profile(
        session, ctx=user, limit=limit, eligible_only=eligible_only, offset=offset
    )


@employer_router.get(
    "/candidates/{candidate_id}",
    response_model=RevealedCandidate,
    dependencies=Revealers,
    summary="Open one candidate's profile",
)
async def reveal_candidate(
    candidate_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> RevealedCandidate:
    """Name, contact details and the display score of one candidate, **audited**.

    Every call writes an audit row, re-opens included. Refusals: no access
    window (402 `access_window_expired`), unverified organisation (403
    `kyb_required`), too fast (429 `rate_limited`), the organisation's view
    cap (429 `view_cap_reached`, `params.window`), and a candidate employers
    cannot see (404 `candidate_not_found`). One candidate per request; there
    is no list form.
    """
    return await service.reveal_to_employer(
        session, ctx=user, candidate_id=candidate_id, request_id=get_request_id(request)
    )
