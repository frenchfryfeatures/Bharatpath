"""The AI Interview's rules, with no database: seats, questions, recordings."""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from app.modules.ai_interviews import domain

NOW = datetime(2026, 12, 24, 10, 0, tzinfo=UTC)


def _held(state: str, expires_in_hours: int = 24) -> domain.HeldSeat:
    return domain.HeldSeat(state=state, expires_at=NOW + timedelta(hours=expires_in_hours))


# --- seats ----------------------------------------------------------------------
def test_seats_are_counted_from_the_interviews_themselves() -> None:
    seats = domain.count_seats(
        total=25,
        held=[
            _held("INVITED"),
            _held("INVITED"),
            _held("STARTED"),
            _held("SUBMITTED", expires_in_hours=-500),
        ],
        now=NOW,
    )
    assert (seats.total, seats.used, seats.reserved, seats.remaining) == (25, 2, 2, 21)


@pytest.mark.parametrize("state", ["EXPIRED", "DECLINED", "CANCELLED"])
def test_an_ended_invitation_holds_no_seat(state: str) -> None:
    assert domain.count_seats(total=1, held=[_held(state)], now=NOW).remaining == 1


def test_an_invitation_frees_its_seat_the_moment_it_runs_out() -> None:
    assert domain.count_seats(total=1, held=[_held("INVITED", 0)], now=NOW).remaining == 1


def test_remaining_seats_never_read_below_zero() -> None:
    assert domain.count_seats(total=0, held=[_held("STARTED")], now=NOW).remaining == 0


# --- the six questions --------------------------------------------------------------
def test_with_no_priority_question_the_ai_writes_all_six() -> None:
    assert domain.question_plan([]) == (None,) * 6


def test_the_ai_opens_then_every_priority_question_in_the_employers_order() -> None:
    assert domain.question_plan(["A", "B"]) == (None, "A", "B", None, None, None)


def test_five_priority_questions_leave_only_the_opening_to_the_ai() -> None:
    assert domain.question_plan(list("ABCDE")) == (None, "A", "B", "C", "D", "E")


def test_six_priority_questions_leave_nothing_to_the_ai() -> None:
    assert domain.question_plan(list("ABCDEF")) == tuple("ABCDEF")


def test_more_than_six_priority_questions_is_a_mistake_not_a_longer_interview() -> None:
    with pytest.raises(ValueError):
        domain.question_plan(list("ABCDEFG"))


# --- what an employer may ask ---------------------------------------------------------
@pytest.mark.parametrize(
    "text",
    [
        "How old are you and when did you finish school?",
        "Are you married, or planning to get married soon?",
        "Do you have children at home to look after?",
        "Are you pregnant or planning a family this year?",
        "Which caste do you belong to?",
        "What is your religion and do you fast?",
        "Do you have any disability we should know about?",
        "Have you had any serious illness in the last year?",
        "आपकी उम्र क्या है और आप कहाँ रहते हैं?",
        "क्या आप शादीशुदा हैं या अविवाहित?",
        "आपका धर्म और जाति क्या है?",
    ],
)
def test_a_question_about_the_persons_private_life_is_refused(text: str) -> None:
    assert domain.question_refusal(text) == "question_too_personal"


@pytest.mark.parametrize(
    "text",
    [
        "How many man-hours did your last project take?",
        "How would you manage a family-run shop's accounts?",
        "Tell me about a healthcare client you supported.",
        "How do you handle a child support ticket raised from its parent ticket?",
        "What engagement metrics did you track in your last campaign?",
        "Describe a time you disagreed with your manager.",
    ],
)
def test_a_question_about_the_work_is_allowed(text: str) -> None:
    assert domain.question_refusal(text) is None


def test_whatever_a_screening_question_may_not_ask_an_interview_may_not_either() -> None:
    """One list of examples for everything an employer writes to applicants."""
    path = Path(__file__).parents[1] / "fixtures" / "screening_questions.json"
    listed = json.loads(path.read_text("utf-8"))
    refused = listed["refused_words"] + listed["refused"]
    assert [q for q in refused if domain.question_refusal(q) is None] == []
    too_personal = "question_too_personal"
    assert [q for q in listed["accepted"] if domain.question_refusal(q) == too_personal] == []


def test_a_question_too_short_to_ask_is_refused() -> None:
    assert domain.question_refusal("Why?") == "question_too_short"


# --- choosing audio or video ------------------------------------------------------------
def test_a_video_job_can_be_answered_in_audio_and_an_audio_job_never_in_video() -> None:
    assert domain.kind_allowed(offered="VIDEO", chosen="AUDIO")
    assert domain.kind_allowed(offered="VIDEO", chosen="VIDEO")
    assert domain.kind_allowed(offered="AUDIO", chosen="AUDIO")
    assert not domain.kind_allowed(offered="AUDIO", chosen="VIDEO")


# --- recordings -------------------------------------------------------------------------
WEBM = b"\x1a\x45\xdf\xa3" + b"\x00" * 40
MP4 = b"\x00\x00\x00\x20ftypisom" + b"\x00" * 40
OGG = b"OggS" + b"\x00" * 40


def test_a_recording_is_judged_by_its_bytes_not_its_name() -> None:
    size, ms = 5_000_000, 120_000
    for head in (WEBM, MP4):
        assert (
            domain.recording_refusal(kind="VIDEO", head=head, size_bytes=size, duration_ms=ms)
            is None
        )
    assert (
        domain.recording_refusal(kind="VIDEO", head=OGG, size_bytes=size, duration_ms=ms)
        == "answer_not_video"
    )
    assert (
        domain.recording_refusal(kind="AUDIO", head=b"%PDF-1.7", size_bytes=9_000, duration_ms=ms)
        == "answer_not_audio"
    )


def test_an_answer_lasts_two_minutes() -> None:
    """Three until 2026-12-25, when the client brought it down to practice's."""
    assert domain.ANSWER_SECONDS == 120
    refusal = domain.recording_refusal(
        kind="VIDEO", head=MP4, size_bytes=5_000_000, duration_ms=124_000
    )
    assert refusal is None


def test_a_recording_longer_than_two_minutes_or_too_large_is_refused() -> None:
    assert (
        domain.recording_refusal(kind="VIDEO", head=MP4, size_bytes=5_000_000, duration_ms=126_000)
        == "answer_duration_out_of_range"
    )
    assert (
        domain.recording_refusal(
            kind="VIDEO", head=MP4, size_bytes=domain.MAX_VIDEO_BYTES + 1, duration_ms=60_000
        )
        == "answer_too_large"
    )


def test_a_files_type_says_whether_it_holds_a_picture() -> None:
    assert domain.stored_mime(kind="VIDEO", head=WEBM) == "video/webm"
    assert domain.stored_mime(kind="VIDEO", head=MP4) == "video/mp4"
    assert domain.stored_mime(kind="AUDIO", head=WEBM) == "audio/webm"


def test_a_recordings_key_is_built_from_ids_we_issued() -> None:
    who, which = uuid.uuid4(), uuid.uuid4()
    assert domain.recording_key(candidate_id=who, interview_id=which, question_index=2) == (
        f"ai-interviews/{who}/{which}/answers/2"
    )
    assert domain.question_audio_key(candidate_id=who, interview_id=which, question_index=2) == (
        f"ai-interviews/{who}/{which}/questions/2"
    )


# --- the switch ------------------------------------------------------------------------------
def test_the_sale_switch_is_strict() -> None:
    assert domain.sale_from_config({"enabled": True}) is True
    assert domain.sale_from_config({"enabled": False}) is False
    for bad in ({}, {"enabled": "yes"}, {"enabled": True, "extra": 1}, None):
        with pytest.raises(ValueError):
            domain.sale_from_config(bad)
