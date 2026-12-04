"""A CV's education text, mapped onto the catalogue for the onboarding draft.

`education_taxonomy.service.match_education` (2026-12-03): cosine
similarity rather than exact names, the level found from the degree, and
**nothing prefilled beneath an Others**. Each draft is then saved through
the real profile route, because a draft `validate_profile` refuses would
break the prefill that produced it.
"""

from __future__ import annotations

import uuid
from pathlib import Path
from typing import Any

import pytest

from app.modules.candidate.career import CareerDetails
from app.modules.education_taxonomy.seed import load_csv, seed
from app.modules.education_taxonomy.service import match_education
from tests.conftest import _seed_url, sessions
from tests.integration.test_candidate_marketplace import _candidate
from tests.integration.test_education_taxonomy import save

pytestmark = pytest.mark.integration

ROWS = load_csv(Path(__file__).resolve().parents[2] / "data" / "education_taxonomy.csv")


async def _match(**education: str) -> CareerDetails:
    async with sessions(_seed_url())() as session, session.begin():
        await seed(session, ROWS)  # idempotent: the catalogue the cases name
    async with sessions(_seed_url())() as session:
        return await match_education(session, CareerDetails(**education))


def _shown(details: CareerDetails) -> dict[str, Any]:
    return {
        "highest_qualification": details.highest_qualification,
        "course": details.course,
        "specialization": details.specialization,
        "ids": [
            bool(details.highest_qualification_id),
            bool(details.course_id),
            bool(details.specialization_id),
        ],
    }


async def test_a_cv_degree_finds_its_level_course_and_specialization() -> None:
    draft = await _match(
        highest_qualification="Bachelor of Technology",
        course="B.Tech in Computer Science",
    )
    assert _shown(draft) == {
        "highest_qualification": "Graduation (Bachelors)",
        "course": "B.Tech / B.E.",
        "specialization": "Computer Science & Engineering",
        "ids": [True, True, True],
    }


async def test_a_level_and_a_course_with_a_separate_specialization() -> None:
    draft = await _match(
        highest_qualification="Post Graduate", course="MBA", specialization="Marketing"
    )
    assert _shown(draft) == {
        "highest_qualification": "Post Graduation (Masters)",
        "course": "MBA / PGDM",
        "specialization": "Marketing",
        "ids": [True, True, True],
    }


async def test_a_qualification_that_matches_nothing_leaves_course_and_specialization_empty() -> (
    None
):
    """The fix asked for on 2026-12-03: under Others, nothing is guessed."""
    draft = await _match(
        highest_qualification=f"Certificate {uuid.uuid4().hex[:6]} Studies",
        course="Some Course",
        specialization="Some Subject",
    )
    assert draft.highest_qualification.startswith("Certificate")
    assert (draft.course, draft.specialization) == ("", "")
    assert draft.highest_qualification_id is None and draft.course_id is None


async def test_a_course_that_matches_nothing_leaves_the_specialization_empty() -> None:
    draft = await _match(
        highest_qualification="Graduation",
        course=f"Bachelor of Zymurgy {uuid.uuid4().hex[:6]}",
        specialization="Brewing",
    )
    assert draft.highest_qualification == "Graduation (Bachelors)"
    assert draft.course.startswith("Bachelor of Zymurgy") and draft.course_id is None
    assert draft.specialization == ""


async def test_a_draft_with_a_choice_is_left_alone() -> None:
    chosen = uuid.uuid4()
    async with sessions(_seed_url())() as session:
        details = CareerDetails(highest_qualification="Whatever", highest_qualification_id=chosen)
        assert await match_education(session, details) is details


async def test_matched_and_others_drafts_both_save(client: Any, mint_token: Any) -> None:
    matched = await _match(highest_qualification="B.Tech", course="B.Tech CSE")
    candidate = await _candidate(mint_token, scored=False, subscribed=False)
    stored = await save(client, candidate, matched.model_dump(mode="json"))
    assert stored["course_id"] == str(matched.course_id)
    assert stored["specialization_id"] == str(matched.specialization_id)
    assert stored["education_others"] == {}

    other = await _match(
        highest_qualification=f"Certificate {uuid.uuid4().hex[:6]} Studies", course="Anything"
    )
    candidate = await _candidate(mint_token, scored=False, subscribed=False)
    stored = await save(client, candidate, other.model_dump(mode="json"))
    assert set(stored["education_others"]) == {"highest_qualification"}
    assert (stored["course"], stored["specialization"]) == ("", "")
