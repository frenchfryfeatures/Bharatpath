"""candidate - data access

Candidate profile, settings, language preference.

All database access for this module lives here. Private to the module:
no other module may import it (import-linter contract `module-privacy`).
"""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import func, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.candidate.career import progress, stored_details
from app.modules.candidate.models import CandidateProfile


async def get_profile(session: AsyncSession, *, user_id: uuid.UUID) -> CandidateProfile | None:
    result = await session.execute(
        select(CandidateProfile)
        .where(CandidateProfile.user_id == user_id)
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def _record_progress(
    session: AsyncSession, user_id: uuid.UUID, *, student: bool
) -> CandidateProfile:
    """The upsert holds this row until commit. Use its actual post-write values."""
    profile = await get_profile(session, user_id=user_id)
    assert profile is not None
    details = stored_details(profile.career, profile.city)
    percent, missing = progress(details, profile.full_name)
    profile.profile_percent = percent
    if student and not missing:
        profile.career = {**profile.career, "completed": True}
    await session.flush()
    return profile


async def set_location(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    city: str | None,
    state_code: str | None,
    student: bool = True,
) -> CandidateProfile:
    """Upsert, so the first save and every later one are the same statement and
    two concurrent saves cannot both try to insert."""
    await session.execute(
        insert(CandidateProfile)
        .values(user_id=user_id, city=city, state_code=state_code)
        .on_conflict_do_update(
            index_elements=[CandidateProfile.user_id],
            set_={"city": city, "state_code": state_code, "updated_at": func.now()},
        )
    )
    return await _record_progress(session, user_id, student=student)


async def set_full_name(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    full_name: str,
    student: bool = True,
) -> CandidateProfile:
    """Upsert the name alone, leaving the location as it was."""
    await session.execute(
        insert(CandidateProfile)
        .values(user_id=user_id, full_name=full_name)
        .on_conflict_do_update(
            index_elements=[CandidateProfile.user_id],
            set_={"full_name": full_name, "updated_at": func.now()},
        )
    )
    return await _record_progress(session, user_id, student=student)


async def set_career(
    session: AsyncSession, *, user_id: uuid.UUID, career: dict[str, Any], city: str | None
) -> CandidateProfile:
    if "professional" in career:
        from app.modules.discovery.domain import displayable_skills

        skills = career.get("details", {}).get("key_skills", [])
        career = {**career, "search_skills": [s.strip() for s in skills if displayable_skills([s])]}
    await session.execute(
        insert(CandidateProfile)
        .values(user_id=user_id, career=career, city=city)
        .on_conflict_do_update(
            index_elements=[CandidateProfile.user_id],
            set_={"career": career, "city": city, "updated_at": func.now()},
        )
    )
    return await _record_progress(session, user_id, student=True)


async def link_primary(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    version_id: uuid.UUID,
    file_id: uuid.UUID | None,
    filename: str,
) -> CandidateProfile:
    """Merge only the document link, even when a profile edit races a save."""
    link = {
        "resume_version_id": str(version_id),
        "resume_file_id": str(file_id) if file_id else None,
        "resume_filename": filename,
    }
    stmt = insert(CandidateProfile).values(
        user_id=user_id, primary_resume_id=version_id, career=link
    )
    await session.execute(
        stmt.on_conflict_do_update(
            index_elements=[CandidateProfile.user_id],
            set_={
                "primary_resume_id": version_id,
                "career": CandidateProfile.career.op("||")(stmt.excluded.career),
                "updated_at": func.now(),
            },
        )
    )
    profile = await get_profile(session, user_id=user_id)
    assert profile is not None
    return profile


async def set_approved(session: AsyncSession, *, user_id: uuid.UUID, version_id: uuid.UUID) -> None:
    await session.execute(
        update(CandidateProfile)
        .where(CandidateProfile.user_id == user_id)
        .values(approved_version_id=version_id)
    )


async def lock_profile(session: AsyncSession, user_id: uuid.UUID) -> None:
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key,0))"),
        {"key": f"professional-profile:{user_id}"},
    )
