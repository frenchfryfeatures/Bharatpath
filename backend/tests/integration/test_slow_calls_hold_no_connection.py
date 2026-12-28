"""While a request waits for a model, a voice or the resume renderer, its
database connection is back in the pool (2026-12-24).

There are fifteen connections for everybody, and a model may take a minute. A
request used to keep one from its first query to its answer, so a classroom
adding resumes at the same moment left none for anyone else.

What must survive the wait is the row-level binding: it belongs to a
transaction, and without it a candidate's reads come back empty.
"""

from __future__ import annotations

import asyncio
import uuid
from collections.abc import Callable
from typing import Any
from unittest.mock import Mock

import pytest
from sqlalchemy import text

from app.core import db, storage
from app.modules.ai_interviews import taking
from app.modules.assistant import service as assistant_service
from app.modules.candidate import career_service
from app.modules.discovery import ai_search
from app.modules.interview import service as interview_service
from app.modules.resume import apart, comparison, history, points, polish
from app.modules.resume import service as resume_service
from app.modules.resume_builder import rendering
from tests.fake_interview import FakeQuestionWriter, FakeSpeaker, FakeTranscriber
from tests.fake_planner import KeywordPlanner
from tests.integration import ai_interview_helpers as employers
from tests.integration.test_ai_search import PATH as SEARCHES
from tests.integration.test_ai_search import _filters, _model
from tests.integration.test_assistant import _ids, _say
from tests.integration.test_candidate_marketplace import _candidate, _employer, _job
from tests.integration.test_interview import BASE, _answer, _paying
from tests.integration.test_interview_questions import SPOKEN, _start, fake_s3  # noqa: F401
from tests.integration.test_job_recommendations import _word
from tests.integration.test_resume_builder import _fill, _onboarded, s3  # noqa: F401
from tests.integration.test_resume_intake import PDF, FakeS3

pytestmark = pytest.mark.integration

API = "/api/v1"
CV = "Asha Rao\nAccountant at Example Traders, 2019 to 2024. Tally, GST returns and payroll."


@pytest.fixture
def held() -> list[int]:
    """How many of the app's connections were out during each slow call."""
    return []


def _watched(held: list[int], real: Callable[..., Any]) -> Callable[..., Any]:
    async def call(*args: Any, **kwargs: Any) -> Any:
        held.append(db.get_engine().pool.checkedout())  # type: ignore[attr-defined]
        return await real(*args, **kwargs)

    return call


async def test_the_chat_waits_without_one_and_still_finds_the_job(
    client: Any, mint_token: Any, held: list[int], monkeypatch: pytest.MonkeyPatch
) -> None:
    planner = KeywordPlanner()
    monkeypatch.setattr(planner, "plan", _watched(held, planner.plan))
    monkeypatch.setattr(assistant_service, "get_planner", lambda: planner)
    skill = _word()
    job = await _job(client, await _employer(client, mint_token), title=_word(), skills=[skill])

    body = await _say(client, await _candidate(mint_token), f"find {skill} jobs")
    assert _ids(body) == [job["id"]], "the search after the wait still knows who is asking"
    assert held == [0]


async def test_a_search_in_an_employers_words_waits_without_one(
    client: Any, mint_token: Any, held: list[int], monkeypatch: pytest.MonkeyPatch
) -> None:
    _model(monkeypatch, _filters(skills=["AWS"]), _filters(skills=["AWS"], cities=["Pune"]))
    monkeypatch.setattr(ai_search, "plan_search", _watched(held, ai_search.plan_search))
    headers = (await _employer(client, mint_token))["headers"]

    first = await client.post(SEARCHES, headers=headers, json={"message": "AWS"})
    assert first.status_code == 201, "the plan is kept, so its owner was bound again"
    second = await client.post(
        SEARCHES, headers=headers, json={"message": "In Pune", "previous_id": first.json()["id"]}
    )
    assert second.json()["filters"]["cities"] == ["Pune"]
    assert held == [0, 0]


async def test_reading_a_resume_waits_without_one(
    client: Any, mint_token: Any, held: list[int], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        resume_service, "structure_resume", _watched(held, resume_service.structure_resume)
    )
    monkeypatch.setattr(
        career_service, "extract_career", _watched(held, _facts(career_service.extract_career))
    )
    me = await _onboarded(client, mint_token, answers=False)

    pasted = await client.post(
        f"{API}/candidate/resume/text", json={"text": CV}, headers=me["headers"]
    )
    assert pasted.status_code == 201, pasted.text
    version = pasted.json()["resume_version_id"]
    edited = await client.post(
        f"{API}/candidate/resume/versions/{version}/edit",
        json={"text": CV + " Excel."},
        headers=me["headers"],
    )
    assert edited.status_code == 201, edited.text
    filled = await client.post(
        f"{API}/candidate/profile/prefill/{edited.json()['resume_version_id']}",
        headers=me["headers"],
    )
    assert filled.status_code == 200, filled.text
    assert filled.json()["details"]["company_name"] == "Example Traders"
    assert held == [0, 0, 0]


def _facts(real: Callable[..., Any]) -> Callable[..., Any]:
    from app.modules.candidate.extraction import ExtractedCareer

    async def read(*_: Any, **__: Any) -> Any:
        assert real
        return ExtractedCareer(company_name="Example Traders")

    return read


async def test_an_answer_typed_while_the_resume_was_being_read_is_kept(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The candidate's own answers win, those saved during the wait included."""
    me = await _onboarded(client, mint_token, answers=False)
    pasted = await client.post(
        f"{API}/candidate/resume/text", json={"text": CV}, headers=me["headers"]
    )

    async def read(*_: Any, **__: Any) -> Any:
        saved = await client.put(
            f"{API}/candidate/profile/details",
            json={"details": {"company_name": "My Own Shop"}, "complete": False},
            headers=me["headers"],
        )
        assert saved.status_code == 200, saved.text
        return await _facts(read)()

    monkeypatch.setattr(career_service, "extract_career", read)
    filled = await client.post(
        f"{API}/candidate/profile/prefill/{pasted.json()['resume_version_id']}",
        headers=me["headers"],
    )
    assert filled.status_code == 200, filled.text
    assert filled.json()["details"]["company_name"] == "My Own Shop"


async def test_comparing_two_resumes_waits_without_one(
    held: list[int], monkeypatch: pytest.MonkeyPatch
) -> None:
    async def advice(*_: Any) -> Any:
        return comparison.Advice(stronger="similar", explanation="Same.", suggestion="None.")

    async def pair(session: Any, *_: Any) -> Any:
        await session.execute(text("SELECT 1"))
        return object(), object()

    async def document(*_: Any) -> Any:
        return object()

    monkeypatch.setattr(comparison, "advice", _watched(held, advice))
    monkeypatch.setattr(history, "pair", pair)
    monkeypatch.setattr(history, "document", document)
    monkeypatch.setattr(history, "content", lambda *_: {})
    async for session in db.get_db():
        await history.compare(session, uuid.uuid4(), uuid.uuid4(), uuid.uuid4(), explain=True)
    assert held == [0]


async def test_drawing_a_resume_waits_without_one(
    client: Any,
    mint_token: Any,
    s3: Any,  # noqa: F811
    held: list[int],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    me = await _onboarded(client, mint_token)
    draft = await _fill(client, me)
    monkeypatch.setattr(rendering, "_post", _watched(held, rendering._post))
    drawn = [
        await client.post(
            f"{API}/candidate/resume-builder/preview",
            json={"template_key": "modern", "content": draft["content"]},
            headers=me["headers"],
        ),
        await client.post(f"{API}/candidate/resume-builder/download", headers=me["headers"]),
    ]
    assert [r.status_code for r in drawn] == [200, 200]
    assert held == [0, 0]


async def test_reading_and_drawing_a_file_waits_without_one(
    client: Any,
    mint_token: Any,
    s3: Any,  # noqa: F811
    held: list[int],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Each may take as long as `apart.SECONDS`, after a turn that may take
    longer."""

    def watched(job: str, content: bytes, mime: str) -> dict[str, Any]:
        held.append(db.get_engine().pool.checkedout())  # type: ignore[attr-defined]
        return run(job, content, mime)

    run = apart._run
    monkeypatch.setattr(apart, "_run", watched)
    bucket = Mock(put_object=lambda *, Key, Body, **_: s3.objects.update({Key: Body}))
    monkeypatch.setattr(storage, "get_s3_client", lambda: bucket)
    me = await _onboarded(client, mint_token)
    added = await client.post(
        f"{API}/candidate/resume/intake",
        files={"file": ("resume.pdf", PDF, "application/pdf")},
        headers=me["headers"],
    )
    assert added.status_code == 201, added.text
    shown = await client.get(
        f"{API}/candidate/resume/versions/{added.json()['resume_version_id']}/preview",
        headers=me["headers"],
    )
    assert shown.status_code == 200, shown.text
    assert len(shown.json()["pages"]) == 1
    assert held == [0, 0]

    # With no process to draw it in, the client opens the file itself.
    def nothing_left(*_: Any) -> None:
        raise OSError("no memory for another process")

    monkeypatch.setattr(apart, "_run", nothing_left)
    shown = await client.get(str(shown.request.url), headers=me["headers"])
    assert (shown.status_code, shown.json()["pages"]) == (200, []), shown.text


async def test_an_interview_waits_for_its_question_and_its_voice_without_one(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,  # noqa: F811
    held: list[int],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    writer, ear, voice = FakeQuestionWriter(), FakeTranscriber(), FakeSpeaker()
    monkeypatch.setattr(writer, "draft", _watched(held, writer.draft))
    monkeypatch.setattr(ear, "transcribe", _watched(held, ear.transcribe))
    monkeypatch.setattr(voice, "speak", _watched(held, voice.speak))
    monkeypatch.setattr(interview_service, "get_question_provider", lambda: writer)
    monkeypatch.setattr(interview_service, "get_transcription_provider", lambda: ear)
    monkeypatch.setattr(interview_service, "get_speech_provider", lambda: voice)
    me = await _paying(client, mint_token)

    session_id = (await _start(client, me, fake_s3))["id"]
    assert held == [0], "the first question"
    spoken = await client.get(
        f"{BASE}/sessions/{session_id}/questions/0/audio", headers=me["headers"]
    )
    assert spoken.status_code == 200, spoken.text
    assert held == [0, 0], "its voice"
    stored = await _answer(client, fake_s3, me, session_id, 0, blob=SPOKEN)
    assert stored.status_code == 200, stored.text
    following = await client.post(
        f"{BASE}/sessions/{session_id}/next-question", headers=me["headers"]
    )
    assert len(following.json()["questions"]) == 2
    assert held == [0, 0, 0, 0], "hearing the answer, and the next question"


async def test_an_employers_interview_waits_without_one_too(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,  # noqa: F811
    held: list[int],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    writer, ear, voice = FakeQuestionWriter(), FakeTranscriber(), FakeSpeaker()
    monkeypatch.setattr(writer, "draft", _watched(held, writer.draft))
    monkeypatch.setattr(ear, "transcribe", _watched(held, ear.transcribe))
    monkeypatch.setattr(voice, "speak", _watched(held, voice.speak))
    monkeypatch.setattr(taking, "get_employer_question_provider", lambda: writer)
    monkeypatch.setattr(taking, "get_transcription_provider", lambda: ear)
    monkeypatch.setattr(taking, "get_speech_provider", lambda: voice)
    async with employers.on_sale():
        employer, job = await employers.bought_job(client, mint_token)
        a = await employers.passed_applicant(client, mint_token, employer, job)
        interview_id = (await employers.invite(client, a)).json()["id"]
    assert (await employers.start(client, a, interview_id)).status_code == 200

    first = await employers.next_question(client, a, interview_id)
    assert len(first.json()["questions"]) == 1, first.text
    assert held == [0], "the first question"
    spoken = await client.get(
        f"{employers.MINE}/{interview_id}/questions/0/audio", headers=a["candidate"]["headers"]
    )
    assert spoken.status_code == 200, spoken.text
    assert held == [0, 0], "its voice"
    stored = await employers.answer(client, a, fake_s3, interview_id, 0)
    assert stored.status_code == 200, stored.text
    following = await employers.next_question(client, a, interview_id)
    assert len(following.json()["questions"]) == 2, following.text
    assert held == [0, 0, 0, 0], "hearing the answer, and the next question"

    # Twelve at once: a double tap pays for one hearing and one question. What is
    # out then may be another's own short read, so only the calls are counted.
    stored = await employers.answer(client, a, fake_s3, interview_id, 1)
    assert stored.status_code == 200, stored.text
    together = await asyncio.gather(
        *(employers.next_question(client, a, interview_id) for _ in range(12))
    )
    assert {r.status_code for r in together} == {200}
    assert {len(r.json()["questions"]) for r in together} == {3}
    assert len(held) == 6


# --- the tool itself ------------------------------------------------------------
async def _bound(session: Any) -> tuple[str, str]:
    row = await session.execute(
        text("SELECT current_setting('app.user_id', true), current_setting('app.tenant_id', true)")
    )
    user, tenant = row.one()
    return user, tenant


async def test_who_is_asking_is_bound_again_after_the_wait_and_after_a_failure() -> None:
    user, tenant = uuid.uuid4(), uuid.uuid4()
    async for session in db.get_db():
        await db.set_transaction_user(session, user)
        await db.set_transaction_tenant(session, tenant)
        async with db.connection_given_back(session):
            pass
        assert await _bound(session) == (str(user), str(tenant))
        await db.clear_transaction_tenant(session)
        with pytest.raises(LookupError):
            async with db.connection_given_back(session):
                raise LookupError
        assert await _bound(session) == (str(user), ""), "an ended binding stays ended"


async def test_a_binding_never_outlives_its_request() -> None:
    async for session in db.get_db():
        await db.set_transaction_user(session, uuid.uuid4())
        async with db.connection_given_back(session):
            pass
    async for session in db.get_db():
        assert await _bound(session) in {("", ""), (None, None), ("", None), (None, "")}


async def test_a_background_task_keeps_its_transaction_whole() -> None:
    """A task's writes stand or fall together: only a request may be paused."""
    async with db.get_session_factory()() as session, session.begin():
        before = await session.scalar(text("SELECT txid_current()"))
        async with db.connection_given_back(session):
            pass
        assert await session.scalar(text("SELECT txid_current()")) == before


async def test_points_and_better_lines_wait_without_one(
    client: Any, mint_token: Any, held: list[int], monkeypatch: pytest.MonkeyPatch
) -> None:
    async def suggest(_: Any) -> list[Any]:
        return [{"section": "skills", "entry": None, "advice": "Group your skills."}]

    async def polished(*_: Any) -> tuple[list[Any], list[str]]:
        return [], ["Billing"]

    monkeypatch.setattr(points, "suggest", _watched(held, suggest))
    monkeypatch.setattr(polish, "polished", _watched(held, polished))
    me = await _onboarded(client, mint_token, answers=False)
    await _fill(client, me, experience=[{"company": "Shop", "description": "did billing"}])
    for what in ("points", "polish"):
        answer = await client.post(f"{API}/candidate/resume-builder/{what}", headers=me["headers"])
        assert answer.json()["status"] == "READY", answer.text
    assert held == [0, 0]
