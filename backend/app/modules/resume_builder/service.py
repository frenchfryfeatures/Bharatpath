"""resume_builder - business rules and transaction boundaries

The "generate a resume" path of onboarding (2026-10-13). After the onboarding
questions and before payment, a candidate either uploads a CV or builds one
here: picks a template, a font and an accent colour, chooses whether their
profile photo is printed, edits a draft filled in from their answers, and
downloads it or makes it their resume ("push"). Since 2026-12-03 the
layouts are drawn by `resume-renderer` (Reactive Resume's renderer, see
`rendering`).

**No model is called here.** The first draft is the candidate's own CV as
the review screen shows it -- the structured view written when it was read
-- with the onboarding answers in its gaps, or the answers alone for someone
with no CV read (`domain.prefill`). The templates print what is in the draft.

**Nothing here scores.** A push creates an unconfirmed `BUILDER` resume
version, exactly as an upload creates an unconfirmed `UPLOAD` one, and the
confirm gate (`POST /candidate/resume/versions/{id}/confirm`, paid) is what
starts scoring. The version carries the rendered PDF as its file, so an
employer who opens the candidate receives the document the candidate saw.

Nothing here is paywalled: it happens before payment, by design.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import Callable
from datetime import datetime
from typing import Any, Final, Literal

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import connection_given_back
from app.core.errors import (
    AppError,
    ConflictError,
    NotFoundError,
    PermissionDeniedError,
    RateLimitedError,
    ValidationError,
)
from app.core.ratelimit import enforce
from app.core.tenant import TenantContext
from app.modules.candidate import career_service, professional, records
from app.modules.candidate import service as candidate_service
from app.modules.candidate.records import CareerRecords
from app.modules.discovery import service as discovery_service
from app.modules.discovery.domain import option_key
from app.modules.identity import service as identity_service
from app.modules.profile_images import service as photo_service
from app.modules.resume import domain as resume_domain
from app.modules.resume import points as resume_points
from app.modules.resume import service as resume_service
from app.modules.resume.points import ResumePoint
from app.modules.resume.structuring import StructuredResume, structured_view
from app.modules.resume.vocabulary import SKILLS as KNOWN_SKILLS
from app.modules.resume_builder import domain, rendering, repository
from app.modules.resume_builder.models import ResumeBuilderDraft
from app.modules.resume_builder.schemas import (
    AccentInfo,
    DraftRequest,
    DraftResponse,
    DraftStyle,
    FontInfo,
    FromResumeRequest,
    FromResumeResponse,
    PointsResponse,
    PreviewRequest,
    PreviewResponse,
    PushResponse,
    SkillNames,
    TemplateInfo,
    TemplatesResponse,
)


class DraftMissingError(NotFoundError):
    code = "resume_builder_draft_missing"
    title = "Save the resume before downloading or using it"


class DraftTooLongError(ValidationError):
    code = "resume_builder_too_long"
    title = "This resume is longer than a resume can be"


class PersonalDetailError(ValidationError):
    code = "resume_builder_personal_detail"
    title = "Date of birth, age, gender, marital status and family details are not shown"


class InvalidDateError(ValidationError):
    code = "resume_builder_invalid_date"
    title = "Use valid dates in order with year, month or day precision"


class InvalidPhoneError(ValidationError):
    code = "resume_builder_invalid_phone"
    title = "Enter a valid 10-digit Indian mobile number"


class DraftIncompleteError(AppError):
    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    code = "resume_builder_incomplete"
    title = "Add your name and at least one job, qualification or skill"


class ApprovalIncompleteError(DraftIncompleteError):
    """Onboarding also counts an internship and a project (the client, 2026-12-28)."""

    code = "resume_details_missing"
    title = "Add your name and at least one job, internship, project, qualification or skill"


def _candidate(ctx: TenantContext) -> None:
    if ctx.tenant_id is not None or ctx.role != "CANDIDATE":
        raise PermissionDeniedError()


#: How many names the skills box lists (2026-12-12), chosen from at most this
#: many catalogue matches.
SKILL_SUGGESTIONS: Final = 8
SKILL_OPTION_POOL: Final = 100


async def skill_suggestions(session: AsyncSession, *, query: str) -> SkillNames:
    """The employer filter's skill catalogue and the spellings the review
    screen knows; `domain.skill_suggestions` decides which to offer."""
    key = option_key(query)
    if not key:
        return SkillNames(items=[])
    spellings = [skill for skill in KNOWN_SKILLS if key in option_key(skill)]
    return SkillNames(
        items=domain.skill_suggestions(
            key,
            catalogued=await discovery_service.skill_options_matching(
                session, query=key, limit=SKILL_OPTION_POOL
            ),
            holders=await discovery_service.skill_options_holding(session, spellings),
            spellings=spellings,
            limit=SKILL_SUGGESTIONS,
        )
    )


def templates() -> TemplatesResponse:
    return TemplatesResponse(
        templates=[
            TemplateInfo.model_validate(
                {
                    "key": t.key,
                    "name": t.name,
                    "description": t.description,
                    "columns": t.columns,
                    "supports_photo": t.supports_photo,
                    "font": t.font,
                    "accent": t.accent,
                }
            )
            for t in domain.TEMPLATES
        ],
        default=domain.DEFAULT_TEMPLATE,
        version=domain.TEMPLATES_VERSION,
        fonts=[
            FontInfo.model_validate({"family": f.family, "category": f.category})
            for f in domain.FONTS
        ],
        accents=[
            AccentInfo.model_validate({"key": a.key, "name": a.name, "hex": a.hex})
            for a in domain.ACCENTS
        ],
    )


# ---------------------------------------------------------------------------
# The draft
# ---------------------------------------------------------------------------
async def onboarding_draft(session: AsyncSession, ctx: TenantContext) -> ResumeBuilderDraft | None:
    """Only the stored draft. A prefilled first screen is not a saved answer."""
    _candidate(ctx)
    return await repository.get_draft(session, user_id=ctx.user_id)


async def get_draft(session: AsyncSession, *, ctx: TenantContext) -> DraftResponse:
    """The stored draft, or a first one filled in from the onboarding answers
    and not yet stored. Reading never writes."""
    _candidate(ctx)
    row = await repository.get_draft(session, user_id=ctx.user_id)
    if row is None:
        career = await career_service.get_details(session, ctx=ctx)
        first = await _prefilled(session, ctx)
        return DraftResponse(
            profile_revision=career.updated_at or "empty",
            template_key=domain.DEFAULT_TEMPLATE,
            content=first,
            records=await _records(session, ctx, first),
            saved=False,
            photo_available=await photo_service.has_own_photo(session, ctx=ctx),
        )
    response = await _synced_response(session, ctx, row)
    if not domain.is_masked_phone(response.content.contacts.phone):
        return response
    content = await _replace_masked_phone(session, ctx, response.content.model_dump(mode="json"))
    return response.model_copy(
        update={
            "content": StructuredResume.model_validate(content),
            "saved": False,
            "pushed_is_current": False,
        }
    )


async def save_draft(
    session: AsyncSession, *, ctx: TenantContext, payload: DraftRequest
) -> DraftResponse:
    _candidate(ctx)
    await career_service.lock_profile(session, ctx)
    if payload.expected_profile_revision and not payload.expected_updated_at:
        career = await career_service.get_details(session, ctx=ctx)
        if (career.updated_at or "empty") != payload.expected_profile_revision:
            raise ConflictError(
                code="profile_changed",
                title="Your profile changed. Reopen the builder before saving.",
            )
    current = await repository.get_draft(session, user_id=ctx.user_id, lock=True)
    if "expected_updated_at" in payload.model_fields_set:
        if current and not payload.expected_updated_at:
            raise ConflictError(
                code="draft_changed", title="A draft was saved elsewhere. Reopen the builder."
            )
        check_revision(current, payload.expected_updated_at)
    content = await _replace_masked_phone(session, ctx, _checked(payload.content))
    # Installed clients and profile rebases have no screen number to send.
    step = payload.quick_step
    if current and "quick_step" not in payload.model_fields_set:
        step = current.quick_step
    beside = payload.records is not None and await career_service.save_records(
        session, ctx, payload.records, content
    )
    if (
        current
        and not beside
        and current.quick_step == step
        and current.template_key == payload.template_key
        and current.content == content
        and (
            payload.style is None or DraftStyle.model_validate(current.style or {}) == payload.style
        )
    ):
        return await _synced_response(session, ctx, current)
    row = await repository.save_draft(
        session,
        user_id=ctx.user_id,
        template_key=payload.template_key,
        content=content,
        style=_style(payload.style),
        quick_step=step,
    )
    return await _synced_response(session, ctx, row)


async def from_resume(
    session: AsyncSession, *, ctx: TenantContext, payload: FromResumeRequest
) -> FromResumeResponse:
    """Import only the selected version, regardless of the published resume."""
    _candidate(ctx)
    await career_service.lock_profile(session, ctx)
    version = await resume_service.get_version_for_profile(
        session, user_id=ctx.user_id, resume_version_id=payload.resume_version_id
    )
    view, status = structured_view(version.parsed)
    if not view or status != "READY":
        return FromResumeResponse(readable=False)
    current = await repository.get_draft(session, user_id=ctx.user_id, lock=True)
    if current and not payload.replace:
        if current.quick_step or current.source_hash != domain.content_hash(current.content):
            raise ConflictError(
                code="draft_has_answers",
                title="Choose whether to keep your draft or use this resume.",
            )
        if current.source_version_id == version.id:
            return FromResumeResponse(readable=True, draft=await _response(session, ctx, current))

    record = version.parsed.get("structured_resume") or {}
    points = record.get("points")
    content, points = domain.latest_study_first(_checked(await opening(session, ctx, view)), points)
    await career_service.clear_draft_conflicts(session, ctx)
    await repository.save_draft(
        session,
        user_id=ctx.user_id,
        template_key=current.template_key if current else domain.DEFAULT_TEMPLATE,
        content=content,
        style=_nothing_hidden(current.style if current else None),
    )
    await repository.set_source(
        session,
        user_id=ctx.user_id,
        version_id=version.id,
        source_hash=domain.content_hash(content),
        replace=True,
        points=points,
        points_for=domain.points_hash(content) if points else None,
    )
    await career_service.open_studies(session, ctx, content)
    row = await repository.get_draft(session, user_id=ctx.user_id)
    assert row is not None
    return FromResumeResponse(readable=True, draft=await _response(session, ctx, row))


async def opening(session: AsyncSession, ctx: TenantContext, view: Any) -> dict[str, Any]:
    """What the draft holds when this resume is opened: everything it says,
    and in its gaps what they typed. An earlier resume's facts fill no gap."""
    profile = await candidate_service.get_profile(session, ctx=ctx)
    career = await career_service.get_details(session, ctx=ctx)
    answers = career.details.model_dump(mode="json")
    if await career_service.resume_gave_facts(
        session, ctx, await candidate_service.approved_resume(session, ctx=ctx)
    ):
        answers = {"phone": career.details.phone}
    doc = domain.prefill(
        full_name=profile.full_name or "",
        email=await identity_service.email_of(session, user_id=ctx.user_id) or "",
        details=answers,
        resume=view.model_dump(mode="json"),
    )
    return domain.with_languages(doc, await career_service.own_typed_languages(session, ctx=ctx))


def _nothing_hidden(style: dict[str, Any] | None) -> dict[str, Any] | None:
    """ "Check your details" shows every section, so none is left out of what
    they approve there. The font, the colour and the order stay."""
    if not style or not (style.get("hidden_sections") or style.get("hidden_projects")):
        return None
    return {**style, "hidden_sections": [], "hidden_projects": []}


async def reset_draft(
    session: AsyncSession, *, ctx: TenantContext, source: Literal["RESUME", "PROFILE"] = "RESUME"
) -> DraftResponse:
    """Replace private edits with the published profile.

    Before anything is published, `RESUME` reads their uploaded CV again and
    `PROFILE` takes what the profile's own pages show."""
    _candidate(ctx)
    await career_service.lock_profile(session, ctx)
    current = await repository.get_draft(session, user_id=ctx.user_id)
    template_key = current.template_key if current is not None else domain.DEFAULT_TEMPLATE
    content = _checked(
        await _of_the_profile(session, ctx, current)
        if source == "PROFILE"
        else await _prefilled(session, ctx)
    )
    await career_service.clear_draft_conflicts(session, ctx)
    await repository.save_draft(
        session, user_id=ctx.user_id, template_key=template_key, content=content
    )
    await repository.set_source(
        session, user_id=ctx.user_id, version_id=None, source_hash=None, replace=True
    )
    row = await repository.get_draft(session, user_id=ctx.user_id)
    assert row is not None  # just written in this transaction
    return await _response(session, ctx, row)


async def keep_draft(session: AsyncSession, *, ctx: TenantContext) -> DraftResponse:
    """Keep the draft as it is although a newer CV exists: the answer to
    `out_of_date` that is not a refill. The content does not change; the
    draft stops reporting that CV, and reports the next one."""
    _candidate(ctx)
    await career_service.lock_profile(session, ctx)
    if await repository.get_draft(session, user_id=ctx.user_id) is None:
        raise DraftMissingError()
    await repository.mark_synced(session, user_id=ctx.user_id)
    row = await repository.get_draft(session, user_id=ctx.user_id)
    assert row is not None
    return await _response(session, ctx, row)


# ---------------------------------------------------------------------------
# Drawing it
# ---------------------------------------------------------------------------
async def preview(
    session: AsyncSession, *, ctx: TenantContext, payload: PreviewRequest
) -> PreviewResponse:
    """The editor's right-hand pane: the content and style as sent, saved or
    not. Writes no row."""
    _candidate(ctx)
    await enforce("resume_builder.preview", subject=str(ctx.user_id))
    content = _checked(payload.content)
    style = _style(payload.style) or {}
    content = visible(content, style)
    picture = await _picture(session, ctx, payload.template_key, style)
    view = await _view(session, content)
    async with connection_given_back(session):
        pages, count = await rendering.preview(
            payload.template_key, view, style=style, picture=picture
        )
    return PreviewResponse(pages=pages, mime="image/png", page_count=count)


async def points(session: AsyncSession, *, ctx: TenantContext) -> PointsResponse:
    """Three points on the saved draft. The AI is asked only when it changed
    since, and nothing that goes wrong here may stop somebody finishing."""
    _candidate(ctx)
    row = await repository.get_draft(session, user_id=ctx.user_id)
    if row is None or "experience" in domain.missing_for_approval(row.content):
        return PointsResponse(status="UNAVAILABLE")
    content, asked = dict(row.content), row.updated_at
    said = domain.points_hash(content)
    if row.points and row.points_for == said:
        return PointsResponse(status="READY", points=_points(row))
    try:
        await enforce("resume.points", subject=str(ctx.user_id))
        async with connection_given_back(session):
            found = await resume_points.suggest(domain.filled(content))
    except (RateLimitedError, resume_points.SuggestionsUnavailable):
        return PointsResponse(status="UNAVAILABLE")
    if not found:
        return PointsResponse(status="UNAVAILABLE")
    found = [{**point, "entry": _place(content, point)} for point in found]
    # An edit made meanwhile leaves them unsaved: they are about the old words.
    await repository.keep_beside(
        session, user_id=ctx.user_id, asked=asked, points=found, points_for=said
    )
    return PointsResponse(
        status="READY", points=[ResumePoint.model_validate(point) for point in found]
    )


def _place(content: dict[str, Any], point: dict[str, Any]) -> int | None:
    """Where the draft holds the entry a point is about: the AI was not shown
    the empty ones."""
    shown: int | None = point["entry"]
    if shown is None or point["section"] not in domain.ENTRIES:
        return shown
    rows: list[dict[str, Any]] = content[point["section"]]
    return [i for i, row in enumerate(rows) if domain.says_something(row)][shown]


def _points(row: ResumeBuilderDraft) -> list[ResumePoint]:
    return [ResumePoint.model_validate(point) for point in row.points or []]


async def download(session: AsyncSession, *, ctx: TenantContext) -> tuple[bytes, str]:
    """The saved draft as a PDF, and a filename for it. **Every download is
    counted**: the console's follow-up list is built on who downloaded and
    did not pay. The saved draft rather than the editor's state, so what is
    counted is what was stored."""
    _candidate(ctx)
    await enforce("resume_builder.export", subject=str(ctx.user_id))
    row = await repository.get_draft(session, user_id=ctx.user_id)
    if row is None:
        raise DraftMissingError()
    content = await _replace_masked_phone(session, ctx, _checked(row.content))
    _check_export_phone(content)
    content = visible(content, row.style)
    picture = await _picture(session, ctx, row.template_key, row.style)
    view = await _view(session, content)
    async with connection_given_back(session):
        document = await rendering.pdf(row.template_key, view, style=row.style, picture=picture)
    await repository.record_download(session, user_id=ctx.user_id)
    return document, _filename(content)


async def push(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    resolution: Literal["draft", "profile"] | None = None,
    expected_updated_at: datetime | None = None,
    approving: bool = False,
) -> PushResponse:
    """Make the saved draft the candidate's resume.

    A new `BUILDER` version, with the PDF as its file, linked from the career
    profile. Unconfirmed: no score until the candidate confirms it, which
    needs a subscription. An unchanged draft returns the version it already
    became rather than writing an identical one.

    `approving` is the end of onboarding: its own minimum, and its own rule
    for what reaches the profile (`career_service.publish_facts`).
    """
    _candidate(ctx)
    await enforce("resume_builder.export", subject=str(ctx.user_id))
    await career_service.lock_profile(session, ctx)
    career = await career_service.get_details(session, ctx=ctx)
    base = await career_service.master(session, ctx, career, answers_only=approving)
    # Locked: two taps on "use this resume" must not write two versions.
    row = await repository.get_draft(session, user_id=ctx.user_id, lock=True)
    if row is None:
        raise DraftMissingError()
    check_revision(row, expected_updated_at)
    if career.draft_conflicts:
        if not resolution:
            raise ConflictError(
                code="draft_conflict",
                title="Choose which changes to use for the conflicting sections.",
            )
        if resolution == "profile":
            merged = {**row.content, **{k: base[k] for k in career.draft_conflicts}}
            row = await repository.save_draft(
                session, user_id=ctx.user_id, template_key=row.template_key, content=merged
            )
    look = {"template_key": row.template_key, "style": row.style}
    original = _checked(row.content)
    content = await _replace_masked_phone(session, ctx, original)
    _check_export_phone(content)
    enough = domain.missing_for_approval if approving else domain.missing_for_push
    missing = enough(content)
    if missing:
        refused = ApprovalIncompleteError if approving else DraftIncompleteError
        raise refused(params={"fields": missing})

    if content is not original:
        row = await repository.save_draft(
            session, user_id=ctx.user_id, template_key=row.template_key, content=content
        )
    elif (
        not career.draft_conflicts
        and career.resume_version_id == row.pushed_version_id
        and row.pushed_version_id is not None
        and _pushed_is_current(row)
    ):
        existing = await resume_service.get_version_for_profile(
            session, user_id=ctx.user_id, resume_version_id=row.pushed_version_id
        )
        if approving:
            # Built before a profile kept what its resume says.
            await career_service.publish_facts(session, ctx, base, content, look, approving=True)
        await career_service.attach_resume(
            session,
            ctx=ctx,
            resume_version_id=existing.id,
            resume_file_id=existing.resume_file_id,
            resume_filename=_filename(content),
        )
        return PushResponse(
            resume_version_id=existing.id,
            resume_file_id=existing.resume_file_id,
            created=False,
            confirmed=existing.confirmed_at is not None,
        )

    version = await render_version(
        session, ctx, content, row.template_key, row.style, enough=enough
    )
    await career_service.publish_facts(
        session,
        ctx,
        base,
        content,
        look,
        approving=approving,
    )
    await career_service.attach_resume(
        session,
        ctx=ctx,
        resume_version_id=version.id,
        resume_file_id=version.resume_file_id,
        resume_filename=_filename(content),
    )
    await repository.record_push(session, user_id=ctx.user_id, resume_version_id=version.id)
    return PushResponse(
        resume_version_id=version.id, resume_file_id=version.resume_file_id, created=True
    )


# ---------------------------------------------------------------------------
def check_revision(row: ResumeBuilderDraft | None, expected: datetime | None) -> None:
    if expected and (not row or row.updated_at != expected):
        raise ConflictError(
            code="draft_changed", title="Your draft changed. Reopen the builder before saving."
        )


def visible(doc: dict[str, Any], style: dict[str, Any] | None) -> dict[str, Any]:
    look = DraftStyle.model_validate(style or {})
    result = domain.filled(doc)
    for key in look.hidden_sections:
        result[key] = "" if key == "summary" else []
    if look.hidden_projects:
        result["projects"] = [
            p for p in result["projects"] if p["name"] not in look.hidden_projects
        ]
    return result


async def _view(session: AsyncSession, content: dict[str, Any]) -> dict[str, Any]:
    """What is drawn. The order is for the page: the draft keeps its own."""
    return domain.template_view(await resume_service.printed(session, content))


async def follow_published(
    session: AsyncSession, ctx: TenantContext, doc: dict[str, Any], version_id: uuid.UUID
) -> None:
    """A draft that says exactly what was just saved starts from that version,
    so onboarding has nothing more to ask about it."""
    row = await repository.get_draft(session, user_id=ctx.user_id, lock=True)
    if row is None:
        return
    said = domain.content_hash(row.content)
    if said == domain.content_hash(doc):
        await repository.set_source(
            session, user_id=ctx.user_id, version_id=version_id, source_hash=said
        )


async def settled_on(
    session: AsyncSession, ctx: TenantContext, version_id: uuid.UUID | None
) -> bool:
    """Whether the draft holds nothing to check beyond this approved version."""
    row = await repository.get_draft(session, user_id=ctx.user_id) if version_id else None
    return (
        row is not None
        and row.source_version_id == version_id
        and row.source_hash == domain.content_hash(row.content)
    )


async def start_from(session: AsyncSession, ctx: TenantContext, version_id: uuid.UUID) -> None:
    """The draft as it stands now belongs to this version."""
    row = await repository.get_draft(session, user_id=ctx.user_id, lock=True)
    if row:
        await repository.set_source(
            session,
            user_id=ctx.user_id,
            version_id=version_id,
            source_hash=domain.content_hash(row.content),
        )


async def replace_content(session: AsyncSession, ctx: TenantContext, doc: dict[str, Any]) -> None:
    """The document as approved, all of it, in the template already chosen."""
    row = await repository.get_draft(session, user_id=ctx.user_id, lock=True)
    style = _nothing_hidden(row.style if row else None)
    if row is None or row.content != doc or style:
        await repository.save_draft(
            session,
            user_id=ctx.user_id,
            template_key=row.template_key if row else domain.DEFAULT_TEMPLATE,
            content=doc,
            style=style,
        )


async def working_copy(
    session: AsyncSession, ctx: TenantContext
) -> tuple[dict[str, Any], ResumeBuilderDraft | None]:
    """The draft, or what a first one would hold."""
    row = await repository.get_draft(session, user_id=ctx.user_id, lock=True)
    content = row.content if row else await _prefilled(session, ctx)
    return professional.checked(content), row


async def save_working_copy(
    session: AsyncSession,
    ctx: TenantContext,
    doc: dict[str, Any],
    row: ResumeBuilderDraft | None,
    unread: datetime | None,
) -> None:
    """The profile's lists saved where they are kept until something is
    published. `unread`: just before an upload that must stay on offer."""
    await repository.save_draft(
        session,
        user_id=ctx.user_id,
        template_key=row.template_key if row else domain.DEFAULT_TEMPLATE,
        content=doc,
        quick_step=row.quick_step if row else None,
    )
    if unread:
        await repository.mark_synced(session, user_id=ctx.user_id, at=unread)


async def draft_look(session: AsyncSession, ctx: TenantContext) -> dict[str, Any]:
    row = await repository.get_draft(session, user_id=ctx.user_id)
    return {
        "template_key": row.template_key if row else domain.DEFAULT_TEMPLATE,
        "style": row.style if row else None,
    }


def check_size(doc: dict[str, Any]) -> None:
    if len(json.dumps(doc, ensure_ascii=False)) > domain.MAX_CONTENT_CHARS:
        raise DraftTooLongError(params={"max_chars": domain.MAX_CONTENT_CHARS})


async def has_draft(session: AsyncSession, ctx: TenantContext) -> bool:
    return await repository.get_draft(session, user_id=ctx.user_id) is not None


async def restore_draft(
    session: AsyncSession,
    ctx: TenantContext,
    base: dict[str, Any],
    doc: dict[str, Any],
    look: dict[str, Any],
    version_id: Any,
) -> list[str]:
    """Restore published styling for clean drafts, retaining unpublished work."""
    row = await repository.get_draft(session, user_id=ctx.user_id, lock=True)
    if row and not _pushed_is_current(row):
        return await rebase_draft(session, ctx, base, doc, None)
    if not look and not row:
        return []
    await repository.save_draft(
        session,
        user_id=ctx.user_id,
        template_key=look.get("template_key", domain.DEFAULT_TEMPLATE),
        content=domain.printable(doc),
        style=look.get("style") or {},
    )
    await repository.mark_synced(session, user_id=ctx.user_id)
    if look:
        await repository.record_push(session, user_id=ctx.user_id, resume_version_id=version_id)
    return []


async def rebase_draft(
    session: AsyncSession,
    ctx: TenantContext,
    base: dict[str, Any],
    doc: dict[str, Any],
    version_id: Any,
) -> list[str]:
    row = await repository.get_draft(session, user_id=ctx.user_id, lock=True)
    if row is None:
        return []
    clean = _pushed_is_current(row)
    draft = professional.checked(row.content)
    merged, conflicts = professional.rebase(base, doc, draft)
    if conflicts:
        # An entry left empty is nothing to choose between.
        merged, conflicts = professional.rebase(base, doc, domain.filled(draft))
    await repository.save_draft(
        session,
        user_id=ctx.user_id,
        template_key=row.template_key,
        content=merged,
        quick_step=row.quick_step,
    )
    await repository.mark_synced(session, user_id=ctx.user_id)
    if clean and version_id and domain.filled(merged) == domain.filled(doc):
        await repository.record_push(session, user_id=ctx.user_id, resume_version_id=version_id)
    return conflicts


async def render_version(
    session: AsyncSession,
    ctx: TenantContext,
    doc: dict[str, Any],
    template_key: str,
    style: dict[str, Any] | None,
    *,
    enough: Callable[[dict[str, Any]], list[str]] = domain.missing_for_approval,
) -> Any:
    content = visible(_checked(doc), style)
    _check_export_phone(content)
    missing = enough(content)
    if missing:
        raise DraftIncompleteError(params={"fields": missing})
    picture = await _picture(session, ctx, template_key, style)
    look = domain.resolved_style(template_key, style)
    view = await _view(session, content)
    document = await rendering.pdf(template_key, view, style=style, picture=picture)
    version = await resume_service.create_builder_version(
        session,
        user_id=ctx.user_id,
        fields=domain.scoring_fields(content),
        structured=content,
        pdf=document,
        extractor={
            "parser": domain.PARSER,
            "parser_version": domain.PARSER_VERSION,
            "template_key": template_key,
            "templates_version": domain.TEMPLATES_VERSION,
            **(
                {
                    k: style[k]
                    for k in ("section_order", "sidebar_sections", "two_columns")
                    if k in style
                }
                if style and style.get("section_order")
                else {}
            ),
            "font": look["font"],
            "accent": look["accent"],
            # Whether this PDF carries the photo: an employer who opens it
            # sees it, so the record says so (2026-12-03).
            "photo_printed": picture is not None,
        },
        filename=_filename(content),
    )
    return version


async def _prefilled(session: AsyncSession, ctx: TenantContext) -> dict[str, Any]:
    profile = await candidate_service.get_profile(session, ctx=ctx)
    career = await career_service.get_details(session, ctx=ctx)
    if career.professional is not None:
        return domain.printable(career.professional)
    email = await identity_service.email_of(session, user_id=ctx.user_id)
    first = domain.prefill(
        full_name=profile.full_name or "",
        email=email or "",
        details=career.details.model_dump(mode="json"),
        resume=await _read_cv(session, ctx),
    )
    return domain.with_languages(first, await career_service.own_typed_languages(session, ctx=ctx))


async def _of_the_profile(
    session: AsyncSession, ctx: TenantContext, draft: ResumeBuilderDraft | None
) -> dict[str, Any]:
    career = await career_service.get_details(session, ctx=ctx)
    if career.professional is not None:
        return domain.printable(career.professional)
    profile = await candidate_service.get_profile(session, ctx=ctx)
    answers = domain.prefill(
        full_name=profile.full_name or "",
        email=await identity_service.email_of(session, user_id=ctx.user_id) or "",
        details=career.details.model_dump(mode="json"),
    )
    kept = draft.content if draft is not None else await _prefilled(session, ctx)
    return domain.from_profile(kept, answers)


async def _read_cv(session: AsyncSession, ctx: TenantContext) -> dict[str, Any] | None:
    """Their newest CV as the review screen shows it, or None.

    Only a CV read from text: a form-built version holds no more than the
    answers, and a built one is this builder's own output. Within that CV's
    chain the newest view wins (a correction is structured afresh); an older,
    different CV is never used in its place. A version read before
    structuring existed (2026-10-06) has no view -- nothing is read again
    here, so the builder calls no model.
    """
    versions = [
        v for v, _superseded in await resume_service.list_versions(session, user_id=ctx.user_id)
    ]
    by_id = {v.id: v for v in versions}
    primary = await resume_service.saved_primary(session, user_id=ctx.user_id)
    version = (
        primary
        if primary and _read_from_text(primary)
        else next((v for v in versions if _read_from_text(v)), None)
    )
    while version is not None and _read_from_text(version):
        structured, structured_status = structured_view(version.parsed)
        if structured is not None and structured_status == "READY":
            return structured.model_dump(mode="json")
        version = by_id.get(version.supersedes_id)
    return None


def _read_from_text(version: Any) -> bool:
    parsed = version.parsed
    return (
        version.source != "BUILDER"
        and isinstance(parsed, dict)
        and isinstance(parsed.get("raw_text"), str)
    )


def _checked(content: StructuredResume | dict[str, Any]) -> dict[str, Any]:
    """The content as stored, after the rules the schema cannot express."""
    doc = (
        content
        if isinstance(content, StructuredResume)
        else StructuredResume.model_validate(content)
    ).model_dump(mode="json")
    check_size(doc)
    personal = domain.personal_detail_fields(doc, stored=isinstance(content, dict))
    if personal:
        raise PersonalDetailError(params={"fields": personal})
    dates = domain.malformed_date_fields(doc)
    if dates:
        raise InvalidDateError(params={"fields": dates})
    return doc


async def _replace_masked_phone(
    session: AsyncSession, ctx: TenantContext, content: dict[str, Any]
) -> dict[str, Any]:
    contacts = content["contacts"]
    if not domain.is_masked_phone(contacts["phone"]):
        return content
    career = await career_service.get_details(session, ctx=ctx)
    phone = domain.indian_mobile(career.details.phone or "")
    return {**content, "contacts": {**contacts, "phone": phone}}


def _check_export_phone(content: dict[str, Any]) -> None:
    phone = content["contacts"]["phone"]
    if phone.strip() and not domain.indian_mobile(phone):
        raise InvalidPhoneError()


def _pushed_is_current(row: ResumeBuilderDraft) -> bool:
    return row.pushed_at is not None and row.pushed_at >= row.updated_at


async def _synced_response(
    session: AsyncSession, ctx: TenantContext, row: ResumeBuilderDraft
) -> DraftResponse:
    """The draft, and whether a CV arrived that it has not caught up with.

    **Only a CV read from text counts** (`resume.service.newest_text_version`):
    that is what a refill draws from (`_read_cv`). A version this builder
    pushed is the draft itself, and a form-built one (completing the profile
    writes one) holds only the answers the draft already started from --
    counting either would ask the candidate to refill from what they have.
    """
    response = await _response(session, ctx, row)
    if (await career_service.get_details(session, ctx=ctx)).professional is not None:
        return response
    newest = await resume_service.newest_text_version(session, user_id=row.user_id)
    if newest is None or newest[1] <= row.synced_at:
        return response
    version_id, created_at = newest
    return response.model_copy(
        update={
            "out_of_date": True,
            "newer_resume_version_id": version_id,
            "newer_resume_at": created_at,
        }
    )


async def _records(session: AsyncSession, ctx: TenantContext, doc: dict[str, Any]) -> CareerRecords:
    return records.fitted(await career_service.get_records(session, ctx), professional.checked(doc))


async def _response(
    session: AsyncSession, ctx: TenantContext, row: ResumeBuilderDraft
) -> DraftResponse:
    """The stored draft. `out_of_date` is left False: a response from an
    action that just caught the draft up (refill, keep) has nothing newer."""
    content = StructuredResume.model_validate(row.content)
    return DraftResponse(
        records=await _records(session, ctx, content.model_dump(mode="json")),
        points=_points(row),
        points_current=bool(row.points) and row.points_for == domain.points_hash(row.content),
        quick_step=row.quick_step,
        template_key=row.template_key,
        content=content,
        style=DraftStyle.model_validate(row.style or {}),
        photo_available=await photo_service.has_own_photo(session, ctx=ctx),
        saved=True,
        updated_at=row.updated_at,
        draft_conflicts=(await career_service.get_details(session, ctx=ctx)).draft_conflicts,
        first_downloaded_at=row.first_downloaded_at,
        last_downloaded_at=row.last_downloaded_at,
        download_count=row.download_count,
        pushed_version_id=row.pushed_version_id,
        pushed_at=row.pushed_at,
        pushed_is_current=row.pushed_version_id is not None and _pushed_is_current(row),
    )


def _style(style: DraftStyle | None) -> dict[str, Any] | None:
    """As stored: only what the candidate chose, so a template's own font
    and accent follow it when they switch template."""
    if style is None:
        return None
    return style.model_dump(mode="json")


async def _picture(
    session: AsyncSession, ctx: TenantContext, template_key: str, style: dict[str, Any] | None
) -> str | None:
    """The candidate's own profile photo as the renderer takes it -- **only
    when they switched it on**, the template has a place for it, and they
    have one. Otherwise None, and no photo is read at all."""
    template = domain.TEMPLATES_BY_KEY.get(template_key)
    if template is None or not template.supports_photo:
        return None
    if not domain.resolved_style(template_key, style)["show_photo"]:
        return None
    photo = await photo_service.own_photo_bytes(session, ctx=ctx)
    if photo is None:
        return None
    return rendering.picture_data_url(*photo)


def _filename(content: dict[str, Any]) -> str:
    """`Priya_Sharma_BharatPath.pdf`, the one rule for every resume download."""
    return resume_domain.download_filename(content.get("full_name"))
