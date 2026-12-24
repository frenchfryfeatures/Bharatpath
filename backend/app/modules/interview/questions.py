"""Who writes the interview questions (2026-09-29), behind one interface.

The client asked for questions drawn from the candidate's CV and onboarding
answers: a first question that opens, then each next one either following up
what they just said or moving to something new -- and never a repeat of a
question from an earlier session, because a second paid rehearsal that asks
the same things is money wasted.

**Every question is written by the model; there are no fixed questions**
(client, 2026-09-29: "only ai and not fixed questions"). A question the model
cannot write is a 503 the app retries, never a stock question in its place.

OpenAI (`openai_questioner.py`) is the only implementation. With
`INTERVIEW_QUESTION_PROVIDER=none` -- tests, CI and work without a key -- no
interview starts and no purchase is spent. **There is no stub** (the user,
2026-12-23); the tests' own writer is in `tests/fake_interview.py`.

What an implementation must satisfy:

  * It is given the CV **with contact details removed** (`domain.redact_contacts`),
    the onboarding answers except the accessibility one, the language to ask
    in, every question the candidate has been asked before, and this session's
    questions with what the candidate said. Nothing else: no score, no band,
    no name.
  * It returns exactly `{"kind", "prompt", "looking_for"}`, which
    `domain.parse_drafted_question` accepts or refuses. A refused draft is
    never repaired: the writer is asked again, told what was refused and why
    (`QuestionContext.refused`).
  * **It never asks about age, marital status, family plans, caste, religion,
    health or disability** -- the same line `bank.py` holds for its own sets.
  * `model_id` pinned exactly and `prompt_version` bumped on any change to the
    instructions; both are stored on every question it writes.
"""

from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Any, Protocol

from fastapi import status

from app.core.errors import AppError
from app.settings import get_settings


class QuestionUnavailableError(AppError):
    """The model could not be reached, wrote nothing usable in
    `MAX_DRAFT_ATTEMPTS` tries, or is not set up. Nothing was written; retry
    the request."""

    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    code = "interview_question_unavailable"
    title = "A question could not be written"


@dataclass(frozen=True, slots=True)
class AskedInThisSession:
    prompt: str
    #: What the candidate said, when it could be transcribed in time.
    transcript: str | None


@dataclass(frozen=True, slots=True)
class QuestionContext:
    """Everything the question writer is shown. Nothing that names or scores
    the person."""

    session_number: int
    index: int
    total: int
    #: The language to ask in, as a BCP 47 code from the account's locale.
    language: str
    #: Contact details already removed. None when there is no confirmed CV.
    resume_text: str | None
    #: `(question, answer)` from the saved work profile and preferences, in words.
    onboarding: tuple[tuple[str, str], ...]
    #: Every question from earlier sessions. Not to be asked again.
    earlier_questions: tuple[str, ...]
    #: This session so far, in order.
    this_session: tuple[AskedInThisSession, ...]
    #: Drafts for this position already refused, with the reason. Empty on
    #: the first attempt.
    refused: tuple[str, ...] = ()


class QuestionProvider(Protocol):
    name: str
    model_id: str
    prompt_version: str

    async def draft(self, *, context: QuestionContext) -> dict[str, Any]: ...


@lru_cache(maxsize=1)
def get_question_provider() -> QuestionProvider:
    """The model, or `QuestionUnavailableError`. Never a stand-in."""
    settings = get_settings()
    if settings.interview_question_provider == "openai":
        # Imported here: `openai_questioner` imports this module.
        from app.modules.interview.openai_questioner import OpenAIQuestionProvider

        return OpenAIQuestionProvider(model_id=settings.interview_question_model_id)
    raise QuestionUnavailableError()
