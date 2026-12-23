"""One yes for what a student did not ask for, and no switch for the rest.

The settings page is gone (client, 2026-12-23). Interviews, hiring, messages,
payments and support are the service, so BharatPath has no switch for them.
Offers, suggestions and reminders wait for one yes: the box at sign-up, or the
switch in the Privacy Policy above Your data.
"""

from __future__ import annotations

import re
import tomllib
import zoneinfo
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from app.modules.notifications import policy
from app.modules.notifications.schemas import UpdatePreferencesRequest

NOW = datetime(2026, 12, 23, 6, 30, tzinfo=UTC)
YES = {"marketing": True, "consent_version": "jobs-v2"}

SERVICE = (
    "INTERVIEW_BOOKED",
    "INTERVIEW_INVITATION",
    "INTERVIEW_FEEDBACK_READY",
    "HIRE_PROPOSED",
    "STAGE_SHORTLISTED",
    "SHORTLIST_INVITED",
    "ASSESSMENT_INVITATION",
    "EMPLOYER_MESSAGE",
    "SUPPORT_REPLIED",
    "DISPUTE_ANSWERED",
)
ASKED_FIRST = (
    "PROFILE_INCOMPLETE",
    "DAILY_REMINDER",
    "COURSE_CONTINUE",
    "COURSE_FINISH_CHECKOUT",
    "COURSE_VIEWED",
)
#: What the old settings page could store. A row that still holds one changes nothing.
OLD_CHOICES = {
    "push_hiring": False,
    "push_messages": False,
    "push_support": False,
    "push_billing": False,
    "push_service": False,
    "results": False,
    "alarm": False,
    "urgent": False,
}


def _rings(code: str, opts: dict[str, Any], **payload: Any) -> datetime | None:
    found: datetime | None = policy.timing(code, NOW, payload, opts, True)["push_after"]
    return found


@pytest.mark.parametrize("code", SERVICE)
def test_the_service_reaches_a_phone_whatever_was_chosen(code: str) -> None:
    for opts in ({}, YES, {**YES, "marketing": False}, OLD_CHOICES):
        assert _rings(code, opts) is not None, opts


@pytest.mark.parametrize("code", ASKED_FIRST)
def test_offers_and_reminders_wait_for_the_one_yes(code: str) -> None:
    assert _rings(code, YES) is not None
    for no in ({}, {"marketing": True}, {**YES, "marketing": False}):
        assert _rings(code, no) is None, no
    # The old page had a switch for each reminder. Neither is a yes to offers.
    assert _rings(code, {"profile": True, "streak": True}) is None


def test_a_failed_renewal_rings_only_when_access_is_about_to_end() -> None:
    ends = (NOW + timedelta(hours=20)).isoformat()
    assert _rings("PAYMENT_FAILED", {}, access_until=ends) == NOW
    assert _rings("PAYMENT_FAILED", {}) is None
    later = (NOW + timedelta(days=5)).isoformat()
    assert _rings("PAYMENT_FAILED", {}, access_until=later) is None


@pytest.mark.parametrize(
    "gone", [*OLD_CHOICES, "profile", "streak", "email_hiring", "email_service", "pause_days"]
)
def test_the_old_choices_can_no_longer_be_saved(gone: str) -> None:
    with pytest.raises(ValidationError):
        UpdatePreferencesRequest.model_validate({"options": {gone: 7 if "pause" in gone else True}})


def test_a_yes_from_chrome_in_india_is_not_refused_for_its_clock() -> None:
    """Chrome calls India's clock "Asia/Calcutta". The server's own system
    (Debian 13) knows only "Asia/Kolkata", so every yes from Chrome would have
    been a 422 there and nowhere else. The names come with the app instead."""
    project = tomllib.loads(
        (Path(__file__).parents[2] / "pyproject.toml").read_text(encoding="utf-8")
    )["project"]
    ours = [need for need in project["dependencies"] if re.match(r"tzdata\b", need)]
    assert ours and ";" not in ours[0], "on every system, not only on Windows"
    zoneinfo.reset_tzpath(to=())
    try:
        india = zoneinfo.ZoneInfo.no_cache("Asia/Calcutta")
    finally:
        zoneinfo.reset_tzpath()
    assert NOW.astimezone(india).utcoffset() == timedelta(hours=5, minutes=30)


def test_what_can_still_be_saved() -> None:
    kept = {**YES, "digest": True, "quiet_start": 21, "quiet_end": 9, "timezone": "Asia/Kolkata"}
    parsed = UpdatePreferencesRequest.model_validate({"options": kept})
    assert parsed.model_dump(exclude_unset=True) == {"options": kept}
