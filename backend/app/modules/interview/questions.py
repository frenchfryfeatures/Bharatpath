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

from collections.abc import Sequence
from dataclasses import dataclass, replace
from functools import lru_cache
from typing import Any, Protocol

from fastapi import status

from app.core.errors import AppError
from app.core.logging import get_logger
from app.modules.interview.domain import (
    MAX_DRAFT_ATTEMPTS,
    DraftedQuestion,
    QuestionBelowPar,
    QuestionInvalid,
    parse_drafted_question,
)
from app.settings import get_settings

logger = get_logger(__name__)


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
class JobForInterview:
    """The job an employer is interviewing for (2026-12-24). The writer sees
    what a candidate can read on the job's own page, and never the company's
    name, a salary or a score threshold."""

    title: str
    description: str
    responsibilities: tuple[str, ...]
    requirements: tuple[str, ...]
    #: Questions the employer suggested without making them Priority.
    ideas: tuple[str, ...]


@dataclass(frozen=True, slots=True)
class QuestionContext:
    """Everything the question writer is shown. Nothing that names or scores
    the person."""

    session_number: int
    index: int
    total: int
    #: The language to ask in, as a BCP 47 code: the student's choice, or an
    #: employer's for their job.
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
    #: An employer's interview for one job. None in a practice interview.
    job: JobForInterview | None = None


class QuestionProvider(Protocol):
    name: str
    model_id: str
    prompt_version: str

    async def draft(self, *, context: QuestionContext) -> dict[str, Any]: ...


async def draft_question(
    provider: QuestionProvider,
    *,
    context: QuestionContext,
    already_asked: Sequence[str],
    asked_in_english: Sequence[str] | None = None,
) -> DraftedQuestion:
    """One usable question, or `QuestionUnavailableError`.

    A draft that may not be asked -- a repeat of anything in `already_asked`, in
    the same words or in others, the wrong letters for its language, a kind this
    position cannot have, text out of bounds -- is refused and the model is
    asked again, told what was refused and why, up to `MAX_DRAFT_ATTEMPTS`.
    **There is no fixed question to fall back to** (client, 2026-09-29).
    """
    refused: list[str] = []
    usable: list[DraftedQuestion] = []
    for attempt in range(1, MAX_DRAFT_ATTEMPTS + 1):
        try:
            raw = await provider.draft(context=replace(context, refused=tuple(refused)))
        except QuestionUnavailableError:
            logger.warning("interview_question_unavailable", index=context.index, attempt=attempt)
            continue
        try:
            return parse_drafted_question(
                raw,
                index=context.index,
                already_asked=already_asked,
                asked_in_english=asked_in_english,
                language=context.language,
            )
        except QuestionInvalid as exc:
            logger.warning("interview_question_refused", index=context.index, attempt=attempt)
            prompt = raw.get("prompt") if isinstance(raw, dict) else None
            refused.append(f"{prompt!s} -- refused: {exc}")
            if isinstance(exc, QuestionBelowPar):
                usable.append(exc.drafted)
    if usable:
        # A short CV, many interviews: the writer has tried to move on three
        # times. New words on old ground, or the right question in the wrong
        # letters, beat stopping a paid interview; the same words never get
        # this far.
        logger.warning("interview_question_below_par", index=context.index)
        return usable[-1]
    raise QuestionUnavailableError()


@lru_cache(maxsize=1)
def get_employer_question_provider() -> QuestionProvider:
    """The same writer, told it is interviewing for an employer's job."""
    settings = get_settings()
    if settings.interview_question_provider == "openai":
        from app.modules.interview.openai_questioner import OpenAIEmployerQuestionProvider

        return OpenAIEmployerQuestionProvider(model_id=settings.interview_question_model_id)
    raise QuestionUnavailableError()


@lru_cache(maxsize=1)
def get_question_provider() -> QuestionProvider:
    """The model, or `QuestionUnavailableError`. Never a stand-in."""
    settings = get_settings()
    if settings.interview_question_provider == "openai":
        # Imported here: `openai_questioner` imports this module.
        from app.modules.interview.openai_questioner import OpenAIQuestionProvider

        return OpenAIQuestionProvider(model_id=settings.interview_question_model_id)
    raise QuestionUnavailableError()
