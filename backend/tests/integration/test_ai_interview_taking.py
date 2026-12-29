"""The student's side of an employer's AI Interview: the invitation, the consent,
six questions, and what happens when something goes wrong half way.

The fake writer, transcriber and speaker stand in for the real ones, patched
where the module looks them up. S3 is `FakeS3`.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

import pytest

from app.modules.ai_interviews import taking
from app.modules.ai_interviews.domain import QUESTIONS
from app.modules.interview.domain import normalise_prompt
from app.modules.interview.evaluation import Transcript
from app.modules.interview.questions import QuestionContext, QuestionUnavailableError
from app.modules.subscriptions.catalogue import AI_INTERVIEW_PRODUCTS
from tests.fake_interview import FakeQuestionWriter, FakeSpeaker, FakeTranscriber
from tests.integration.ai_interview_helpers import (
    BASE,
    DUTIES,
    FILMED,
    MINE,
    SPOKEN,
    act,
    age_invitation,
    answer,
    as_migrator,
    bought_job,
    buy,
    confirm,
    fake_storage,
    invite,
    look,
    next_question,
    on_sale,
    overview,
    passed_applicant,
    rows,
    save_questions,
    scalar,
    sit,
    start,
)
from tests.integration.test_admin_console import _staff
from tests.integration.test_candidate_marketplace import API, _candidate
from tests.integration.test_resume_intake import FakeS3

pytestmark = pytest.mark.integration

PRIORITY = "How would you close the books when an invoice is missing?"
IDEA = "Which accounting software have you used the most?"


class Writer(FakeQuestionWriter):
    """The fake writer, keeping every context it was shown."""

    def __init__(self) -> None:
        self.contexts: list[QuestionContext] = []

    async def draft(self, *, context: QuestionContext) -> dict[str, Any]:
        self.contexts.append(context)
        return await super().draft(context=context)


class Repeater(Writer):
    """A writer that asks the employer's own question until it is refused."""

    async def draft(self, *, context: QuestionContext) -> dict[str, Any]:
        drafted = await super().draft(context=context)
        if not context.refused and context.earlier_questions:
            drafted["prompt"] = context.earlier_questions[0].upper()
        return drafted


class Unreachable(Writer):
    async def draft(self, *, context: QuestionContext) -> dict[str, Any]:
        raise QuestionUnavailableError()


@pytest.fixture(autouse=True)
async def _on_sale() -> AsyncIterator[None]:
    async with on_sale():
        yield


@pytest.fixture
def s3(monkeypatch: pytest.MonkeyPatch) -> FakeS3:
    return fake_storage(monkeypatch)


@pytest.fixture
def writer(monkeypatch: pytest.MonkeyPatch) -> Writer:
    provider = Writer()
    monkeypatch.setattr(taking, "get_employer_question_provider", lambda: provider)
    monkeypatch.setattr(taking, "get_transcription_provider", lambda: FakeTranscriber())
    monkeypatch.setattr(taking, "get_speech_provider", lambda: FakeSpeaker())
    return provider


async def _invited(
    client: Any, mint_token: Any, *, kind: str = "AUDIO", questions: tuple[Any, ...] = ()
) -> tuple[dict[str, Any], str]:
    employer, job = await bought_job(client, mint_token, kind=kind)
    if questions:
        saved = await save_questions(client, employer, job, *questions)
        assert saved.status_code == 200, saved.text
    a = await passed_applicant(client, mint_token, employer, job)
    sent = await invite(client, a, kind=kind)
    assert sent.status_code == 201, sent.text
    return a, sent.json()["id"]


# ---------------------------------------------------------------------------
# The invitation
# ---------------------------------------------------------------------------
async def test_the_student_sees_who_is_asking_for_which_job_and_until_when(
    client: Any, mint_token: Any, writer: Writer
) -> None:
    a, interview_id = await _invited(client, mint_token)

    listed = (await client.get(MINE, headers=a["candidate"]["headers"])).json()["items"]
    assert [i["id"] for i in listed] == [interview_id]
    view = await look(client, a, interview_id)
    assert view["job_id"] == a["job"]["id"] and view["job_title"] == a["job"]["title"]
    assert view["employer_name"]
    assert view["state"] == "INVITED" and view["expires_at"]
    assert (view["questions_total"], view["answer_seconds"], view["read_seconds"]) == (6, 120, 30)
    assert view["finish_hours"] == 24
    assert view["questions"] == [] and view["resume_at"] is None


async def test_block_hides_pending_interview_until_unblocked(
    client: Any, mint_token: Any, writer: Writer
) -> None:
    a, interview_id = await _invited(client, mint_token)
    headers = a["candidate"]["headers"]
    url = f"/api/v1/candidate/applications/employer-blocks/{a['job']['id']}"
    assert (await client.put(url, headers=headers)).status_code == 204
    assert (await client.get(MINE, headers=headers)).json()["items"] == []
    assert (await client.get(f"{MINE}/{interview_id}", headers=headers)).status_code == 404
    assert (await client.delete(url, headers=headers)).status_code == 204
    assert (await look(client, a, interview_id))["state"] == "INVITED"


async def test_the_student_is_never_told_about_seats_or_whose_question_it_is(
    client: Any, mint_token: Any, writer: Writer
) -> None:
    a, interview_id = await _invited(client, mint_token, questions=((PRIORITY, True),))
    await start(client, a, interview_id)
    await next_question(client, a, interview_id)
    text = (await client.get(f"{MINE}/{interview_id}", headers=a["candidate"]["headers"])).text
    for word in ("seat", "priority", "source", "transcript", "times_begun", "model"):
        assert word not in text.lower(), word


async def test_nobody_elses_invitation_can_be_seen(
    client: Any, mint_token: Any, writer: Writer
) -> None:
    a, interview_id = await _invited(client, mint_token)
    stranger = await _candidate(mint_token)
    for method, path in (
        ("GET", ""),
        ("POST", "/decline"),
        ("POST", "/next-question"),
        ("POST", "/questions/0/begin"),
        ("POST", "/questions/0/upload"),
        ("GET", "/questions/0/audio"),
    ):
        response = await client.request(
            method, f"{MINE}/{interview_id}{path}", headers=stranger["headers"]
        )
        assert response.status_code == 404, (method, path, response.text)
    assert (await client.get(MINE, headers=stranger["headers"])).json()["items"] == []
    # An employer has no student side.
    assert (
        await client.get(f"{MINE}/{interview_id}", headers=a["employer"]["headers"])
    ).status_code == 403


async def test_declining_frees_the_seat_and_ends_it(
    client: Any, mint_token: Any, writer: Writer
) -> None:
    a, interview_id = await _invited(client, mint_token)
    declined = await client.post(
        f"{MINE}/{interview_id}/decline", headers=a["candidate"]["headers"]
    )
    assert declined.status_code == 200 and declined.json()["state"] == "DECLINED"
    seats = (await overview(client, a["employer"], a["job"]))["seats"]
    assert (seats["used"], seats["reserved"]) == (0, 0)
    late = await start(client, a, interview_id)
    assert (late.status_code, late.json()["code"]) == (409, "ai_interview_not_open")
    assert late.json()["params"]["state"] == "DECLINED"


async def test_a_lapsed_subscription_does_not_block_an_interview_the_employer_paid_for(
    client: Any, mint_token: Any, writer: Writer
) -> None:
    a, interview_id = await _invited(client, mint_token)
    await as_migrator(
        "UPDATE subscriptions SET state = 'LAPSED', current_period_end = now() - interval '1 day' "
        "WHERE subscriber_id = :u",
        u=a["candidate"]["id"],
    )
    board = await client.get(f"{API}/candidate/jobs", headers=a["candidate"]["headers"])
    assert board.status_code == 402, "the subscription has really lapsed"
    assert (await start(client, a, interview_id)).status_code == 200


# ---------------------------------------------------------------------------
# Consent and starting
# ---------------------------------------------------------------------------
async def test_the_consent_says_who_watches_and_when_it_is_deleted(
    client: Any, mint_token: Any, writer: Writer
) -> None:
    a, interview_id = await _invited(client, mint_token, kind="VIDEO")
    view = await look(client, a, interview_id)
    assert [c["kind"] for c in view["consents"]] == ["VIDEO", "AUDIO"]
    for consent in view["consents"]:
        words = " ".join((*consent["statements"], *consent["confirmations"]))
        for told in (view["employer_name"], "record", "30 days", "180 days", "Sarvam", "OpenAI"):
            assert told in words, (consent["kind"], told)
        assert ("18 or older" in words) is (consent["kind"] == "VIDEO")
        assert "photo" not in words.lower()


async def test_starting_needs_the_words_currently_shown(
    client: Any, mint_token: Any, writer: Writer
) -> None:
    a, interview_id = await _invited(client, mint_token)
    old = await start(client, a, interview_id, consent_version="audio-old")
    assert (old.status_code, old.json()["code"]) == (409, "ai_interview_consent_changed")
    assert (await look(client, a, interview_id))["state"] == "INVITED"

    started = await start(client, a, interview_id)
    assert started.status_code == 200, started.text
    assert started.json()["state"] == "STARTED" and started.json()["finish_by"]
    row = (await rows("SELECT * FROM ai_interviews WHERE id = :i", i=interview_id))[0]
    assert row["consented_at"] and row["consent_version"].startswith("audio-placeholder-")
    again = await start(client, a, interview_id)
    assert again.status_code == 200, "a second press returns the interview already started"
    seats = (await overview(client, a["employer"], a["job"]))["seats"]
    assert (seats["used"], seats["reserved"]) == (1, 0)


async def test_a_video_job_can_be_answered_in_audio_and_never_the_reverse(
    client: Any, mint_token: Any, writer: Writer
) -> None:
    a, interview_id = await _invited(client, mint_token, kind="VIDEO")
    assert (await start(client, a, interview_id, kind="AUDIO")).json()["kind"] == "AUDIO"
    b, other = await _invited(client, mint_token, kind="AUDIO")
    refused = await start(client, b, other, kind="VIDEO")
    assert (refused.status_code, refused.json()["code"]) == (409, "ai_interview_kind_not_offered")


async def test_an_invitation_past_its_last_day_cannot_be_started(
    client: Any, mint_token: Any, writer: Writer
) -> None:
    a, interview_id = await _invited(client, mint_token)
    await age_invitation(interview_id, days=7, minutes=1)
    assert (await look(client, a, interview_id))["state"] == "EXPIRED"
    late = await start(client, a, interview_id)
    assert (late.status_code, late.json()["code"]) == (409, "ai_interview_not_open")
    assert late.json()["params"]["state"] == "EXPIRED"


async def test_a_closed_job_cancels_the_invitation_but_not_somebody_mid_interview(
    client: Any,
    mint_token: Any,
    s3: FakeS3,
    writer: Writer,
) -> None:
    employer, job = await bought_job(client, mint_token)
    waiting = await passed_applicant(client, mint_token, employer, job)
    sitting = await passed_applicant(client, mint_token, employer, job)
    unopened = (await invite(client, waiting)).json()["id"]
    begun = (await invite(client, sitting)).json()["id"]
    await start(client, sitting, begun)

    closed = await client.post(
        f"{API}/employer/jobs/{job['id']}/close", headers=employer["headers"]
    )
    assert closed.status_code == 200, closed.text
    late = await start(client, waiting, unopened)
    assert late.json()["params"]["state"] == "CANCELLED"
    assert (await sit(client, sitting, s3, begun))["state"] == "SUBMITTED"


# ---------------------------------------------------------------------------
# Six questions
# ---------------------------------------------------------------------------
async def test_six_questions_with_every_priority_one_in_order_and_none_twice(
    client: Any,
    mint_token: Any,
    s3: FakeS3,
    writer: Writer,
) -> None:
    second = "What would you check first in a new client's accounts?"
    a, interview_id = await _invited(
        client, mint_token, questions=((PRIORITY, True), (IDEA, False), (second, True))
    )
    await start(client, a, interview_id)
    view = await sit(client, a, s3, interview_id)

    asked = [q["prompt"] for q in view["questions"]]
    assert len(asked) == QUESTIONS and view["state"] == "SUBMITTED"
    assert asked[1:3] == [PRIORITY, second]
    assert len({normalise_prompt(p) for p in asked}) == QUESTIONS
    assert IDEA not in asked, "an idea is offered to the writer, not asked by us"
    assert len(writer.contexts) == 4, "the AI writes only what is left"
    kept = await rows(
        "SELECT question_index, source, priority, model_id FROM ai_interview_answers "
        "WHERE interview_id = :i ORDER BY question_index",
        i=interview_id,
    )
    assert [r["priority"] for r in kept] == [False, True, True, False, False, False]
    assert all((r["model_id"] is None) == r["priority"] for r in kept)


async def test_six_priority_questions_leave_the_ai_nothing_to_write(
    client: Any,
    mint_token: Any,
    s3: FakeS3,
    writer: Writer,
) -> None:
    own = tuple((f"Question number {n} about the monthly accounts?", True) for n in "123456")
    a, interview_id = await _invited(client, mint_token, questions=own)
    await start(client, a, interview_id)
    view = await sit(client, a, s3, interview_id)
    assert [q["prompt"] for q in view["questions"]] == [text for text, _ in own]
    assert writer.contexts == []


async def test_the_writer_is_given_the_job_the_employers_questions_and_no_contact(
    client: Any,
    mint_token: Any,
    s3: FakeS3,
    writer: Writer,
) -> None:
    a, interview_id = await _invited(
        client, mint_token, questions=((PRIORITY, True), (IDEA, False))
    )
    await start(client, a, interview_id)
    await sit(client, a, s3, interview_id)
    first, *_, last = writer.contexts
    assert first.job is not None
    assert first.job.title == a["job"]["title"] and first.job.description
    assert list(first.job.responsibilities) == DUTIES
    assert first.job.ideas == (IDEA,)
    assert first.earlier_questions == (PRIORITY,), "not to be asked again by the AI"
    assert first.index == 0 and first.total == QUESTIONS and first.language == "en"
    assert last.this_session[-2].transcript, "it has heard the earlier answers"
    shown = repr(writer.contexts)
    contact = (await rows("SELECT email, phone FROM users WHERE id = :u", u=a["candidate"]["id"]))[
        0
    ]
    for value in contact.values():
        assert value is None or value not in shown


async def test_the_ai_never_asks_the_employers_question_again(
    client: Any, mint_token: Any, writer: Writer, monkeypatch: pytest.MonkeyPatch
) -> None:
    a, interview_id = await _invited(client, mint_token, questions=((PRIORITY, True),))
    repeater = Repeater()
    monkeypatch.setattr(taking, "get_employer_question_provider", lambda: repeater)
    await start(client, a, interview_id)
    asked = (await next_question(client, a, interview_id)).json()["questions"][0]["prompt"]
    assert normalise_prompt(asked) != normalise_prompt(PRIORITY)
    assert len(repeater.contexts) == 2 and repeater.contexts[1].refused


async def test_when_the_ai_cannot_write_nothing_is_lost_and_it_can_be_tried_again(
    client: Any, mint_token: Any, writer: Writer, monkeypatch: pytest.MonkeyPatch
) -> None:
    a, interview_id = await _invited(client, mint_token)
    await start(client, a, interview_id)
    with monkeypatch.context() as patched:
        patched.setattr(taking, "get_employer_question_provider", lambda: Unreachable())
        failed = await next_question(client, a, interview_id)
    assert (failed.status_code, failed.json()["code"]) == (503, "interview_question_unavailable")
    assert (await look(client, a, interview_id))["questions"] == []
    assert (await next_question(client, a, interview_id)).status_code == 200


async def test_an_edit_reaches_nobody_who_has_started(
    client: Any,
    mint_token: Any,
    writer: Writer,
    s3: FakeS3,
) -> None:
    a, interview_id = await _invited(client, mint_token, questions=((PRIORITY, True),))
    await start(client, a, interview_id)
    await save_questions(client, a["employer"], a["job"], ("Describe a mistake you fixed.", True))
    view = await sit(client, a, s3, interview_id)
    assert view["questions"][1]["prompt"] == PRIORITY


async def test_the_interview_is_asked_in_the_language_the_employer_chose(
    client: Any, mint_token: Any, writer: Writer
) -> None:
    employer, job = await bought_job(client, mint_token)
    chosen = await client.put(
        f"{BASE}/jobs/{job['id']}/questions",
        json={"questions": [], "language": "hi"},
        headers=employer["headers"],
    )
    assert chosen.json()["language"] == "hi"
    a = await passed_applicant(client, mint_token, employer, job)
    interview_id = (await invite(client, a)).json()["id"]
    await start(client, a, interview_id)
    await next_question(client, a, interview_id)
    assert writer.contexts[0].language == "hi"


async def test_a_question_is_read_aloud_and_paid_for_once(
    client: Any,
    mint_token: Any,
    writer: Writer,
    s3: FakeS3,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    said: list[str] = []

    class Speaker(FakeSpeaker):
        async def speak(self, *, text: str, language: str) -> Any:
            said.append(text)
            return await super().speak(text=text, language=language)

    monkeypatch.setattr(taking, "get_speech_provider", lambda: Speaker())
    a, interview_id = await _invited(client, mint_token)
    await start(client, a, interview_id)
    prompt = (await next_question(client, a, interview_id)).json()["questions"][0]["prompt"]
    url = f"{MINE}/{interview_id}/questions/0/audio"
    for _ in range(2):
        heard = await client.get(url, headers=a["candidate"]["headers"])
        assert heard.status_code == 200 and heard.json()["url"].startswith("https://")
    assert said == [prompt]
    ahead = await client.get(
        f"{MINE}/{interview_id}/questions/1/audio", headers=a["candidate"]["headers"]
    )
    assert ahead.status_code == 404


# ---------------------------------------------------------------------------
# Going wrong half way
# ---------------------------------------------------------------------------
async def test_the_next_question_waits_for_the_recording_not_for_the_upload(
    client: Any, mint_token: Any, writer: Writer
) -> None:
    a, interview_id = await _invited(client, mint_token)
    await start(client, a, interview_id)
    first = (await next_question(client, a, interview_id)).json()
    again = (await next_question(client, a, interview_id)).json()
    assert again["questions"] == first["questions"], "asking twice writes one question"
    await act(client, a, interview_id, 0, "begin")
    assert len((await next_question(client, a, interview_id)).json()["questions"]) == 1
    await act(client, a, interview_id, 0, "recorded")
    moved_on = (await next_question(client, a, interview_id)).json()
    assert len(moved_on["questions"]) == 2
    assert moved_on["resume_at"] == 0, "the first is not safe until it is stored"


async def test_a_finished_question_is_never_asked_or_recorded_again(
    client: Any,
    mint_token: Any,
    s3: FakeS3,
    writer: Writer,
) -> None:
    a, interview_id = await _invited(client, mint_token)
    await start(client, a, interview_id)
    await next_question(client, a, interview_id)
    assert (await answer(client, a, s3, interview_id, 0)).status_code == 200
    for what in ("begin", "recorded", "upload"):
        refused = await act(client, a, interview_id, 0, what)
        assert (refused.status_code, refused.json()["code"]) == (
            409,
            "ai_interview_answer_already_stored",
        ), what
    assert (await confirm(client, a, interview_id, 0)).status_code == 200, "a retried confirm"
    view = await look(client, a, interview_id)
    assert view["questions"][0]["state"] == "STORED" and view["resume_at"] is None


async def test_closing_the_page_mid_answer_comes_back_to_the_same_question(
    client: Any,
    mint_token: Any,
    s3: FakeS3,
    writer: Writer,
) -> None:
    a, interview_id = await _invited(client, mint_token)
    await start(client, a, interview_id)
    prompt = (await next_question(client, a, interview_id)).json()["questions"][0]["prompt"]
    await act(client, a, interview_id, 0, "begin")
    # The page is gone. On coming back:
    view = await look(client, a, interview_id)
    assert view["resume_at"] == 0 and view["questions"][0]["prompt"] == prompt
    assert (await answer(client, a, s3, interview_id, 0)).status_code == 200
    begun = await scalar(
        "SELECT times_begun FROM ai_interview_answers WHERE interview_id = :i", i=interview_id
    )
    assert begun == 2, "the employer is shown that it was restarted"


@pytest.mark.parametrize(
    ("body", "duration_ms", "code"),
    [
        (b"<html>" + b"x" * 4096, 60_000, "answer_not_audio"),
        (SPOKEN, 126_000, "answer_duration_out_of_range"),
        (b"OggS", 60_000, "answer_too_small"),
    ],
)
async def test_what_is_not_a_recording_is_refused_and_thrown_away(
    client: Any,
    mint_token: Any,
    s3: FakeS3,
    writer: Writer,
    body: bytes,
    duration_ms: int,
    code: str,
) -> None:
    a, interview_id = await _invited(client, mint_token)
    await start(client, a, interview_id)
    await next_question(client, a, interview_id)
    refused = await answer(client, a, s3, interview_id, 0, body=body, duration_ms=duration_ms)
    assert (refused.status_code, refused.json()["code"]) == (422, code)
    assert s3.deleted and not s3.objects
    assert (await answer(client, a, s3, interview_id, 0)).status_code == 200


async def test_confirming_an_upload_that_never_landed_is_refused(
    client: Any,
    mint_token: Any,
    s3: FakeS3,
    writer: Writer,
) -> None:
    a, interview_id = await _invited(client, mint_token)
    await start(client, a, interview_id)
    await next_question(client, a, interview_id)
    for what in ("begin", "recorded", "upload"):
        await act(client, a, interview_id, 0, what)
    missing = await confirm(client, a, interview_id, 0)
    assert (missing.status_code, missing.json()["code"]) == (
        409,
        "ai_interview_answer_not_uploaded",
    )


async def test_the_sixth_answer_submits_it_and_nothing_heard_is_kept(
    client: Any,
    mint_token: Any,
    s3: FakeS3,
    writer: Writer,
) -> None:
    a, interview_id = await _invited(client, mint_token)
    await start(client, a, interview_id)
    view = await sit(client, a, s3, interview_id)
    assert view["state"] == "SUBMITTED" and view["submitted_at"]
    kept = await rows(
        "SELECT transcript, heard_at, mime FROM ai_interview_answers WHERE interview_id = :i",
        i=interview_id,
    )
    assert len(kept) == QUESTIONS and all(r["transcript"] is None for r in kept)
    assert any(r["heard_at"] for r in kept) and {r["mime"] for r in kept} == {"audio/ogg"}
    told = await rows(
        "SELECT payload FROM outbox WHERE event_type = 'ai_interviews.submitted' "
        "AND aggregate_id = :i",
        i=interview_id,
    )
    assert len(told) == 1
    after = await next_question(client, a, interview_id)
    assert after.json()["params"]["state"] == "SUBMITTED"


async def test_answers_arriving_out_of_order_still_submit_once(
    client: Any,
    mint_token: Any,
    s3: FakeS3,
    writer: Writer,
) -> None:
    a, interview_id = await _invited(client, mint_token)
    await start(client, a, interview_id)
    for index in range(QUESTIONS):
        await next_question(client, a, interview_id)
        await act(client, a, interview_id, index, "begin")
        await act(client, a, interview_id, index, "recorded")
    states = []
    for index in reversed(range(QUESTIONS)):
        ticket = (await act(client, a, interview_id, index, "upload")).json()
        s3.send(ticket["url"], SPOKEN)
        states.append((await confirm(client, a, interview_id, index)).json()["state"])
    assert states == ["STARTED"] * 5 + ["SUBMITTED"]


async def test_a_day_after_starting_it_can_no_longer_be_continued(
    client: Any,
    mint_token: Any,
    s3: FakeS3,
    writer: Writer,
) -> None:
    a, interview_id = await _invited(client, mint_token)
    await start(client, a, interview_id)
    await next_question(client, a, interview_id)
    await age_invitation(interview_id, hours=24, minutes=1)
    view = await look(client, a, interview_id)
    assert view["can_continue"] is False
    late = await act(client, a, interview_id, 0, "begin")
    assert (late.status_code, late.json()["code"]) == (409, "ai_interview_not_open")
    assert late.json()["params"]["state"] == "TIME_UP"


async def test_withdrawing_the_application_ends_the_interview(
    client: Any, mint_token: Any, writer: Writer
) -> None:
    a, interview_id = await _invited(client, mint_token)
    await start(client, a, interview_id)
    gone = await client.post(
        f"{API}/candidate/applications/{a['id']}/withdraw", headers=a["candidate"]["headers"]
    )
    assert gone.status_code == 200, gone.text
    late = await next_question(client, a, interview_id)
    assert (late.status_code, late.json()["params"]["state"]) == (409, "APPLICATION_CLOSED")


# ---------------------------------------------------------------------------
# Video
# ---------------------------------------------------------------------------
async def test_a_video_answer_is_stored_as_video_and_only_its_sound_is_heard(
    client: Any,
    mint_token: Any,
    s3: FakeS3,
    writer: Writer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    heard: list[tuple[int, str]] = []

    class Listener(FakeTranscriber):
        async def transcribe(self, *, audio: bytes, mime: str) -> Transcript:
            heard.append((len(audio), mime))
            return await super().transcribe(audio=audio, mime=mime)

    async def only_the_sound(*, bucket: str, key: str, mime: str) -> tuple[bytes, str]:
        assert mime == "video/webm"
        return b"sound" * 1000, "audio/webm"

    monkeypatch.setattr(taking, "get_transcription_provider", lambda: Listener())
    monkeypatch.setattr(taking, "sound_of", only_the_sound)
    a, interview_id = await _invited(client, mint_token, kind="VIDEO")
    await start(client, a, interview_id, kind="VIDEO")
    await next_question(client, a, interview_id)
    ticket = (await act(client, a, interview_id, 0, "upload")).json()
    assert ticket["max_bytes"] == 60 * 1024 * 1024 and "video/webm" in ticket["accepted_types"]
    assert (await answer(client, a, s3, interview_id, 0, body=FILMED)).status_code == 200
    await next_question(client, a, interview_id)
    assert heard == [(5000, "audio/webm")], "a picture never reaches the speech service"
    assert (
        await scalar(
            "SELECT mime FROM ai_interview_answers WHERE interview_id = :i AND question_index = 0",
            i=interview_id,
        )
        == "video/webm"
    )


async def test_an_answer_that_cannot_be_heard_never_stops_the_interview(
    client: Any,
    mint_token: Any,
    s3: FakeS3,
    writer: Writer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def no_tool(*, bucket: str, key: str, mime: str) -> None:
        return None

    monkeypatch.setattr(taking, "sound_of", no_tool)
    a, interview_id = await _invited(client, mint_token, kind="VIDEO")
    await start(client, a, interview_id, kind="VIDEO")
    await next_question(client, a, interview_id)
    await answer(client, a, s3, interview_id, 0, body=FILMED)
    assert (await next_question(client, a, interview_id)).status_code == 200
    assert writer.contexts[1].this_session[0].transcript is None


# ---------------------------------------------------------------------------
# What staff see of all of them together
# ---------------------------------------------------------------------------
async def test_staff_see_how_many_employers_interviews_were_sold_and_taken(
    client: Any, mint_token: Any, writer: Writer, s3: FakeS3
) -> None:
    audio, video = AI_INTERVIEW_PRODUCTS
    admin = await _staff(mint_token)

    async def figures() -> dict[str, dict[str, Any]]:
        response = await client.get(f"{API}/admin/analytics/addons", headers=admin["headers"])
        assert response.status_code == 200, response.text
        found = {row["kind"]: row for row in response.json()["employer_interviews"]}
        assert list(found) == ["AUDIO", "VIDEO"]
        return found

    before = await figures()
    a, interview_id = await _invited(client, mint_token, kind="VIDEO")
    # Audio instead, which a video package allows: still the employer's video package.
    assert (await start(client, a, interview_id)).status_code == 200
    await _invited(client, mint_token)
    after = await figures()

    def more(kind: str) -> dict[str, int]:
        return {k: after[kind][k] - before[kind][k] for k in after[kind] if k != "kind"}

    assert more("VIDEO") == {
        "packages": 1,
        "seats": video.seats,
        "invited": 1,
        "started": 1,
        "submitted": 0,
        "revenue_minor": video.price_minor,
    }
    assert more("AUDIO") == {
        "packages": 1,
        "seats": audio.seats,
        "invited": 1,
        "started": 0,
        "submitted": 0,
        "revenue_minor": audio.price_minor,
    }


async def test_what_an_employer_pays_for_a_package_is_counted_as_an_employers_money(
    client: Any, mint_token: Any
) -> None:
    """The payment names no subscriber, and everything without one was put down to
    candidates."""
    admin = await _staff(mint_token)

    async def paid() -> dict[str, int]:
        response = await client.get(f"{API}/admin/analytics/revenue", headers=admin["headers"])
        assert response.status_code == 200, response.text
        return {row["key"]: row["amount_minor"] for row in response.json()["by_audience"]}

    employer, job = await bought_job(client, mint_token)
    before = await paid()
    await buy(client, employer, job)
    after = await paid()
    price = AI_INTERVIEW_PRODUCTS[0].price_minor
    assert after["EMPLOYER"] - before["EMPLOYER"] == price
    assert after.get("CANDIDATE", 0) == before.get("CANDIDATE", 0)
