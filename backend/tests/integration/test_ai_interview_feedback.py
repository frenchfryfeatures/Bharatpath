"""AI feedback on an AI Interview: written once, for the employer who asked for
the interview, for a student who was told, and gone with the recordings."""

from __future__ import annotations

import json
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.modules.ai_interviews import reviewer, reviews, taking
from app.modules.interview.bank import DIMENSIONS
from app.modules.interview.evaluation import EvaluationUnavailableError
from tests.conftest import _seed_url, sessions
from tests.fake_interview import FakeReviewer, FakeTranscriber
from tests.integration.ai_interview_helpers import (
    BASE,
    FILMED,
    answer,
    as_app,
    as_migrator,
    bought_job,
    fake_storage,
    invite,
    next_question,
    on_sale,
    overview,
    passed_applicant,
    rows,
    scalar,
    sit,
    start,
)
from tests.integration.test_candidate_marketplace import API, _employer
from tests.integration.test_notifications import _dispatch, _event_id, _rows
from tests.integration.test_pipeline import _move
from tests.integration.test_resume_intake import FakeS3

pytestmark = pytest.mark.integration

FIRST_WORDS = "audio-placeholder-1-2026-12-24"


@pytest.fixture(autouse=True)
async def _on_sale() -> AsyncIterator[None]:
    async with on_sale():
        yield


@pytest.fixture
def s3(monkeypatch: pytest.MonkeyPatch) -> FakeS3:
    return fake_storage(monkeypatch)


class Listener(FakeTranscriber):
    def __init__(self) -> None:
        self.times = 0
        self.fail_at: int | None = None
        self.never: bytes | None = None

    async def transcribe(self, *, audio: bytes, mime: str) -> Any:
        self.times += 1
        if self.times == self.fail_at or audio == self.never:
            raise EvaluationUnavailableError()
        return await super().transcribe(audio=audio, mime=mime)


@pytest.fixture
def listener(monkeypatch: pytest.MonkeyPatch) -> Listener:
    fake = Listener()
    for module in (taking, reviewer, reviews):
        monkeypatch.setattr(module, "get_transcription_provider", lambda: fake)
    return fake


@pytest.fixture
def writer(monkeypatch: pytest.MonkeyPatch, listener: Listener) -> FakeReviewer:
    fake = FakeReviewer()
    for module in (reviewer, reviews):
        monkeypatch.setattr(module, "get_reviewer", lambda: fake)
    return fake


async def _started(client: Any, mint_token: Any, *, kind: str = "AUDIO") -> dict[str, Any]:
    employer, job = await bought_job(client, mint_token, kind=kind)
    a = await passed_applicant(client, mint_token, employer, job)
    invited = await invite(client, a, kind=kind)
    assert invited.status_code == 201, invited.text
    a = {**a, "interview": invited.json()["id"]}
    started = await start(client, a, a["interview"], kind=kind)
    assert started.status_code == 200, started.text
    return a


async def _submitted(
    client: Any, mint_token: Any, s3: FakeS3, *, kind: str = "AUDIO", **how: Any
) -> dict[str, Any]:
    a = await _started(client, mint_token, kind=kind)
    assert (await sit(client, a, s3, a["interview"], **how))["state"] == "SUBMITTED"
    return a


async def _write(a: dict[str, Any], *, now: datetime | None = None) -> str:
    from app.core.db import get_session_factory

    return await reviews.write(
        get_session_factory(),
        tenant_id=uuid.UUID(a["employer"]["tenant_id"]),
        interview_id=uuid.UUID(a["interview"]),
        now=now,
    )


async def _read(client: Any, a: dict[str, Any], who: dict[str, Any] | None = None) -> Any:
    return await client.get(
        f"{BASE}/applications/{a['id']}/feedback", headers=(who or a["employer"])["headers"]
    )


async def _status(client: Any, a: dict[str, Any]) -> Any:
    page = await client.get(f"{BASE}/applications/{a['id']}", headers=a["employer"]["headers"])
    assert page.status_code == 200, page.text
    return page.json()["feedback_status"]


async def _review(a: dict[str, Any]) -> dict[str, Any] | None:
    found = await rows(
        "SELECT * FROM ai_interview_reviews WHERE interview_id = :i", i=a["interview"]
    )
    return found[0] if found else None


async def _events(a: dict[str, Any], name: str) -> int:
    return int(
        await scalar(
            "SELECT count(*) FROM outbox WHERE event_type = :e AND aggregate_id = :i",
            e=f"ai_interviews.{name}",
            i=a["interview"],
        )
    )


async def _agreed_to(a: dict[str, Any], version: str) -> None:
    """An interview from before the words changed. The guard refuses the edit, so
    it is switched off, as the migrator, for this one statement."""
    guard = "TRIGGER trg_guard_ai_interview_write"
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(text(f"ALTER TABLE ai_interviews DISABLE {guard}"))
        await session.execute(
            text("UPDATE ai_interviews SET consent_version = :v WHERE id = :i"),
            {"v": version, "i": a["interview"]},
        )
        await session.execute(text(f"ALTER TABLE ai_interviews ENABLE {guard}"))


async def _sweep(a: dict[str, Any], *, now: datetime) -> dict[str, int]:
    from app.tasks.ai_interviews import sweep_employer

    return await sweep_employer(uuid.UUID(a["employer"]["tenant_id"]), now=now)


# ===========================================================================
# Written, and read
# ===========================================================================
async def test_the_employer_reads_feedback_on_all_six_answers(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer, listener: Listener
) -> None:
    a = await _submitted(client, mint_token, s3)
    assert await _status(client, a) == "PENDING"
    assert (await _read(client, a)).json()["status"] == "PENDING"
    assert await _write(a) == "written"
    assert await _status(client, a) == "READY"

    response = await _read(client, a)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["status"] == "READY" and body["summary"] == "Test feedback."
    assert [x["code"] for x in body["areas"]] == [d.code for d in DIMENSIONS]
    assert {x["level"] for x in body["areas"]} == {"STRONG"}
    assert body["areas"][0]["questions"] == [0]
    assert [x["index"] for x in body["answers"]] == list(range(6))
    first = body["answers"][0]
    assert first["transcript"].startswith("[test transcript")
    assert first["evidence"] in first["transcript"]
    assert first["what_it_shows"] and first["follow_up"] and len(first["levels"]) == 5
    assert "rating" not in response.text.lower() and "score" not in response.text.lower()

    (asked,) = writer.asked
    assert asked["job"].title == a["job"]["title"]
    assert len(asked["answers"]) == 6
    # Each answer was listened to once: five for the next question, one after.
    assert listener.times == 6


async def test_it_is_written_once_and_told_once(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)
    assert await _write(a) == "written"
    assert await _write(a) == "nothing_to_do"
    assert len(writer.asked) == 1 and await _events(a, "feedback_ready") == 1

    event_id = await _event_id("ai_interviews.feedback_ready", a["interview"])
    await _dispatch(event_id)
    told = {r["template_code"]: r for r in await _rows(source_event_id=event_id)}
    assert set(told) == {"EMAIL_AI_INTERVIEW_FEEDBACK", "IN_APP_AI_INTERVIEW_FEEDBACK"}
    assert all("Test feedback" not in r["body"] for r in told.values())


async def test_every_reading_is_on_the_record_and_waiting_is_not(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)
    assert (await _read(client, a)).status_code == 200
    await _write(a)
    assert (await _read(client, a)).status_code == 200
    seen = await rows(
        "SELECT metadata FROM audit_events "
        "WHERE action = 'ai_interview_feedback_opened' AND target_id = :i",
        i=a["interview"],
    )
    assert [r["metadata"] for r in seen] == [
        {"application_id": a["id"], "candidate_id": str(a["candidate"]["id"])}
    ]


async def test_nobody_else_reads_it(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)
    await _write(a)
    stranger = await _employer(client, mint_token)
    assert (await _read(client, a, stranger)).status_code == 404
    assert (await _read(client, a, a["candidate"])).status_code == 403
    # Below the routes as well: neither another organisation nor the student.
    count = "SELECT count(*) FROM ai_interview_reviews WHERE interview_id = :i"
    for bound in (
        {"tenant": stranger["tenant_id"]},
        {"user": a["candidate"]["id"]},
        {},
    ):
        assert (await as_app(count, i=a["interview"], **bound)).scalar() == 0
    mine = await as_app(count, i=a["interview"], tenant=a["employer"]["tenant_id"])
    assert mine.scalar() == 1


async def test_an_applicant_held_for_review_is_not_read_about(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)
    await _write(a)
    await as_migrator(
        "DELETE FROM integrity_checks WHERE candidate_id = :c", c=a["candidate"]["id"]
    )
    refused = await _read(client, a)
    assert refused.status_code == 409
    assert refused.json()["code"] == "ai_interview_feedback_unavailable"
    assert refused.json()["params"] == {"reason": "APPLICANT_UNAVAILABLE"}


async def test_an_interview_still_running_has_none(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _started(client, mint_token)
    assert await _status(client, a) is None
    assert (await _read(client, a)).json()["params"] == {"reason": "NOT_SUBMITTED"}
    assert await _write(a) == "nothing_to_do"


async def test_a_video_answer_is_read_from_its_sound(
    client: Any,
    mint_token: Any,
    s3: FakeS3,
    writer: FakeReviewer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def sound(**_: Any) -> tuple[bytes, str]:
        return b"s" * 5000, "audio/webm"

    monkeypatch.setattr(taking, "sound_of", sound)
    monkeypatch.setattr(reviews, "sound_of", sound)
    a = await _submitted(client, mint_token, s3, kind="VIDEO", body=FILMED)
    assert await _write(a) == "written"
    assert len(writer.asked[0]["answers"]) == 6


# ===========================================================================
# When something goes wrong
# ===========================================================================
async def test_what_was_heard_is_kept_when_a_run_stops_half_way(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer, listener: Listener
) -> None:
    a = await _submitted(client, mint_token, s3)
    writer.replies = [EvaluationUnavailableError()]
    assert await _write(a) == "try_again"
    heard = listener.times
    review = await _review(a)
    assert review is not None and review["status"] == "PENDING" and len(review["heard"]) == 6
    assert await _events(a, "feedback_ready") == 0
    assert await _write(a) == "written"
    assert listener.times == heard, "nobody pays to hear an answer twice"


async def test_two_workers_never_write_the_same_one(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)

    class Slow(FakeReviewer):
        async def review(self, **what: Any) -> Any:
            assert await _write(a) == "nothing_to_do"
            return await super().review(**what)

    slow = Slow()
    writer.review = slow.review  # type: ignore[method-assign]
    assert await _write(a) == "written"
    assert len(slow.asked) == 1


async def test_a_worker_that_died_does_not_hold_it_for_ever(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)
    writer.replies = [EvaluationUnavailableError()]
    await _write(a)
    now = datetime.now(UTC)
    await as_migrator(
        "UPDATE ai_interview_reviews SET busy_until = :u WHERE interview_id = :i",
        u=now + timedelta(minutes=40),
        i=a["interview"],
    )
    assert await _write(a, now=now) == "nothing_to_do"
    assert await _write(a, now=now + timedelta(minutes=41)) == "written"


async def test_notes_that_judge_the_person_are_sent_back(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)

    class Judging(FakeReviewer):
        async def review(self, **what: Any) -> Any:
            await super().review(**what)
            note = "Test feedback." if len(self.asked) > 1 else "They are a strong candidate."
            return self.good(what["answers"], note=note)

    judging = Judging()
    writer.review = judging.review  # type: ignore[method-assign]
    assert await _write(a) == "written"
    assert judging.asked[0]["correction"] is None
    assert "hire" in judging.asked[1]["correction"]


async def test_a_model_that_never_answers_usably_is_given_up_on(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)
    writer.replies = [{}, {}, {}, {}]
    assert await _write(a) == "not_usable"
    assert len(writer.asked) == reviews.MAX_ASKS
    body = (await _read(client, a)).json()
    assert (body["status"], body["failure_reason"]) == ("FAILED", "not_usable")
    assert body["summary"] is None and body["answers"] == []
    assert await _events(a, "feedback_ready") == 0


async def test_silence_is_said_and_never_sent_to_the_model(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3, body=b"OggS\x00\x02" + b"\x07" * 1500)
    assert await _write(a) == "no_speech"
    assert writer.asked == []
    assert (await _read(client, a)).json()["failure_reason"] == "no_speech"


async def test_an_answer_nobody_could_hear_is_shown_as_not_assessed(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _started(client, mint_token)
    for index in range(2):
        assert (await next_question(client, a, a["interview"])).status_code == 200
        body = {"body": b"OggS\x00\x02" + b"\x07" * 1500} if index else {}
        done = await answer(client, a, s3, a["interview"], index, **body)
        assert done.status_code == 200, done.text
    ended = datetime.now(UTC) + timedelta(hours=25)
    assert (await _sweep(a, now=ended))["submitted"] == 1
    assert await _write(a) == "written"
    answers = (await _read(client, a)).json()["answers"]
    assert [(x["transcript"] is not None, x["comment"] is not None) for x in answers] == [
        (True, True),
        (False, False),
    ]
    assert answers[1]["levels"] == [] and answers[1]["answered"] is True


async def test_the_sweep_asks_again_for_feedback_that_never_came(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)
    now = datetime.now(UTC)
    assert (await _sweep(a, now=now + timedelta(minutes=30)))["feedback_asked_again"] == 0
    assert (await _sweep(a, now=now + timedelta(hours=3)))["feedback_asked_again"] == 1
    assert await _events(a, "feedback_due") == 1
    await _write(a)
    assert (await _sweep(a, now=now + timedelta(hours=4)))["feedback_asked_again"] == 0


async def test_a_day_of_a_model_that_is_away_ends(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)
    writer.replies = [EvaluationUnavailableError(), EvaluationUnavailableError()]
    await _write(a)
    await as_migrator(
        "UPDATE ai_interview_reviews SET attempts = :n WHERE interview_id = :i",
        n=reviews.MAX_ATTEMPTS - 1,
        i=a["interview"],
    )
    assert await _write(a) == "unavailable"
    assert (await _read(client, a)).json()["failure_reason"] == "unavailable"


# ===========================================================================
# Only what the student was told of
# ===========================================================================
async def test_an_interview_agreed_to_under_the_old_words_never_gets_any(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)
    await _agreed_to(a, FIRST_WORDS)
    assert await _write(a) == "nothing_to_do"
    late = datetime.now(UTC) + timedelta(hours=3)
    assert (await _sweep(a, now=late))["feedback_asked_again"] == 0
    assert await _status(client, a) == "NOT_AGREED"
    assert (await _read(client, a)).json()["status"] == "NOT_AGREED"
    assert writer.asked == [] and await _review(a) is None

    with pytest.raises(DBAPIError, match="AI_INTERVIEW_GUARD"):
        await _insert(a)


async def _insert(a: dict[str, Any]) -> None:
    await as_app(
        "INSERT INTO ai_interview_reviews (id, interview_id, tenant_id, candidate_id, status) "
        "VALUES (gen_random_uuid(), CAST(:i AS uuid), CAST(:t AS uuid), CAST(:c AS uuid), "
        "'PENDING')",
        tenant=a["employer"]["tenant_id"],
        i=a["interview"],
        t=a["employer"]["tenant_id"],
        c=str(a["candidate"]["id"]),
    )


async def test_the_database_refuses_an_unfinished_interview_and_a_second_version(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    running = await _started(client, mint_token)
    with pytest.raises(DBAPIError, match="AI_INTERVIEW_GUARD"):
        await _insert(running)
    a = await _submitted(client, mint_token, s3)
    await _write(a)
    with pytest.raises(DBAPIError, match="finished feedback never changes"):
        await as_app(
            "UPDATE ai_interview_reviews SET feedback = CAST(:f AS jsonb) WHERE interview_id = :i",
            tenant=a["employer"]["tenant_id"],
            f=json.dumps({"summary": "better"}),
            i=a["interview"],
        )


async def test_switched_off_nothing_is_heard_kept_or_promised(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _submitted(client, mint_token, s3)
    assert await _write(a) == "nothing_to_do"
    assert await _status(client, a) == "OFF"
    offers = (await overview(client, a["employer"], a["job"]))["offers"]
    assert offers and all("feedback" not in " ".join(o["terms"]) for o in offers)


async def test_an_application_that_ended_is_not_written_about(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)
    assert (await _move(client, a, "REJECTED")).status_code == 200
    assert await _write(a) == "nothing_to_do"
    assert writer.asked == []
    assert (await _read(client, a)).json()["failure_reason"] == "application_ended"
    left = "SELECT count(*) FROM ai_interview_answers WHERE interview_id = :i AND transcript "
    assert await scalar(left + "IS NOT NULL", i=a["interview"]) == 0


async def test_it_moves_no_score_and_raises_no_signal(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)
    counts = (
        "SELECT (SELECT count(*) FROM scores WHERE user_id = :c) || '/' || "
        "(SELECT count(*) FROM integrity_checks WHERE candidate_id = :c)"
    )
    before = await scalar(counts, c=a["candidate"]["id"])
    await _write(a)
    assert await scalar(counts, c=a["candidate"]["id"]) == before


# ===========================================================================
# Deleted with the recordings
# ===========================================================================
async def test_it_goes_the_day_the_recordings_go(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)
    await _write(a)
    late = datetime.now(UTC) + timedelta(days=181)
    assert (await _sweep(a, now=late))["deleted"] == 1
    assert await _review(a) is None
    assert (await _read(client, a)).json()["params"] == {"reason": "DELETED"}


async def test_a_student_who_withdraws_ends_it_at_once(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    a = await _submitted(client, mint_token, s3)

    class Leaves(FakeReviewer):
        async def review(self, **what: Any) -> Any:
            left = await client.post(
                f"{API}/candidate/applications/{a['id']}/withdraw",
                headers=a["candidate"]["headers"],
            )
            assert left.status_code == 200, left.text
            return await super().review(**what)

    writer.review = Leaves().review  # type: ignore[method-assign]
    assert await _write(a) == "nothing_to_do"
    assert await _events(a, "feedback_ready") == 0
    assert (await _read(client, a)).json()["params"] == {"reason": "DELETED"}
    assert (await _sweep(a, now=datetime.now(UTC) + timedelta(seconds=5)))["deleted"] == 1
    assert await _review(a) is None


async def test_nothing_more_is_sent_once_they_have_withdrawn(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer, listener: Listener
) -> None:
    a = await _submitted(client, mint_token, s3)
    await as_migrator(
        "UPDATE ai_interview_answers SET transcript = NULL, heard_at = NULL "
        "WHERE interview_id = :i",
        i=a["interview"],
    )
    hears = listener.transcribe

    async def leaves(**what: Any) -> Any:
        left = await client.post(
            f"{API}/candidate/applications/{a['id']}/withdraw",
            headers=a["candidate"]["headers"],
        )
        assert left.status_code == 200, left.text
        return await hears(**what)

    listener.times = 0
    listener.transcribe = leaves  # type: ignore[method-assign]
    assert await _write(a) == "nothing_to_do"
    assert (listener.times, len(writer.asked)) == (1, 0)


async def test_one_answer_that_cannot_be_heard_does_not_cost_the_others(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer, listener: Listener
) -> None:
    a = await _submitted(client, mint_token, s3)
    await as_migrator(
        "UPDATE ai_interview_answers SET transcript = NULL, heard_at = NULL "
        "WHERE interview_id = :i",
        i=a["interview"],
    )
    first = f"{a['interview']}/answers/0"
    listener.never = next(body for key, body in s3.objects.items() if key.endswith(first))
    assert await _write(a) == "try_again"
    heard = (await _review(a))["heard"]  # type: ignore[index]
    assert len(heard) == 5, "the others are heard on the first run"
    await as_migrator(
        "UPDATE ai_interview_reviews SET attempts = :n WHERE interview_id = :i",
        i=a["interview"],
        n=reviews.MAX_TRIES_AT_A_SOUND - 1,
    )
    assert await _write(a) == "written"
    answers = (await _read(client, a)).json()["answers"]
    assert [x["comment"] is None for x in answers] == [True] + [False] * 5


async def test_deleting_the_account_deletes_it(
    client: Any, mint_token: Any, s3: FakeS3, writer: FakeReviewer
) -> None:
    from app.tasks.privacy_requests import erase_one

    a = await _submitted(client, mint_token, s3)
    await _write(a)
    me = a["candidate"]
    asked = await client.post(f"{API}/privacy/requests/deletion", headers=me["headers"])
    assert asked.status_code == 202, asked.text
    outcome = await erase_one(
        dsr_id=uuid.UUID(asked.json()["id"]), user_id=me["id"], now=datetime.now(UTC)
    )
    assert outcome == "erased"
    assert await _review(a) is None
