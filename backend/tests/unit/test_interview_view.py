"""What the mock interview is told about a candidate's working life.

An allowlist: a field reaches the question writer only if `interview_view` names
it. Pay, private notes and contact details are never named.
"""

from __future__ import annotations

import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.modules.candidate import interview_view


@pytest.mark.asyncio
async def test_only_working_life_answers_are_offered(monkeypatch):
    row = SimpleNamespace(
        career={
            "details": {
                "notice_period": "30_DAYS",
                "preferred_locations": ["Pune", "Indore"],
                "annual_salary": 900000,
                "phone": "+919876543210",
            },
            "preferences": {"preferred_roles": ["Engineer"], "relocation": "ANYWHERE"},
            "work_profile": {"languages_spoken": ["HINDI"], "private_note": "do not share"},
        }
    )
    monkeypatch.setattr(interview_view.repository, "get_profile", AsyncMock(return_value=row))
    pairs = dict(await interview_view.interview_details(AsyncMock(), user_id=uuid.uuid4()))
    assert pairs == {
        "Notice period": "30 DAYS",
        "Preferred locations": "Pune, Indore",
        "Preferred roles": "Engineer",
        "Relocation": "ANYWHERE",
        "Languages spoken": "HINDI",
    }
    offered = " ".join(f"{key} {value}" for key, value in pairs.items()).lower()
    for withheld in ("900000", "9876543210", "do not share", "salary"):
        assert withheld not in offered


@pytest.mark.asyncio
async def test_blank_answers_and_a_missing_profile_offer_nothing(monkeypatch):
    blank = SimpleNamespace(
        career={"details": {"notice_period": "", "preferred_locations": []}, "preferences": {}}
    )
    monkeypatch.setattr(interview_view.repository, "get_profile", AsyncMock(return_value=blank))
    assert await interview_view.interview_details(AsyncMock(), user_id=uuid.uuid4()) == ()
    monkeypatch.setattr(interview_view.repository, "get_profile", AsyncMock(return_value=None))
    assert await interview_view.interview_details(AsyncMock(), user_id=uuid.uuid4()) == ()
