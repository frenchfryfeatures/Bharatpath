"""Who hears what about an AI Interview, and where the message leads."""

from __future__ import annotations

import uuid
from typing import Any

import pytest

from app.modules.ai_interviews import events
from app.modules.notifications.domain import (
    NOTIFYING_EVENTS,
    Destination,
    destination_for,
    plan_for,
)
from app.modules.notifications.templates import template_by_code

APP, INTERVIEW = str(uuid.uuid4()), str(uuid.uuid4())
IDS = {"application_id": APP, "interview_id": INTERVIEW}


@pytest.mark.parametrize(
    ("event", "payload", "audience", "codes"),
    [
        (
            events.INVITED,
            {},
            "CANDIDATE",
            ("EMAIL_AI_INTERVIEW_INVITED", "IN_APP_AI_INTERVIEW_INVITED"),
        ),
        (
            events.REMINDED,
            {},
            "CANDIDATE",
            ("EMAIL_AI_INTERVIEW_REMINDER", "IN_APP_AI_INTERVIEW_REMINDER"),
        ),
        (
            events.CANCELLED,
            {"ended": "EMPLOYER"},
            "CANDIDATE",
            ("EMAIL_AI_INTERVIEW_CANCELLED", "IN_APP_AI_INTERVIEW_CANCELLED"),
        ),
        (events.DECLINED, {}, "AI_INTERVIEW_HOST", ("IN_APP_AI_INTERVIEW_NOT_TAKEN",)),
        (
            events.SUBMITTED,
            {"answered": "4"},
            "AI_INTERVIEW_HOST",
            ("EMAIL_AI_INTERVIEW_READY", "IN_APP_AI_INTERVIEW_READY"),
        ),
        (
            events.SUBMITTED,
            {"answered": "0"},
            "AI_INTERVIEW_HOST",
            ("IN_APP_AI_INTERVIEW_UNANSWERED",),
        ),
        (
            events.FEEDBACK_READY,
            {},
            "AI_INTERVIEW_HOST",
            ("EMAIL_AI_INTERVIEW_FEEDBACK", "IN_APP_AI_INTERVIEW_FEEDBACK"),
        ),
    ],
)
def test_who_hears(event: str, payload: dict[str, Any], audience: str, codes: Any) -> None:
    assert event in NOTIFYING_EVENTS
    (planned,) = plan_for(event, {**IDS, **payload})
    assert (planned.audience, planned.templates) == (audience, codes)
    for code in codes:
        template = template_by_code(code)
        assert template is not None, code
        assert set(template.variables) <= set(planned.variables), code


def test_an_invitation_that_ran_out_is_told_to_both() -> None:
    told = plan_for(events.EXPIRED, IDS)
    assert {(p.audience, p.templates) for p in told} == {
        ("CANDIDATE", ("IN_APP_AI_INTERVIEW_EXPIRED",)),
        ("AI_INTERVIEW_HOST", ("IN_APP_AI_INTERVIEW_NOT_TAKEN",)),
    }


def test_a_closed_job_is_told_once_however_often_the_task_runs() -> None:
    (planned,) = plan_for(events.CANCELLED, {**IDS, "ended": "JOB_CLOSED"})
    assert planned.once_per == ("interview_id",)


def test_the_invitation_replaces_the_stage_message() -> None:
    """Inviting moves the application to INTERVIEW. One thing happened to the
    student, so one message."""
    moved = {"to_stage": "INTERVIEW", "from_stage": "SHORTLISTED", **IDS}
    assert plan_for("applications.stage_changed", moved)
    assert plan_for("applications.stage_changed", {**moved, "told_by": "AI_INTERVIEW"}) == ()


def test_a_students_message_opens_the_interview_and_an_employers_the_applicant() -> None:
    for code, expected in {
        "IN_APP_AI_INTERVIEW_INVITED": Destination("AI_INTERVIEW", INTERVIEW),
        "IN_APP_AI_INTERVIEW_REMINDER": Destination("AI_INTERVIEW", INTERVIEW),
        "IN_APP_AI_INTERVIEW_CANCELLED": Destination("AI_INTERVIEW", INTERVIEW),
        "IN_APP_AI_INTERVIEW_EXPIRED": Destination("AI_INTERVIEW", INTERVIEW),
        "IN_APP_AI_INTERVIEW_READY": Destination("APPLICATION", APP),
        "IN_APP_AI_INTERVIEW_FEEDBACK": Destination("APPLICATION", APP),
        "IN_APP_AI_INTERVIEW_NOT_TAKEN": Destination("APPLICATION", APP),
        "IN_APP_AI_INTERVIEW_UNANSWERED": Destination("APPLICATION", APP),
    }.items():
        got = destination_for(
            code, aggregate_type="ai_interview", aggregate_id=INTERVIEW, payload=IDS
        )
        assert got == expected, code


def test_no_message_speaks_of_photos_or_a_score() -> None:
    for code in (
        "EMAIL_AI_INTERVIEW_INVITED",
        "IN_APP_AI_INTERVIEW_INVITED",
        "EMAIL_AI_INTERVIEW_REMINDER",
        "EMAIL_AI_INTERVIEW_READY",
        "IN_APP_AI_INTERVIEW_READY",
        "EMAIL_AI_INTERVIEW_FEEDBACK",
        "IN_APP_AI_INTERVIEW_FEEDBACK",
    ):
        template = template_by_code(code)
        assert template is not None
        words = f"{template.body} {template.subject or ''}".lower()
        for word in ("photo", "frame", "image", "score", "rating"):
            assert word not in words, (code, word)
