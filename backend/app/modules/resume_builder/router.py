"""resume_builder - HTTP layer

Build a resume from the onboarding answers, before payment.

Routes only. No business logic, no repository access.
import-linter enforces the second half of that sentence.

Every route requires a candidate's token and none is paywalled: this is the
step between the onboarding questions and the subscription screen.
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response

from app.core.deps import CANDIDATE, CurrentUser, DbSession, require_role
from app.modules.resume_builder import service
from app.modules.resume_builder.schemas import (
    DraftRequest,
    DraftResponse,
    FromResumeRequest,
    FromResumeResponse,
    PointsResponse,
    PolishResponse,
    PreviewRequest,
    PreviewResponse,
    PushResponse,
    SkillNames,
    TemplatesResponse,
)

router = APIRouter()

CandidateOnly = Depends(require_role(CANDIDATE))


@router.get(
    "/templates",
    response_model=TemplatesResponse,
    dependencies=[CandidateOnly],
    summary="The resume layouts, fonts and accent colours",
)
async def list_templates() -> TemplatesResponse:
    return service.templates()


@router.get(
    "/skills",
    response_model=SkillNames,
    dependencies=[CandidateOnly],
    summary="Skill names matching what has been typed",
)
async def suggest_skills(
    session: DbSession, q: Annotated[str, Query(max_length=80)] = ""
) -> SkillNames:
    return await service.skill_suggestions(session, query=q)


@router.get(
    "/draft",
    response_model=DraftResponse,
    dependencies=[CandidateOnly],
    summary="The resume being built, or a first draft from the onboarding answers",
)
async def get_draft(user: CurrentUser, session: DbSession) -> DraftResponse:
    """`saved: false` means nothing is stored yet: the content is filled in
    from the career profile, field by field, and saving stores it."""
    return await service.get_draft(session, ctx=user)


@router.put(
    "/draft",
    response_model=DraftResponse,
    dependencies=[CandidateOnly],
    summary="Save the resume being built (autosave)",
)
async def save_draft(user: CurrentUser, session: DbSession, payload: DraftRequest) -> DraftResponse:
    return await service.save_draft(session, ctx=user, payload=payload)


@router.post(
    "/draft/from-resume",
    response_model=FromResumeResponse,
    dependencies=[CandidateOnly],
    summary="Start a draft from the chosen resume version",
)
async def from_resume(
    user: CurrentUser, session: DbSession, payload: FromResumeRequest
) -> FromResumeResponse:
    return await service.from_resume(session, ctx=user, payload=payload)


@router.post(
    "/draft/reset",
    response_model=DraftResponse,
    dependencies=[CandidateOnly],
    summary="Start the draft again from the onboarding answers",
)
async def reset_draft(user: CurrentUser, session: DbSession) -> DraftResponse:
    """Keeps the template. Edits never write back to the profile, so this is
    how a changed profile reaches the draft."""
    return await service.reset_draft(session, ctx=user)


@router.post(
    "/draft/keep",
    response_model=DraftResponse,
    dependencies=[CandidateOnly],
    summary="Keep the draft as it is although a newer CV exists",
)
async def keep_draft(user: CurrentUser, session: DbSession) -> DraftResponse:
    """The other answer to `out_of_date` (the first is `/draft/reset`). The
    content is unchanged; the editor stops offering that CV."""
    return await service.keep_draft(session, ctx=user)


@router.post(
    "/points",
    response_model=PointsResponse,
    dependencies=[CandidateOnly],
    summary="Three ways to improve the resume being built",
)
async def points(user: CurrentUser, session: DbSession) -> PointsResponse:
    """For a typed or edited resume; an upload has its points already. Save
    first. `UNAVAILABLE` never stops anything: say so and carry on."""
    return await service.points(session, ctx=user)


@router.post(
    "/polish",
    response_model=PolishResponse,
    dependencies=[CandidateOnly],
    summary="Turn what they typed about their work into resume lines",
)
async def polish(user: CurrentUser, session: DbSession) -> PolishResponse:
    """Save first, ask, and put the lines in the draft yourself. A job's lines
    are its `highlights` and its `description` is emptied; a project's lines
    are its `description`, one per line."""
    return await service.polish(session, ctx=user)


@router.post(
    "/preview",
    response_model=PreviewResponse,
    dependencies=[CandidateOnly],
    summary="Draw a draft in a template, without saving it",
)
async def preview(
    user: CurrentUser, session: DbSession, payload: PreviewRequest
) -> PreviewResponse:
    """The editor's right-hand pane. Pages come back as base64 PNG; call it
    a moment after typing stops, not on every key."""
    return await service.preview(session, ctx=user, payload=payload)


@router.post(
    "/download",
    dependencies=[CandidateOnly],
    response_class=Response,
    responses={200: {"content": {"application/pdf": {}}, "description": "The resume as a PDF"}},
    summary="Download the saved draft as a PDF (counted)",
)
async def download(user: CurrentUser, session: DbSession) -> Response:
    """The saved draft, not the editor's state: save first. Each download is
    recorded for the console's follow-up list."""
    document, filename = await service.download(session, ctx=user)
    return Response(
        content=document,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


@router.post(
    "/push",
    response_model=PushResponse,
    dependencies=[CandidateOnly],
    summary="Use the saved draft as my resume",
)
async def push(
    user: CurrentUser,
    session: DbSession,
    resolution: Literal["draft", "profile"] | None = None,
    expected_updated_at: datetime | None = None,
) -> PushResponse:
    """Creates an unconfirmed resume version with the PDF as its file and
    links it from the career profile. Nothing is scored until the candidate
    pays and confirms the version
    (`POST /candidate/resume/versions/{id}/confirm`)."""
    return await service.push(
        session, ctx=user, resolution=resolution, expected_updated_at=expected_updated_at
    )
