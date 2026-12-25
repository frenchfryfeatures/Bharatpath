"""An interview in English, Hindi or Hinglish, through HTTP and the database
(the user, 2026-12-25)."""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.modules.interview.questions import QuestionContext, StubQuestionProvider
from app.modules.privacy import repository as privacy_repository
from tests.conftest import _seed_url, sessions
from tests.integration.test_interview import BASE, _answer, _buy, _catalogue, _checked, _paying
from tests.integration.test_interview_questions import (
    SPOKEN,
    CountingSpeaker,
    RecordingProvider,
    _audio,
    _next,
    _sit_written_session,
    fake_s3,
    speaker,
    writer,
)
from tests.integration.test_payments import _scalar
from tests.integration.test_resume_intake import FakeS3
from tests.integration.test_video_interview import AGREED, Looking, _settle, video_on

pytestmark = pytest.mark.integration

__all__ = ["_catalogue", "fake_s3", "speaker", "video_on", "writer"]  # shared fixtures


async def _ready(client: Any, fake: FakeS3, me: dict[str, Any]) -> None:
    await _checked(client, me, fake)
    await _buy(client, me)


async def _start(client: Any, me: dict[str, Any], **body: Any) -> Any:
    return await client.post(f"{BASE}/sessions", json=body, headers=me["headers"])


async def _offered(client: Any, me: dict[str, Any]) -> Any:
    offer = await client.get(f"{BASE}/offer", headers=me["headers"])
    assert offer.status_code == 200, offer.text
    return offer.json()["language"]


async def _set_locale(me: dict[str, Any], locale: str) -> None:
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text("UPDATE users SET locale = :l WHERE id = :u"), {"l": locale, "u": str(me["id"])}
        )


async def test_an_interview_is_written_and_read_aloud_in_the_language_chosen(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,
    writer: RecordingProvider,
    speaker: CountingSpeaker,
) -> None:
    me = await _paying(client, mint_token)
    await _ready(client, fake_s3, me)
    started = await _start(client, me, language="hi-Latn")
    assert started.status_code == 201, started.text
    session = started.json()
    assert session["language"] == "hi-Latn"

    sid = str(session["id"])
    assert (await _answer(client, fake_s3, me, sid, 0, blob=SPOKEN)).status_code == 200
    assert (await _next(client, me, sid)).status_code == 200
    assert [context.language for context in writer.contexts] == ["hi-Latn", "hi-Latn"]

    assert (await client.get(_audio(sid, 0), headers=me["headers"])).status_code == 200
    assert [language for _, language in speaker.said] == ["hi-Latn"]


async def test_the_last_choice_is_offered_first_next_time(
    client: Any, mint_token: Any, fake_s3: FakeS3, writer: RecordingProvider
) -> None:
    me = await _paying(client, mint_token)
    assert await _offered(client, me) == "en"
    await _ready(client, fake_s3, me)
    assert (await _start(client, me, language="hi")).status_code == 201
    assert await _offered(client, me) == "hi"


async def test_an_app_that_does_not_ask_uses_the_accounts_language(
    client: Any, mint_token: Any, fake_s3: FakeS3, writer: RecordingProvider
) -> None:
    me = await _paying(client, mint_token)
    await _set_locale(me, "bn")
    # Bengali is not one of the three, so the screen starts on English.
    assert await _offered(client, me) == "en"
    await _ready(client, fake_s3, me)
    started = await client.post(f"{BASE}/sessions", headers=me["headers"])
    assert started.status_code == 201, started.text
    assert started.json()["language"] == "bn"
    assert writer.contexts[0].language == "bn"


async def test_an_interview_from_before_the_choice_keeps_following_the_account(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,
    writer: RecordingProvider,
    speaker: CountingSpeaker,
) -> None:
    me = await _paying(client, mint_token)
    await _ready(client, fake_s3, me)
    sid = str((await _start(client, me)).json()["id"])
    await _set_locale(me, "hi")
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text("ALTER TABLE interview_sessions DISABLE TRIGGER trg_guard_interview_session_write")
        )
        await session.execute(
            text("UPDATE interview_sessions SET language = NULL WHERE id = :s"), {"s": sid}
        )
        await session.execute(
            text("ALTER TABLE interview_sessions ENABLE TRIGGER trg_guard_interview_session_write")
        )
    assert (await client.get(_audio(sid, 0), headers=me["headers"])).status_code == 200
    assert speaker.said[0][1] == "hi"
    seen = await client.get(f"{BASE}/sessions/{sid}", headers=me["headers"])
    assert seen.json()["language"] == "hi"


async def test_a_language_we_do_not_offer_is_refused(
    client: Any, mint_token: Any, fake_s3: FakeS3, writer: RecordingProvider
) -> None:
    me = await _paying(client, mint_token)
    await _ready(client, fake_s3, me)
    assert (await _start(client, me, language="fr")).status_code == 422
    assert writer.contexts == []


async def test_an_open_interview_keeps_its_language(
    client: Any, mint_token: Any, fake_s3: FakeS3, writer: RecordingProvider
) -> None:
    me = await _paying(client, mint_token)
    await _ready(client, fake_s3, me)
    first = (await _start(client, me, language="hi")).json()
    again = (await _start(client, me, language="en")).json()
    assert (again["id"], again["language"]) == (first["id"], "hi")

    with pytest.raises(DBAPIError, match="what a session is never changes"):
        async with sessions(_seed_url())() as session, session.begin():
            await session.execute(
                text("UPDATE interview_sessions SET language = 'en' WHERE id = :s"),
                {"s": first["id"]},
            )


async def test_a_video_interview_has_the_same_choice(
    client: Any, mint_token: Any, fake_s3: FakeS3, writer: RecordingProvider, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    await _checked(client, me, fake_s3)
    checkout = await client.post(
        f"{BASE}/checkout",
        json={**AGREED, "acknowledge_no_score_increase": True},
        headers=me["headers"],
    )
    assert await _settle(client, checkout.json()["payment_id"]) == "APPLIED"
    started = await _start(client, me, **AGREED, language="hi")
    assert started.status_code == 201, started.text
    assert (started.json()["mode"], started.json()["language"]) == ("VIDEO", "hi")
    assert writer.contexts[0].language == "hi"


class TranslatingWriter(StubQuestionProvider):
    """Opens a Hindi interview with the English one's first question, once."""

    HINDI = "पुणे में आपने जो गोदाम चलाया, उसके बारे में बताइए।"
    MEANS = "Tell me about the warehouse stock counting system you built in Pune."
    NEW = "किसी नाराज़ ग्राहक को आपने कैसे शांत किया?"
    NEW_MEANS = "How did you calm an angry customer?"

    def __init__(self) -> None:
        self.refused: list[tuple[str, ...]] = []

    async def draft(self, *, context: QuestionContext) -> dict[str, Any]:
        drafted = await super().draft(context=context)
        if context.language == "en":
            return {**drafted, "prompt": self.MEANS} if context.index == 0 else drafted
        self.refused.append(context.refused)
        prompt, means = (self.NEW, self.NEW_MEANS) if context.refused else (self.HINDI, self.MEANS)
        return {
            "kind": drafted["kind"],
            "prompt": prompt,
            "looking_for": "एक असली उदाहरण और आपने क्या किया।",
            "in_english": means,
        }


async def test_a_question_asked_in_english_never_comes_back_in_hindi(
    client: Any, mint_token: Any, fake_s3: FakeS3, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.modules.interview import service as interview_service
    from app.modules.interview.evaluation import StubTranscriptionProvider

    translating = TranslatingWriter()
    monkeypatch.setattr(interview_service, "get_question_provider", lambda: translating)
    monkeypatch.setattr(
        interview_service, "get_transcription_provider", lambda: StubTranscriptionProvider()
    )
    me = await _paying(client, mint_token)
    await _sit_written_session(client, fake_s3, me)
    await _ready(client, fake_s3, me)
    started = await _start(client, me, language="hi")
    assert started.status_code == 201, started.text
    assert started.json()["questions"][0]["prompt"] == translating.NEW
    assert translating.MEANS in translating.refused[1][0]
    # Kept, so a third interview in any language is compared with it too.
    kept = await _scalar(
        "SELECT prompt_in_english FROM interview_session_questions WHERE session_id = :s",
        s=started.json()["id"],
    )
    assert kept == translating.NEW_MEANS


async def test_the_export_says_which_language_it_was_in(
    client: Any, mint_token: Any, fake_s3: FakeS3, writer: RecordingProvider
) -> None:
    me = await _paying(client, mint_token)
    await _ready(client, fake_s3, me)
    assert (await _start(client, me, language="hi-Latn")).status_code == 201
    async with sessions(_seed_url())() as session:
        [row] = await privacy_repository.export_section(
            session, section="interviews", user_id=uuid.UUID(str(me["id"]))
        )
    assert row["language"] == "hi-Latn"
