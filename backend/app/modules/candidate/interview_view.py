"""What the mock interview may know about a candidate's working life.

Its own module, not part of `candidate.service`, because `candidate.service` reads
the score for the candidate's own screens and so imports `scoring`. Add-on modules
(`interview`, `questionnaire`, `courses`) may never reach `scoring`, directly or
through another module (invariant 4'), so the interview takes its profile answers
from here, which depends on the profile's own repository and nothing else.

An allowlist, not a filter: a field is offered to the question writer only if it
is named below. Pay, private notes and contact details are never named.
"""

from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.candidate import repository


async def interview_details(
    session: AsyncSession, *, user_id: uuid.UUID
) -> tuple[tuple[str, str], ...]:
    """Allowlist only work-related fields. Never include pay, private notes or contact details."""
    row = await repository.get_profile(session, user_id=user_id)
    career = row.career if row else {}
    details = career.get("details") or {}
    prefs = career.get("preferences") or {}
    work = career.get("work_profile") or {}
    pairs = []
    for source, keys in (
        (details, ("notice_period", "preferred_locations")),
        (
            prefs,
            (
                "preferred_roles",
                "preferred_industries",
                "job_types",
                "work_modes",
                "shifts",
                "travel",
                "relocation",
                "available_from",
            ),
        ),
        (work, ("languages_spoken", "languages_written", "team_size_managed")),
    ):
        for key in keys:
            value = source.get(key)
            if value is None or value == "" or value == []:
                continue
            answer = ", ".join(map(str, value)) if isinstance(value, list) else str(value)
            pairs.append((key.replace("_", " ").capitalize(), answer.replace("_", " ")))
    if not prefs.get("relocation") and prefs.get("open_to_relocation"):
        pairs.append(("Relocation", "Yes"))
    return tuple(pairs)
