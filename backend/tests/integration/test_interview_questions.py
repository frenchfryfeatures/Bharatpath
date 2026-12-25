"""Questions written for the candidate, the interview history and playback
(2026-09-29), and questions read aloud (2026-10-16), through HTTP and the
database.

`tests/fake_interview.py` stands in for the model and for Sarvam's ear and
voice, patched where the service looks them up. S3 is `FakeS3`.
"""

from __future__ import annotations

import asyncio
import uuid
from typing import Any

import pytest
from redis.asyncio import from_url
from redis.exceptions import TimeoutError as NoAnswerError

from app.core import db
from app.core.cache import get_redis
from app.modules.interview import service as interview_service
from app.modules.interview.bank import QUESTIONS_PER_SESSION
from app.modules.interview.domain import (
    MAX_ANSWER_BYTES,
    MAX_DRAFT_ATTEMPTS,
    answer_key,
    normalise_prompt,
    question_audio_key,
)
from app.modules.interview.evaluation import Transcript
from app.modules.interview.questions import (
    QuestionContext,
    QuestionUnavailableError,
    get_question_provider,
)
from app.modules.interview.speech import Speech, UnconfiguredSpeechProvider
from tests.conftest import _seed_url, sessions
from tests.fake_interview import FakeEvaluator, FakeQuestionWriter, FakeSpeaker, FakeTranscriber
from tests.integration.test_interview import (
    BASE,
    _answer,
    _buy,
    _checked,
    _paying,
)
from tests.integration.test_payments import _scalar
from tests.integration.test_resume_intake import FakeS3, opens_as

pytestmark = pytest.mark.integration

#: Heard by the fake transcriber as speech (it hears 2 KB or less as silence).
SPOKEN = b"OggS\x00\x02" + b"\x07" * 4096


class RecordingProvider(FakeQuestionWriter):
    """The fake, keeping every context it was shown."""

    def __init__(self) -> None:
        self.contexts: list[QuestionContext] = []

    async def draft(self, *, context: QuestionContext) -> dict[str, Any]:
        self.contexts.append(context)
        return await super().draft(context=context)


class RepeatingProvider(FakeQuestionWriter):
    """A model that ignores the instruction not to repeat itself -- until it
    is told its draft was refused."""

    def __init__(self, *, stubborn: bool = False) -> None:
        self.stubborn = stubborn
        self.calls = 0

    async def draft(self, *, context: QuestionContext) -> dict[str, Any]:
        self.calls += 1
        drafted = await super().draft(context=context)
        if context.earlier_questions and (self.stubborn or not context.refused):
            drafted["prompt"] = context.earlier_questions[0].upper() + "  "
        return drafted


class RewordingProvider(FakeQuestionWriter):
    """A model that puts an earlier question in other words, `times` over."""

    AGAIN = "Which warehouse stock counting system did you build in Pune, and what was your part?"
    FIRST = "Tell me about the warehouse stock counting system you built in Pune."

    def __init__(self, *, times: int) -> None:
        self.times = times
        self.refused: list[tuple[str, ...]] = []

    async def draft(self, *, context: QuestionContext) -> dict[str, Any]:
        drafted = await super().draft(context=context)
        if context.session_number == 1:
            if context.index == 0:
                drafted["prompt"] = self.FIRST
            return drafted
        self.refused.append(context.refused)
        if len(self.refused) <= self.times:
            drafted["prompt"] = self.AGAIN
        return drafted


class UnreachableProvider(FakeQuestionWriter):
    async def draft(self, *, context: QuestionContext) -> dict[str, Any]:
        raise QuestionUnavailableError()


@pytest.fixture
def fake_s3(monkeypatch: pytest.MonkeyPatch) -> FakeS3:
    fake = FakeS3()
    fake.install(monkeypatch)
    return fake


@pytest.fixture
def writer(monkeypatch: pytest.MonkeyPatch) -> RecordingProvider:
    provider = RecordingProvider()
    monkeypatch.setattr(interview_service, "get_question_provider", lambda: provider)
    monkeypatch.setattr(interview_service, "get_transcription_provider", lambda: FakeTranscriber())
    return provider


class CountingSpeaker(FakeSpeaker):
    """The fake speaker, keeping what it was asked to say."""

    def __init__(self) -> None:
        self.said: list[tuple[str, str]] = []

    async def speak(self, *, text: str, language: str) -> Speech:
        self.said.append((text, language))
        return await super().speak(text=text, language=language)


@pytest.fixture
def speaker(monkeypatch: pytest.MonkeyPatch) -> CountingSpeaker:
    provider = CountingSpeaker()
    monkeypatch.setattr(interview_service, "get_speech_provider", lambda: provider)
    return provider


async def _start(client: Any, me: dict[str, Any], fake_s3: FakeS3) -> dict[str, Any]:
    await _checked(client, me, fake_s3)
    await _buy(client, me)
    started = await client.post(f"{BASE}/sessions", headers=me["headers"])
    assert started.status_code == 201, started.text
    return dict(started.json())


async def _next(client: Any, me: dict[str, Any], session_id: str) -> Any:
    return await client.post(f"{BASE}/sessions/{session_id}/next-question", headers=me["headers"])


class EndlessTranscriber(FakeTranscriber):
    """Speech to text that takes far longer than a candidate will wait."""

    async def transcribe(self, *, audio: bytes, mime: str) -> Transcript:
        await asyncio.sleep(30)
        return await super().transcribe(audio=audio, mime=mime)


async def _sit_written_session(
    client: Any, fake: FakeS3, me: dict[str, Any]
) -> tuple[str, list[dict[str, Any]]]:
    session = await _start(client, me, fake)
    session_id = str(session["id"])
    for index in range(QUESTIONS_PER_SESSION):
        if index:
            response = await _next(client, me, session_id)
            assert response.status_code == 200, response.text
            session = response.json()
        assert len(session["questions"]) == index + 1
        stored = await _answer(client, fake, me, session_id, index, blob=SPOKEN)
        assert stored.status_code == 200, stored.text
    done = await client.post(f"{BASE}/sessions/{session_id}/complete", headers=me["headers"])
    assert done.status_code == 200, done.text
    return session_id, list(done.json()["questions"])


# ===========================================================================
# With a writer: one question at a time, each after the answer before it
# ===========================================================================
async def test_questions_are_written_one_at_a_time_following_what_was_said(
    client: Any, mint_token: Any, fake_s3: FakeS3, writer: RecordingProvider
) -> None:
    me = await _paying(client, mint_token)
    session = await _start(client, me, fake_s3)
    session_id = str(session["id"])
    assert session["question_set_code"] == "ADAPTIVE"
    [first] = session["questions"]
    assert first["key"] is None and first["code"] == "S1Q1"
    assert len(session["answers"]) == QUESTIONS_PER_SESSION

    # The second question does not exist until the first answer is stored.
    early = await client.post(
        f"{BASE}/sessions/{session_id}/answers/1/upload", headers=me["headers"]
    )
    assert early.status_code == 409 and early.json()["code"] == "interview_question_not_ready"
    waiting = await _next(client, me, session_id)
    assert waiting.status_code == 200, "a retry before answering gets the same question"
    assert [q["code"] for q in waiting.json()["questions"]] == ["S1Q1"]

    await _answer(client, fake_s3, me, session_id, 0, blob=SPOKEN)
    second = await _next(client, me, session_id)
    assert second.status_code == 200, second.text
    assert [q["code"] for q in second.json()["questions"]] == ["S1Q1", "S1Q2"]
    again = await _next(client, me, session_id)
    assert again.json()["questions"] == second.json()["questions"], "idempotent"

    # The writer heard the first answer before writing the second question.
    context = writer.contexts[-1]
    assert context.index == 1 and context.this_session[0].transcript
    kinds = await _scalar(
        "SELECT string_agg(kind || ':' || source, ',' ORDER BY question_index) "
        "FROM interview_session_questions WHERE session_id = :s",
        s=session_id,
    )
    assert kinds == "OPENING:MODEL,FOLLOW_UP:MODEL"
    assert (
        await _scalar(
            "SELECT count(*) FROM interview_transcripts WHERE session_id = :s", s=session_id
        )
        == 1
    ), "heard once, and the evaluation will reuse it"


async def test_a_recording_too_large_to_read_never_stops_the_next_question(
    client: Any, mint_token: Any, fake_s3: FakeS3, writer: RecordingProvider
) -> None:
    """Not the answer that was accepted, so it goes unheard, as it does when
    speech-to-text fails."""
    me = await _paying(client, mint_token)
    session_id = str((await _start(client, me, fake_s3))["id"])
    stored = await _answer(client, fake_s3, me, session_id, 0, blob=SPOKEN)
    assert stored.status_code == 200, stored.text
    key = answer_key(user_id=me["id"], session_id=uuid.UUID(session_id), question_index=0)
    fake_s3.objects[key] += b"\x00" * MAX_ANSWER_BYTES

    second = await _next(client, me, session_id)
    assert second.status_code == 200, second.text
    assert writer.contexts[-1].this_session[0].transcript is None


async def test_a_written_session_completes_evaluates_and_reports_its_own_questions(
    client: Any, mint_token: Any, fake_s3: FakeS3, writer: RecordingProvider
) -> None:
    me = await _paying(client, mint_token)
    session_id, questions = await _sit_written_session(client, fake_s3, me)
    assert [q["code"] for q in questions] == [f"S1Q{i + 1}" for i in range(6)]

    async with sessions(_seed_url())() as session, session.begin():
        await interview_service.transcribe_session(
            session, session_id=session_id, provider=FakeTranscriber()
        )
    async with sessions(_seed_url())() as session, session.begin():
        outcome = await interview_service.evaluate_session(
            session, session_id=session_id, provider=FakeEvaluator()
        )
    assert outcome == "EVALUATED"
    report = (
        await client.get(f"{BASE}/sessions/{session_id}/report", headers=me["headers"])
    ).json()
    assert report["status"] == "READY"
    assert [q["prompt"] for q in report["questions"]] == [q["prompt"] for q in questions]


async def test_no_question_from_an_earlier_session_is_asked_again(
    client: Any, mint_token: Any, fake_s3: FakeS3, writer: RecordingProvider
) -> None:
    me = await _paying(client, mint_token)
    _, first = await _sit_written_session(client, fake_s3, me)
    second = await _start(client, me, fake_s3)
    context = writer.contexts[-1]
    assert context.session_number == 2
    assert set(context.earlier_questions) == {q["prompt"] for q in first}
    assert normalise_prompt(second["questions"][0]["prompt"]) not in {
        normalise_prompt(q["prompt"]) for q in first
    }


async def _sat_one_session(client: Any, fake: FakeS3, me: dict[str, Any]) -> list[str]:
    _, questions = await _sit_written_session(client, fake, me)
    return [q["prompt"] for q in questions]


async def test_a_repeated_question_is_refused_and_written_again(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,
    writer: RecordingProvider,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The model repeats an earlier question despite being told not to; the
    server refuses it and asks again, saying why. The candidate never hears a
    repeat and never hears a fixed question."""
    me = await _paying(client, mint_token)
    first = await _sat_one_session(client, fake_s3, me)
    repeating = RepeatingProvider()
    monkeypatch.setattr(interview_service, "get_question_provider", lambda: repeating)
    second = await _start(client, me, fake_s3)
    [question] = second["questions"]
    assert repeating.calls == 2, "refused once, then written again"
    assert normalise_prompt(question["prompt"]) not in {normalise_prompt(p) for p in first}
    assert (
        await _scalar(
            "SELECT source FROM interview_session_questions WHERE session_id = :s", s=second["id"]
        )
        == "MODEL"
    )


async def _after_a_rewording(
    client: Any, mint_token: Any, fake: FakeS3, monkeypatch: pytest.MonkeyPatch, *, times: int
) -> tuple[RewordingProvider, str]:
    provider = RewordingProvider(times=times)
    monkeypatch.setattr(interview_service, "get_question_provider", lambda: provider)
    me = await _paying(client, mint_token)
    assert (await _sat_one_session(client, fake, me))[0] == provider.FIRST
    [question] = (await _start(client, me, fake))["questions"]
    return provider, question["prompt"]


async def test_an_earlier_question_in_other_words_is_refused_and_written_again(
    client: Any, mint_token: Any, fake_s3: FakeS3, monkeypatch: pytest.MonkeyPatch
) -> None:
    """2026-12-24: one student's third interview opened, like the two before
    it, on the same project. No word-for-word check could see that."""
    provider, asked = await _after_a_rewording(client, mint_token, fake_s3, monkeypatch, times=1)
    assert asked != provider.AGAIN
    assert len(provider.refused) == 2
    assert provider.FIRST in provider.refused[1][0], "told which question it repeated"


async def test_a_writer_with_nothing_new_to_ask_never_stops_a_paid_interview(
    client: Any, mint_token: Any, fake_s3: FakeS3, monkeypatch: pytest.MonkeyPatch
) -> None:
    provider, asked = await _after_a_rewording(client, mint_token, fake_s3, monkeypatch, times=9)
    assert len(provider.refused) == MAX_DRAFT_ATTEMPTS
    assert asked == provider.AGAIN


async def test_a_question_that_cannot_be_written_spends_nothing(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,
    writer: RecordingProvider,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """No fixed question stands in: a 503 the app retries, with the purchase
    still unspent and no session started."""
    me = await _paying(client, mint_token)
    await _sat_one_session(client, fake_s3, me)
    for provider in (UnreachableProvider(), RepeatingProvider(stubborn=True)):
        monkeypatch.setattr(interview_service, "get_question_provider", lambda p=provider: p)
        await _checked(client, me, fake_s3)
        await _buy(client, me)
        refused = await client.post(f"{BASE}/sessions", headers=me["headers"])
        assert refused.status_code == 503, refused.text
        assert refused.json()["code"] == "interview_question_unavailable"
        offer = (await client.get(f"{BASE}/offer", headers=me["headers"])).json()
        assert offer["open_session_id"] is None and offer["sessions_available"] >= 1
    assert (
        await _scalar("SELECT count(*) FROM interview_sessions WHERE user_id = :u", u=me["id"]) == 1
    ), "only the session that was sat"


async def test_with_no_model_nothing_is_sold_or_started_and_an_open_interview_is_kept(
    client: Any, mint_token: Any, fake_s3: FakeS3, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The user, 2026-12-23: no stub asks a candidate anything. The product's
    own chooser here, with no model set up, as in CI or work without a key."""
    me = await _paying(client, mint_token)
    await _checked(client, me, fake_s3)
    with monkeypatch.context() as no_model:
        no_model.setattr(interview_service, "get_question_provider", get_question_provider)
        assert (await client.get(f"{BASE}/offer", headers=me["headers"])).json()["on_sale"] is False
        sold = await client.post(
            f"{BASE}/checkout",
            json={"acknowledge_no_score_increase": True},
            headers=me["headers"],
        )
        assert sold.status_code == 404, sold.text
        assert sold.json()["code"] == "interview_not_on_sale"
    await _buy(client, me)
    with monkeypatch.context() as no_model:
        no_model.setattr(interview_service, "get_question_provider", get_question_provider)
        refused = await client.post(f"{BASE}/sessions", headers=me["headers"])
        assert refused.status_code == 503, refused.text
        assert refused.json()["code"] == "interview_question_unavailable"
        offer = (await client.get(f"{BASE}/offer", headers=me["headers"])).json()
        assert offer["open_session_id"] is None and offer["sessions_available"] == 1

    started = await client.post(f"{BASE}/sessions", headers=me["headers"])
    assert started.status_code == 201, started.text
    session_id = started.json()["id"]
    monkeypatch.setattr(interview_service, "get_question_provider", get_question_provider)
    resumed = await client.post(f"{BASE}/sessions", headers=me["headers"])
    assert resumed.status_code == 201, "coming back to an open interview needs no model"
    assert resumed.json()["id"] == session_id
    await _answer(client, fake_s3, me, session_id, 0, blob=SPOKEN)
    waiting = await _next(client, me, session_id)
    assert waiting.status_code == 503
    assert waiting.json()["code"] == "interview_question_unavailable"


# ===========================================================================
# One request at a time pays (2026-12-24)
# ===========================================================================
class SlowWriter(FakeQuestionWriter):
    """Takes half a second, as the model takes several, and keeps how many of
    the app's database connections were out when it was done. Fails while
    `failures` lasts."""

    def __init__(self) -> None:
        self.held: list[int] = []
        self.failures = 0

    async def draft(self, *, context: QuestionContext) -> dict[str, Any]:
        await asyncio.sleep(0.5)
        self.held.append(db.get_engine().pool.checkedout())  # type: ignore[attr-defined]
        if self.failures:
            self.failures -= 1
            raise QuestionUnavailableError()
        return await super().draft(context=context)


class SlowTranscriber(FakeTranscriber):
    def __init__(self) -> None:
        self.held: list[int] = []

    async def transcribe(self, *, audio: bytes, mime: str) -> Transcript:
        await asyncio.sleep(0.5)
        self.held.append(db.get_engine().pool.checkedout())  # type: ignore[attr-defined]
        return await super().transcribe(audio=audio, mime=mime)


@pytest.fixture
def slow(monkeypatch: pytest.MonkeyPatch) -> tuple[SlowWriter, SlowTranscriber]:
    writer, ear = SlowWriter(), SlowTranscriber()
    monkeypatch.setattr(interview_service, "get_question_provider", lambda: writer)
    monkeypatch.setattr(interview_service, "get_transcription_provider", lambda: ear)
    return writer, ear


async def _bought(client: Any, mint_token: Any, fake: FakeS3) -> dict[str, Any]:
    me = await _paying(client, mint_token)
    await _checked(client, me, fake)
    await _buy(client, me)
    return me


async def _at_once(client: Any, me: dict[str, Any], path: str, *, times: int) -> list[Any]:
    return await asyncio.gather(
        *(client.post(f"{BASE}/sessions{path}", headers=me["headers"]) for _ in range(times))
    )


async def test_requests_at_the_same_moment_share_one_paid_question(
    client: Any, mint_token: Any, fake_s3: FakeS3, slow: tuple[SlowWriter, SlowTranscriber]
) -> None:
    """A double tap, or a retry while the first is still being answered, pays
    for no question of its own and for hearing nothing again."""
    writer, ear = slow
    me = await _bought(client, mint_token, fake_s3)

    started = await _at_once(client, me, "", times=12)
    assert {r.status_code for r in started} == {201}
    assert len({r.text for r in started}) == 1, "one interview, the same for all of them"
    assert writer.held == [0], "asked for once, and those who wait hold no connection"

    session_id = started[0].json()["id"]
    stored = await _answer(client, fake_s3, me, session_id, 0, blob=SPOKEN)
    assert stored.status_code == 200, stored.text
    following = await _at_once(client, me, f"/{session_id}/next-question", times=12)
    assert {r.status_code for r in following} == {200}
    assert len({r.text for r in following}) == 1
    assert len(following[0].json()["questions"]) == 2
    assert (ear.held, writer.held) == ([0], [0, 0]), "heard once, asked for once"


async def test_a_request_that_fails_lets_the_next_one_try(
    client: Any, mint_token: Any, fake_s3: FakeS3, slow: tuple[SlowWriter, SlowTranscriber]
) -> None:
    writer, ear = slow
    me = await _bought(client, mint_token, fake_s3)

    writer.failures = MAX_DRAFT_ATTEMPTS
    started = await _at_once(client, me, "", times=3)
    assert sorted(r.status_code for r in started) == [201, 201, 503]
    assert len(writer.held) == MAX_DRAFT_ATTEMPTS + 1
    [session_id] = {r.json()["id"] for r in started if r.status_code == 201}

    await _answer(client, fake_s3, me, session_id, 0, blob=SPOKEN)
    writer.failures = MAX_DRAFT_ATTEMPTS
    following = await _at_once(client, me, f"/{session_id}/next-question", times=3)
    assert sorted(r.status_code for r in following) == [200, 200, 503]
    assert len(writer.held) == 2 * (MAX_DRAFT_ATTEMPTS + 1)
    assert len(ear.held) == 1, "what was heard is kept when the question fails"


async def test_waiting_too_long_is_a_retry_and_only_what_is_paid_for_waits(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,
    slow: tuple[SlowWriter, SlowTranscriber],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    writer, _ = slow
    monkeypatch.setattr(interview_service, "CLAIM_WAIT_SECONDS", 0.3)
    me = await _bought(client, mint_token, fake_s3)
    claim = interview_service._claim(me["id"])

    assert await claim.acquire()
    refused = await client.post(f"{BASE}/sessions", headers=me["headers"])
    assert refused.status_code == 503, refused.text
    assert refused.json()["code"] == "interview_question_unavailable"
    offer = (await client.get(f"{BASE}/offer", headers=me["headers"])).json()
    assert offer["open_session_id"] is None and offer["sessions_available"] == 1
    assert writer.held == []
    await claim.release()

    started = await client.post(f"{BASE}/sessions", headers=me["headers"])
    assert started.status_code == 201, started.text
    session_id = started.json()["id"]
    # Coming back to an open interview, or to a question already written.
    assert await claim.acquire()
    again = await client.post(f"{BASE}/sessions", headers=me["headers"])
    assert (again.status_code, again.json()) == (201, started.json())
    same = await _next(client, me, session_id)
    assert (same.status_code, same.json()) == (200, started.json())
    # Somebody else's interview is not held up by this one.
    other = await _bought(client, mint_token, fake_s3)
    theirs = await client.post(f"{BASE}/sessions", headers=other["headers"])
    assert theirs.status_code == 201, theirs.text


@pytest.mark.parametrize("lost", ["no redis", "ran out"])
async def test_a_lost_claim_never_costs_the_candidate_their_question(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,
    slow: tuple[SlowWriter, SlowTranscriber],
    monkeypatch: pytest.MonkeyPatch,
    lost: str,
) -> None:
    """It only saves money. Without it both requests pay, and the database
    still allows one interview and one question."""
    if lost == "no redis":
        nowhere = from_url("redis://127.0.0.1:1", socket_connect_timeout=0.2)
        monkeypatch.setattr(interview_service, "get_redis", lambda: nowhere)
    else:
        monkeypatch.setattr(interview_service, "CLAIM_SECONDS", 0.1)
    me = await _bought(client, mint_token, fake_s3)
    started = await _at_once(client, me, "", times=2)
    assert [r.status_code for r in started] == [201, 201]
    assert started[0].json() == started[1].json()
    session_id = started[0].json()["id"]
    await _answer(client, fake_s3, me, session_id, 0, blob=SPOKEN)
    following = await _at_once(client, me, f"/{session_id}/next-question", times=2)
    assert [r.status_code for r in following] == [200, 200]
    assert following[0].json() == following[1].json()
    assert len(following[0].json()["questions"]) == 2
    assert len(slow[0].held) == 4


# ===========================================================================
# History and playback
# ===========================================================================
async def test_the_candidate_can_go_back_through_their_sessions_and_hear_them(
    client: Any, mint_token: Any, fake_s3: FakeS3, writer: RecordingProvider
) -> None:
    me = await _paying(client, mint_token)
    session_id, questions = await _sit_written_session(client, fake_s3, me)

    history = await client.get(f"{BASE}/history", headers=me["headers"])
    assert history.status_code == 200
    [item] = history.json()
    assert item["id"] == session_id and item["state"] == "COMPLETED"
    assert (item["questions_asked"], item["answers_stored"]) == (6, 6)
    assert item["report_status"] == "PENDING"

    recordings = await client.get(f"{BASE}/sessions/{session_id}/recordings", headers=me["headers"])
    assert recordings.status_code == 200, recordings.text
    rows = recordings.json()
    assert [r["question_index"] for r in rows] == list(range(6))
    assert [r["prompt"] for r in rows] == [q["prompt"] for q in questions]
    assert all(opens_as(r["url"]) == r["mime"] == "audio/ogg" for r in rows)
    assert all(f"/{me['id']}/{session_id}/" in r["url"] for r in rows)

    stranger = await _paying(client, mint_token)
    theirs = await client.get(
        f"{BASE}/sessions/{session_id}/recordings", headers=stranger["headers"]
    )
    assert theirs.status_code == 404


async def test_staff_hear_a_session_through_an_audited_read_of_its_own(
    client: Any, mint_token: Any, fake_s3: FakeS3, writer: RecordingProvider
) -> None:
    from tests.integration.test_admin_console import _audit_rows, _staff

    me = await _paying(client, mint_token)
    session_id, _ = await _sit_written_session(client, fake_s3, me)
    staff = await _staff(mint_token, role="SUPPORT_AGENT")
    base = f"/api/v1/admin/candidates/{me['id']}/interviews"

    [listed] = (await client.get(base, headers=staff["headers"])).json()
    assert listed["id"] == session_id and listed["answers_stored"] == QUESTIONS_PER_SESSION

    heard = await client.get(f"{base}/{session_id}/recordings", headers=staff["headers"])
    assert heard.status_code == 200, heard.text
    assert len(heard.json()) == QUESTIONS_PER_SESSION
    # Each answer is heard when the next question is written; the last one
    # waits for the evaluation.
    assert all(r["transcript"] for r in heard.json()[:-1]), "heard in-session"
    assert await _audit_rows("admin_interview_recordings_opened", staff["user_id"], session_id) == 1

    stranger = await _paying(client, mint_token)
    wrong = await client.get(
        f"/api/v1/admin/candidates/{stranger['id']}/interviews/{session_id}/recordings",
        headers=staff["headers"],
    )
    assert wrong.status_code == 404, "a session is only reached through its own candidate"


async def test_a_slow_transcription_never_holds_up_the_next_question(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,
    writer: RecordingProvider,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A three-minute answer takes longer to transcribe (2026-12-23). The next
    question is written without it once the wait is up, and nothing half-heard
    is stored: the evaluation transcribes that answer later."""
    monkeypatch.setattr(interview_service, "IN_SESSION_HEARING_SECONDS", 0.2)
    monkeypatch.setattr(
        interview_service, "get_transcription_provider", lambda: EndlessTranscriber()
    )
    me = await _paying(client, mint_token)
    session = await _start(client, me, fake_s3)
    session_id = str(session["id"])
    await _answer(client, fake_s3, me, session_id, 0, blob=SPOKEN)

    async with asyncio.timeout(10):
        second = await _next(client, me, session_id)
    assert second.status_code == 200, second.text
    assert [q["code"] for q in second.json()["questions"]] == ["S1Q1", "S1Q2"]
    assert writer.contexts[-1].this_session[0].transcript is None
    heard = "SELECT count(*) FROM interview_transcripts WHERE session_id = :s"
    assert await _scalar(heard, s=session_id) == 0


# ===========================================================================
# Questions read aloud (2026-10-16)
# ===========================================================================
def _audio(session_id: str, index: int) -> str:
    return f"{BASE}/sessions/{session_id}/questions/{index}/audio"


async def test_a_question_is_spoken_once_from_its_own_words_and_then_only_linked(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,
    writer: RecordingProvider,
    speaker: CountingSpeaker,
) -> None:
    me = await _paying(client, mint_token)
    session = await _start(client, me, fake_s3)
    session_id = str(session["id"])
    [first] = session["questions"]
    assert first["audio_offered"] is True

    heard = await client.get(_audio(session_id, 0), headers=me["headers"])
    assert heard.status_code == 200, heard.text
    body = heard.json()
    key = question_audio_key(user_id=me["id"], session_id=session["id"], question_index=0)
    assert key in body["url"] and opens_as(body["url"]) == "audio/wav"
    assert body["mime"] == "audio/wav" and body["expires_in_seconds"] > 0
    assert fake_s3.objects[key][:4] == b"RIFF", "kept as a real WAV"
    assert speaker.said == [(first["prompt"], "en")], "the stored words, nothing else"

    again = await client.get(_audio(session_id, 0), headers=me["headers"])
    assert again.status_code == 200 and again.json()["mime"] == "audio/wav"
    assert len(speaker.said) == 1, "kept, so a replay costs nothing"

    # Not written yet: the same refusal as uploading its answer.
    early = await client.get(_audio(session_id, 1), headers=me["headers"])
    assert early.status_code == 409 and early.json()["code"] == "interview_question_not_ready"
    past_the_end = await client.get(
        _audio(session_id, QUESTIONS_PER_SESSION), headers=me["headers"]
    )
    assert past_the_end.status_code == 422

    stranger = await _paying(client, mint_token)
    theirs = await client.get(_audio(session_id, 0), headers=stranger["headers"])
    assert theirs.status_code == 404
    assert len(speaker.said) == 1


async def test_a_question_kept_in_another_voice_is_spoken_again_in_ours(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,
    writer: RecordingProvider,
    speaker: CountingSpeaker,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Only Ishita (2026-12-24): what the voice before hers left behind, which
    says nothing about who spoke it, is never played to anyone again."""
    me = await _paying(client, mint_token)
    session = await _start(client, me, fake_s3)
    session_id = str(session["id"])
    key = question_audio_key(user_id=me["id"], session_id=session["id"], question_index=0)
    fake_s3.objects[key] = b"the old voice"
    fake_s3.content_types[key] = "audio/mpeg"

    heard = await client.get(_audio(session_id, 0), headers=me["headers"])
    assert heard.status_code == 200 and heard.json()["mime"] == "audio/wav"
    assert fake_s3.objects[key][:4] == b"RIFF", "replaced under the same key, so erasure finds it"
    assert fake_s3.metadata[key] == {"voice": speaker.version}
    await client.get(_audio(session_id, 0), headers=me["headers"])
    assert len(speaker.said) == 1, "ours is kept"

    # Our voice failing is no reason to bring the other one back.
    fake_s3.metadata[key] = {"voice": "somebody else"}
    monkeypatch.setattr(
        interview_service, "get_speech_provider", lambda: UnconfiguredSpeechProvider()
    )
    refused = await client.get(_audio(session_id, 0), headers=me["headers"])
    assert refused.status_code == 503


async def test_without_a_voice_the_question_stays_text_and_nothing_is_stored(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,
    writer: RecordingProvider,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        interview_service, "get_speech_provider", lambda: UnconfiguredSpeechProvider()
    )
    me = await _paying(client, mint_token)
    session = await _start(client, me, fake_s3)
    response = await client.get(_audio(str(session["id"]), 0), headers=me["headers"])
    assert response.status_code == 503
    assert response.json()["code"] == "interview_question_audio_unavailable"
    assert not any("/questions/" in key for key in fake_s3.objects)
    # The session itself is untouched and the question still readable.
    view = await client.get(f"{BASE}/sessions/{session['id']}", headers=me["headers"])
    assert view.json()["questions"] == session["questions"]


async def test_an_erasure_collects_every_spoken_question_under_the_key_it_was_kept_at(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,
    writer: RecordingProvider,
    speaker: CountingSpeaker,
) -> None:
    """No row holds a spoken question's key, so erasure rebuilds it in SQL.
    This holds that SQL to `question_audio_key`, the one the route used."""
    from app.modules.privacy import repository as privacy_repository

    me = await _paying(client, mint_token)
    session_id, _ = await _sit_written_session(client, fake_s3, me)
    spoken = await client.get(_audio(session_id, 2), headers=me["headers"])
    assert spoken.status_code == 200, spoken.text

    async with sessions(_seed_url())() as session:
        keys = await privacy_repository.erasable_object_keys(session, user_id=me["id"])
    held = [key for key in fake_s3.objects if "/questions/" in key]
    assert held and all(("interview_audio", key) in keys for key in held)
    expected = {
        question_audio_key(user_id=me["id"], session_id=uuid.UUID(session_id), question_index=i)
        for i in range(QUESTIONS_PER_SESSION)
    }
    assert {key for kind, key in keys if "/questions/" in key} == expected, (
        "every written question, spoken or not: deleting one never spoken is harmless"
    )


async def test_a_claim_whose_answer_was_lost_is_let_go_all_the_same(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,
    slow: tuple[SlowWriter, SlowTranscriber],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Redis can take the claim while its answer gets lost on the way. Left
    there, it refused this candidate's next question for ninety seconds."""
    redis = get_redis()
    take = redis.set
    lost: list[str] = []

    async def loses_one_answer(name: str, *args: Any, **kwargs: Any) -> Any:
        answer = await take(name, *args, **kwargs)
        if str(name).startswith("interview-question:") and not lost:
            lost.append(name)
            raise NoAnswerError("no answer in time")
        return answer

    monkeypatch.setattr(redis, "set", loses_one_answer)
    me = await _bought(client, mint_token, fake_s3)
    started = await client.post(f"{BASE}/sessions", headers=me["headers"])
    assert started.status_code == 201, started.text
    assert await redis.get(lost[0]) is None


async def test_a_question_asked_for_aloud_many_times_at_once_is_spoken_once(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,
    slow: tuple[SlowWriter, SlowTranscriber],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The voice costs more than writing the question did."""
    spoken: list[str] = []

    class SlowSpeaker(FakeSpeaker):
        async def speak(self, *, text: str, language: str) -> Speech:
            await asyncio.sleep(0.5)
            spoken.append(text)
            return await super().speak(text=text, language=language)

    monkeypatch.setattr(interview_service, "get_speech_provider", SlowSpeaker)
    me = await _bought(client, mint_token, fake_s3)
    started = await client.post(f"{BASE}/sessions", headers=me["headers"])
    url = _audio(started.json()["id"], 0)

    answers = await asyncio.gather(*(client.get(url, headers=me["headers"]) for _ in range(6)))
    assert [r.status_code for r in answers] == [200] * 6
    assert spoken == [started.json()["questions"][0]["prompt"]]

    # The wait has an end, and says that it was the voice.
    monkeypatch.setattr(interview_service, "CLAIM_WAIT_SECONDS", 0.3)
    fake_s3.objects.clear()
    claim = interview_service._claim(me["id"], "voice")
    assert await claim.acquire()
    refused = await client.get(url, headers=me["headers"])
    assert refused.status_code == 503, refused.text
    assert refused.json()["code"] == "interview_question_audio_unavailable"
    await claim.release()
