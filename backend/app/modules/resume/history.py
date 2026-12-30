"""Owner-only history of saved primary resumes. Only the latest ten are actionable."""

from __future__ import annotations

import asyncio
import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import connection_given_back
from app.core.entitlements import has_active_college_seat, has_active_subscription
from app.core.errors import ConflictError, NotFoundError
from app.core.ratelimit import enforce
from app.core.tenant import TenantContext
from app.modules.resume import comparison, repository, service
from app.modules.resume.models import ResumeCheckpoint, ResumeVersion
from app.modules.resume.preview_sections import preview_sections
from app.modules.resume.structuring import structured_view
from app.modules.scoring import service as scoring
from app.modules.scoring.domain import display_value


async def record(
    session: AsyncSession,
    user_id: uuid.UUID,
    version_id: uuid.UUID,
    reason: str | None,
    career: dict[str, Any],
    restored_from: int | None,
) -> None:
    await repository.checkpoint(session, user_id, version_id, reason, career, restored_from)


async def published(session: AsyncSession, user_id: uuid.UUID, version_id: uuid.UUID) -> bool:
    return await repository.previously_published(session, user_id, version_id)


async def replaced(session: AsyncSession, version_id: uuid.UUID) -> bool:
    """Read again or corrected since. A replaced version can never be scored."""
    return await repository.successor_of(session, resume_version_id=version_id) is not None


async def publishable(session: AsyncSession, user_id: uuid.UUID, version: Any) -> Any:
    """The version to save when a student chooses this file again. History
    lists a version once and a replaced one can never be confirmed, so either
    is copied with its original file. Nothing is drawn again."""
    current = await repository.primary_id(session, user_id=user_id) == version.id
    if not await replaced(session, version.id) and (
        current or not await published(session, user_id, version.id)
    ):
        return version
    return await repository.create_version(
        session,
        user_id=user_id,
        source=version.source,
        resume_file_id=version.resume_file_id,
        parsed=version.parsed,
    )


async def recent(session: AsyncSession, user_id: uuid.UUID) -> list[ResumeCheckpoint]:
    return await repository.checkpoints(session, user_id)


async def find(session: AsyncSession, user_id: uuid.UUID, id: uuid.UUID) -> ResumeCheckpoint:
    for item in await recent(session, user_id):
        if item.version_id == id:
            return item
    raise NotFoundError(
        code="resume_history_missing",
        title="This version is no longer in your last ten saved resumes.",
    )


async def document(
    session: AsyncSession, user_id: uuid.UUID, item: ResumeCheckpoint
) -> ResumeVersion:
    v = await repository.get_version(session, user_id=user_id, resume_version_id=item.version_id)
    if not v:
        raise service.VersionNotFoundError()
    return v


def layout(item: ResumeCheckpoint, v: ResumeVersion) -> dict[str, Any]:
    if v.source != "BUILDER":
        return {}
    if item.publication:
        return item.publication
    meta = v.parsed.get("extractor", {})
    return {
        "template_key": meta.get("template_key", "classic"),
        "style": {
            "font": meta.get("font"),
            "accent": meta.get("accent"),
            "show_photo": meta.get("photo_printed", False),
            **{
                k: meta[k]
                for k in ("section_order", "two_columns", "sidebar_sections")
                if k in meta
            },
        },
    }


def content(item: ResumeCheckpoint, v: ResumeVersion) -> dict[str, Any]:
    doc, _ = structured_view(v.parsed)
    facts = doc.model_dump(mode="json") if doc else {}
    meta = v.parsed.get("extractor", {})
    look = layout(item, v)
    style = look.get("style") or {}
    facts["layout"] = look.get("template_key") or ("Uploaded file" if v.resume_file_id else "Text")
    for key in ("font", "accent"):
        facts[key] = style.get(key) or meta.get(key)
    facts["photo"] = "Included" if meta.get("photo_printed") else "Off" if look else ""
    facts["section_order"] = " → ".join(
        key.replace("_", " ").capitalize() for key in style.get("section_order", [])
    )
    facts["columns"] = facts["sidebar"] = ""
    if style.get("two_columns") is not None:
        facts["columns"] = "Two columns" if style["two_columns"] else "One column"
        if style["two_columns"]:
            facts["sidebar"] = ", ".join(
                key.replace("_", " ").capitalize() for key in style["sidebar_sections"]
            )
    facts["hidden_sections"] = style.get("hidden_sections", [])
    facts["hidden_projects"] = style.get("hidden_projects", [])
    return facts


async def listing(session: AsyncSession, uid: uuid.UUID) -> dict[str, Any]:
    items = await recent(session, uid)
    access = await has_active_subscription(
        session, subscriber_type="USER", subscriber_id=uid
    ) or await has_active_college_seat(session, user_id=uid)
    rows: list[dict[str, Any]] = []
    previous: dict[str, Any] | None = None
    for item in reversed(items):
        v = await document(session, uid, item)
        facts = content(item, v)
        score = await scoring.score_for_version(session, resume_version_id=v.id) if access else None
        changed = (
            [k.replace("_", " ") for k in facts if facts[k] != previous.get(k)] if previous else []
        )
        rows.append(
            {
                "id": v.id,
                "number": item.number,
                "name": item.label,
                "bookmarked": item.bookmarked,
                "saved_at": item.saved_at,
                "source": item.reason,
                "restored_from": item.restored_from,
                "current": item.version_id == items[0].version_id,
                "partial": item.professional is None,
                "filename": await service.original_filename(session, user_id=uid, version=v),
                "layout": facts["layout"],
                "changed": changed,
                "score": display_value(score.raw_value) if score else None,
                "scored_at": score.computed_at if score else None,
            }
        )
        previous = facts
    return {"items": rows[::-1], "score_access": access}


async def rename(
    session: AsyncSession,
    ctx: TenantContext,
    id: uuid.UUID,
    name: str | None,
    bookmarked: bool | None,
) -> dict[str, Any]:
    from app.modules.candidate.career_service import lock_profile

    await lock_profile(session, ctx)
    row = await find(session, ctx.user_id, id)
    if name is not None:
        row.label = " ".join(name.split())
    if bookmarked is not None:
        row.bookmarked = bookmarked
    await session.flush()
    return {"id": id, "name": row.label, "bookmarked": row.bookmarked}


async def pair(
    session: AsyncSession, uid: uuid.UUID, id: uuid.UUID, current_id: uuid.UUID
) -> tuple[ResumeCheckpoint, ResumeCheckpoint]:
    items = await recent(session, uid)
    if not items or items[0].version_id != current_id:
        raise ConflictError(
            code="resume_changed",
            title="Your current resume changed. Reload history and compare again.",
        )
    for item in items[1:]:
        if item.version_id == id:
            return item, items[0]
    raise NotFoundError(
        code="resume_history_missing", title="Choose a previous version from your last ten saves."
    )


async def compare(
    session: AsyncSession,
    uid: uuid.UUID,
    id: uuid.UUID,
    current_id: uuid.UUID,
    *,
    explain: bool = False,
) -> dict[str, Any]:
    old, current = await pair(session, uid, id, current_id)
    a, b = await document(session, uid, old), await document(session, uid, current)
    left, right = content(old, a), content(current, b)
    if explain:
        await enforce("resume.compare_ai", subject=str(uid))
        async with connection_given_back(session):
            return (await comparison.advice(left, right)).model_dump()
    complete = bool(structured_view(a.parsed)[0] and structured_view(b.parsed)[0])
    if not complete:
        # Do not report every field as added or removed when extraction failed.
        left = {"document": a.parsed.get("raw_text"), "layout": left["layout"]}
        right = {"document": b.parsed.get("raw_text"), "layout": right["layout"]}
        if not left["document"] or not right["document"]:
            left.pop("document")
            right.pop("document")
    # In a thread, so a slow pair of texts holds up nobody else's request.
    rows = await asyncio.to_thread(comparison.compare, left, right)
    return {"rows": rows, "structured": complete}


async def preview(session: AsyncSession, uid: uuid.UUID, id: uuid.UUID) -> dict[str, Any]:
    item = await find(session, uid, id)
    v = await document(session, uid, item)
    if not v.resume_file_id:
        result = await service.render_review_document(
            session, user_id=uid, resume_version_id=id, preview=True
        )
        assert isinstance(result, dict)
        return {**result, "text": "", "rendered": True}
    view = await service.profile_resume_preview(session, user_id=uid, resume_version_id=id)
    result_view = {k: view[k] for k in ("pages", "truncated", "text")}
    if not view["pages"]:
        doc, _ = structured_view(v.parsed)
        result_view["sections"] = preview_sections(doc, view["text"] or "")
    return result_view


async def restore(
    session: AsyncSession, ctx: TenantContext, id: uuid.UUID, current_id: uuid.UUID
) -> dict[str, Any]:
    from app.modules.candidate import career_service, professional
    from app.modules.resume_builder import service as builder

    await career_service.lock_profile(session, ctx)
    uid = ctx.user_id
    target, current = await pair(session, uid, id, current_id)
    primary = await repository.primary_id(session, user_id=uid)
    if primary and primary != current.version_id:
        raise ConflictError(code="resume_changed", title="Reload history and compare again.")
    v = await document(session, uid, target)
    if v.resume_file_id:
        await service.profile_resume_file(session, user_id=uid, resume_version_id=v.id)
    profile = await career_service.get_details(session, ctx=ctx)
    base = await career_service.master(session, ctx, profile)
    view, _ = structured_view(v.parsed)
    if target.professional is not None:
        doc = professional.checked(target.professional)
    elif view:
        doc = professional.import_document(base, view.model_dump(mode="json"))
    else:
        doc = professional.checked(base)
    doc["full_name"] = base["full_name"]
    for key in ("email", "phone"):
        doc["contacts"][key] = base["contacts"][key]
    look = layout(target, v)
    # Reuse the immutable original file, never re-render or copy a score.
    restored = await repository.create_version(
        session, user_id=uid, source=v.source, resume_file_id=v.resume_file_id, parsed=v.parsed
    )
    conflicts = await builder.restore_draft(session, ctx, base, doc, look, restored.id)
    await career_service.publish_facts(
        session,
        ctx,
        base,
        doc,
        look or None,
        conflicts=sorted(set(profile.draft_conflicts + conflicts)),
    )
    await career_service.attach_resume(
        session,
        ctx=ctx,
        resume_version_id=restored.id,
        resume_file_id=v.resume_file_id,
        resume_filename=await service.original_filename(session, user_id=uid, version=v),
        reason="RESTORE",
        restored_from=target.number,
    )
    return {"id": restored.id, "number": current.number + 1, "conflicts": conflicts}
