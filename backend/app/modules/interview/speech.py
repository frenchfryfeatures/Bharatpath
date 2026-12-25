"""Questions read aloud (2026-10-16), behind one interface.

The interviewer speaks: each written question is turned into audio on the
server, once, and the app plays it from a presigned link. The text is still
sent and still shown -- audio is how the question is *put*, never the only
way to read it, so a candidate who cannot hear it loses nothing.

Two implementations, and no stub (2026-12-23; the tests' own is in
`tests/fake_interview.py`):

* **Unconfigured** -- the default. The audio route answers 503
  `interview_question_audio_unavailable` and the app shows the text alone.
* **Sarvam** (`sarvam.SarvamSpeechProvider`, `bulbul`, voice Ishita) -- the
  real one. It
  reads every one of our nine locales and processes in India.

What a real implementation must satisfy:

  * It is given the question's words and the language to speak them in, and
    nothing else: no name, no CV, no score.
  * It returns audio a phone and a browser can both play, with its MIME type.
  * A failure raises `QuestionAudioUnavailableError`. Nothing is stored, the
    question is unaffected, and the app retries or carries on with the text.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Protocol

from fastapi import status

from app.core.errors import AppError
from app.settings import get_settings


class QuestionAudioUnavailableError(AppError):
    """No speech provider, or it failed. The question is unaffected: show its
    text, and ask for the audio again if you want it."""

    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    code = "interview_question_audio_unavailable"
    title = "The question could not be read aloud"


@dataclass(frozen=True, slots=True)
class Speech:
    audio: bytes
    mime: str


class SpeechProvider(Protocol):
    name: str
    version: str

    async def speak(self, *, text: str, language: str) -> Speech: ...


class UnconfiguredSpeechProvider:
    name = "none"
    version = "none"

    async def speak(self, *, text: str, language: str) -> Speech:
        raise QuestionAudioUnavailableError()


@lru_cache(maxsize=1)
def get_speech_provider() -> SpeechProvider:
    settings = get_settings()
    if settings.interview_question_speech_provider == "sarvam":
        # Imported here: `sarvam` imports this module.
        from app.modules.interview.sarvam import SarvamSpeechProvider

        return SarvamSpeechProvider()
    return UnconfiguredSpeechProvider()
