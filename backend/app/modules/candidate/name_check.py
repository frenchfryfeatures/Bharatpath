"""Check the extracted name once per uploaded file, never during scoring or editing."""

from __future__ import annotations

import unicodedata
import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.candidate import repository
from app.modules.integrity import service as integrity
from app.modules.resume.structuring import structured_view

REVIEW = (
    "Your resume uploads are under review because several names differ from your profile. "
    "Please check your profile name and upload only your own resume."
)
WARNINGS = (
    "The name we read on this resume differs from your profile name. "
    "Please check that you selected your own resume and that your profile name is correct.",
    "This is the second time the name on an upload differs from your profile. "
    "Please check both names. Another mismatch will send your uploads for review.",
)


def tokens(value: str) -> list[str]:
    normalized = unicodedata.normalize("NFKC", value).casefold()
    parts = "".join(
        ch if unicodedata.category(ch)[0] in ("L", "M") else " " for ch in normalized
    ).split()
    if parts and parts[0] in {"mr", "mrs", "ms", "miss", "dr", "prof", "shri", "smt"}:
        parts.pop(0)
    return parts


def names_differ(profile: str, extracted: str) -> bool:
    """Allow common variations. Missing names and initials alone are inconclusive."""
    a, b = tokens(profile), tokens(extracted)
    if any(not parts or all(len(p) == 1 for p in parts) for parts in (a, b)):
        return False
    if "".join(a) == "".join(b) or sorted(a) == sorted(b):
        return False
    if min(len(a), len(b)) == 1:
        return not set(a).intersection(b)

    def compatible(x: str, y: str) -> bool:
        return x == y or (min(len(x), len(y)) == 1 and x[0] == y[0])

    def matches(left: list[str], right: list[str]) -> bool:
        if not compatible(left[0], right[0]) or not compatible(left[-1], right[-1]):
            return False
        return len(left) != len(right) or all(
            compatible(x, y) for x, y in zip(left, right, strict=True)
        )

    return not (matches(a, b) or matches(a, b[::-1]))


async def active_attempts(
    session: AsyncSession, user_id: uuid.UUID, career: dict[str, Any]
) -> list[dict[str, str]]:
    attempts: list[dict[str, str]] = career.get("name_checks", [])
    if len(attempts) >= 3 and not await integrity.name_review_open(
        session, candidate_id=user_id, version_id=uuid.UUID(attempts[2]["version"])
    ):
        return []
    return attempts


async def check_upload(session: AsyncSession, version: Any) -> None:
    if version.source != "UPLOAD" or not version.resume_file_id:
        return
    doc, _ = structured_view(version.parsed)
    if not doc or not doc.full_name:
        return
    user_id = version.user_id
    await repository.lock_profile(session, user_id)
    profile = await repository.get_profile(session, user_id=user_id)
    if not profile or not profile.full_name or not names_differ(profile.full_name, doc.full_name):
        return
    career = profile.career or {}
    attempts = await active_attempts(session, user_id, career)
    file_id = str(version.resume_file_id)
    if len(attempts) >= 3 or any(item["file"] == file_id for item in attempts):
        return
    attempts = [*attempts, {"file": file_id, "version": str(version.id)}]
    if len(attempts) == 3:
        await integrity.open_resume_name_review(
            session,
            candidate_id=user_id,
            version_id=version.id,
            version_ids=[item["version"] for item in attempts],
        )
    await repository.set_career(
        session, user_id=user_id, city=profile.city, career={**career, "name_checks": attempts}
    )


async def notice(
    session: AsyncSession, user_id: uuid.UUID, version_id: uuid.UUID | None = None
) -> str | None:
    profile = await repository.get_profile(session, user_id=user_id)
    if not profile or not profile.career:
        return None
    attempts = await active_attempts(session, user_id, profile.career)
    if len(attempts) >= 3:
        return REVIEW
    if version_id == profile.primary_resume_id:
        return None
    if attempts and attempts[-1]["version"] == str(version_id):
        return WARNINGS[len(attempts) - 1]
    return None
