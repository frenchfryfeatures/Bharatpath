"""A candidate is answered by the real provider or by nobody (the user, 2026-12-23).

The chat's replies and the mock interview's questions, transcripts, feedback,
voice and camera notes each had a stub in the product, refused in staging and prod only,
while both live hosts run `ENVIRONMENT=dev`. On 2026-12-18 one local interview
was asked by the stub from start to finish: the settings file still said so.

A setting now chooses the real provider or `none`, and `none` says so: a 503,
or a report that stays PENDING. The tests' own stand-ins are
`tests/fake_planner.py` and `tests/fake_interview.py`, where no setting can
reach them.
"""

from __future__ import annotations

import importlib
import inspect
import pkgutil
from types import ModuleType
from typing import Any, get_args

import pytest
from pydantic import ValidationError

from app.modules import ai_interviews, assistant, interview
from app.modules.assistant.planner import AssistantUnavailableError, get_planner
from app.modules.interview.evaluation import (
    EvaluationUnavailableError,
    get_evaluation_provider,
    get_transcription_provider,
)
from app.modules.interview.questions import QuestionUnavailableError, get_question_provider
from app.modules.interview.speech import QuestionAudioUnavailableError, get_speech_provider
from app.modules.interview.vision import VisionUnavailableError, get_vision_provider
from app.settings import Environment, Settings

#: Setting -> (everything it may be, its default).
PROVIDERS: dict[str, tuple[set[str], str]] = {
    "assistant_provider": ({"openai", "none"}, "openai"),
    "interview_question_provider": ({"openai", "none"}, "openai"),
    "interview_evaluation_provider": ({"openai", "none"}, "none"),
    "interview_transcription_provider": ({"sarvam", "none"}, "none"),
    "interview_question_speech_provider": ({"sarvam", "none"}, "none"),
    "interview_vision_provider": ({"openai", "none"}, "none"),
}

#: The method that answers -> its module, and every class there that has it.
ANSWERED_BY: dict[str, tuple[ModuleType, set[str]]] = {
    "plan": (assistant, {"Planner", "OpenAIPlanner"}),
    "draft": (
        interview,
        {"QuestionProvider", "OpenAIQuestionProvider", "OpenAIEmployerQuestionProvider"},
    ),
    "transcribe": (
        interview,
        {
            "TranscriptionProvider",
            "SarvamTranscriptionProvider",
            "UnconfiguredTranscriptionProvider",
        },
    ),
    "evaluate": (
        interview,
        {"EvaluationProvider", "OpenAIEvaluationProvider", "UnconfiguredEvaluationProvider"},
    ),
    "review": (ai_interviews, {"Reviewer", "OpenAIReviewer", "UnconfiguredReviewer"}),
    "speak": (
        interview,
        {"SpeechProvider", "SarvamSpeechProvider", "UnconfiguredSpeechProvider"},
    ),
    "describe": (
        interview,
        {"VisionProvider", "OpenAIVisionProvider", "UnconfiguredVisionProvider"},
    ),
}

#: Settings that start in every environment, the deployed ones included.
STARTS: dict[str, Any] = {
    "assistant_provider": "openai",
    "interview_question_provider": "openai",
    "interview_evaluation_provider": "none",
    "interview_transcription_provider": "none",
    "interview_question_speech_provider": "none",
    "interview_vision_provider": "none",
    "openai_api_key": "sk-test",
    "payments_provider": "none",
    "database_url": "postgresql+asyncpg://u:p@localhost/db",
    "redis_url": "redis://localhost:6379/0",
    "auth_allow_local_tokens": False,
    "cognito_candidate_pool_id": "ap-south-1_x",
}


@pytest.mark.parametrize("setting", PROVIDERS)
def test_a_provider_is_the_real_one_or_none(setting: str) -> None:
    allowed, default = PROVIDERS[setting]
    field = Settings.model_fields[setting]
    assert set(get_args(field.annotation)) == allowed
    assert field.default == default


def test_only_payments_and_messages_still_have_a_stub() -> None:
    """By decision: no gateway is chosen (D3), and a message is not an answer.
    Any other provider's setting that offers one fails here, new ones included."""
    offering_one = {
        name
        for name, field in Settings.model_fields.items()
        if "stub" in get_args(field.annotation)
    }
    assert offering_one == {
        "payments_provider",
        "notifications_email_provider",
        "notifications_sms_provider",
    }


@pytest.mark.parametrize("environment", get_args(Environment))
@pytest.mark.parametrize("setting", PROVIDERS)
def test_a_stub_stops_the_api_from_starting_everywhere(setting: str, environment: str) -> None:
    Settings(**{**STARTS, "environment": environment})
    with pytest.raises(ValidationError) as refused:
        Settings(**{**STARTS, "environment": environment, setting: "stub"})
    assert [error["loc"] for error in refused.value.errors()] == [(setting,)]


@pytest.mark.parametrize("method", ANSWERED_BY)
def test_only_the_real_provider_is_in_the_product(method: str) -> None:
    """Every class that can answer, whatever it is called."""
    module, expected = ANSWERED_BY[method]
    found = {
        name
        for info in pkgutil.iter_modules(module.__path__)
        for name, cls in inspect.getmembers(
            importlib.import_module(f"{module.__name__}.{info.name}"), inspect.isclass
        )
        if cls.__module__.startswith(module.__name__) and callable(getattr(cls, method, None))
    }
    assert found == expected


async def test_with_none_nobody_answers() -> None:
    """The test environment sets all six to `none`."""
    with pytest.raises(AssistantUnavailableError):
        get_planner()
    with pytest.raises(QuestionUnavailableError):
        get_question_provider()
    with pytest.raises(EvaluationUnavailableError):
        await get_transcription_provider().transcribe(audio=b"x" * 9000, mime="audio/ogg")
    with pytest.raises(EvaluationUnavailableError):
        await get_evaluation_provider().evaluate(answers=[])
    with pytest.raises(QuestionAudioUnavailableError):
        await get_speech_provider().speak(text="Tell me about your work.", language="en")
    with pytest.raises(VisionUnavailableError):
        await get_vision_provider().describe(photos=[])
