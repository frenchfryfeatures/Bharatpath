"""An interview in English, Hindi or Hinglish (the user, 2026-12-25).

The student picks one before starting. Questions are written in it, in its own
letters, and read aloud in it. A repeat is judged on what a question means in
English, so changing language never buys the same question twice and never makes
two different questions look alike.
"""

from __future__ import annotations

from typing import Any, get_args

import pytest

from app.modules.interview import openai_questioner
from app.modules.interview.coaching import AnswerCoach, Coaching
from app.modules.interview.domain import (
    INTERVIEW_LANGUAGES,
    KIND_OPENING,
    MAX_DRAFT_ATTEMPTS,
    QuestionAskedBefore,
    QuestionInvalid,
    in_the_wrong_letters,
    parse_drafted_question,
)
from app.modules.interview.questions import QuestionContext, draft_question
from app.modules.interview.sarvam import tts_language
from app.modules.interview.schemas import InterviewLanguage
from tests.fake_interview import FakeQuestionWriter

ENGLISH = "Tell me about the warehouse you ran in Pune."
HINDI = "पुणे में आपने जो गोदाम चलाया, उसके बारे में बताइए।"
HINGLISH = "Pune mein aapne jo warehouse chalaya, uske baare mein bataiye."
LOOKING_FOR = {
    "en": "What you were responsible for, and one thing you changed.",
    "hi": "आप किस काम के लिए ज़िम्मेदार थे, और आपने क्या बदला।",
    "hi-Latn": "Aap kis kaam ke liye zimmedar the, aur aapne kya badla.",
}


def _draft(prompt: str, language: str, in_english: str | None = None) -> dict[str, Any]:
    raw = {"kind": KIND_OPENING, "prompt": prompt, "looking_for": LOOKING_FOR[language]}
    return raw if in_english is None else {**raw, "in_english": in_english}


def _context(language: str) -> QuestionContext:
    return QuestionContext(
        session_number=2,
        index=0,
        total=6,
        language=language,
        resume_text=None,
        onboarding=(),
        earlier_questions=(),
        this_session=(),
    )


def test_a_student_chooses_between_english_hindi_and_hinglish() -> None:
    assert INTERVIEW_LANGUAGES == ("en", "hi", "hi-Latn")
    assert get_args(InterviewLanguage) == INTERVIEW_LANGUAGES


# --- the letters it is written in ---------------------------------------------------
@pytest.mark.parametrize(
    ("language", "prompt"), [("en", ENGLISH), ("hi", HINDI), ("hi-Latn", HINGLISH)]
)
def test_a_question_in_the_wrong_letters_is_asked(language: str, prompt: str) -> None:
    raw = _draft(prompt, language)
    assert parse_drafted_question(raw, index=0, already_asked=(), language=language)


@pytest.mark.parametrize(
    ("language", "prompt"), [("hi", HINGLISH), ("hi-Latn", HINDI), ("en", HINDI), ("bn", ENGLISH)]
)
def test_a_question_in_the_wrong_letters_is_refused(language: str, prompt: str) -> None:
    """A Hindi interview's first question once came in English letters and its
    second in Hindi ones."""
    raw = _draft(prompt, language if language in LOOKING_FOR else "en")
    with pytest.raises(QuestionInvalid, match="letters"):
        parse_drafted_question(raw, index=0, already_asked=(), language=language)


def test_a_hindi_question_may_name_an_english_product() -> None:
    raw = _draft("आपने Excel और PowerPoint से क्या बनाया?", "hi")
    assert parse_drafted_question(raw, index=0, already_asked=(), language="hi")


# --- never the same question twice, whatever the language ------------------------------
def test_a_question_asked_in_english_is_not_asked_again_in_hindi() -> None:
    raw = _draft(HINDI, "hi", "Tell me about the warehouse that you ran in Pune.")
    with pytest.raises(QuestionAskedBefore):
        parse_drafted_question(
            raw, index=0, already_asked=[ENGLISH], asked_in_english=[ENGLISH], language="hi"
        )


def test_two_different_hinglish_questions_are_not_called_a_repeat() -> None:
    """Judged on the Hinglish words, `aapne`, `kaise`, `kiya` and `team` make
    these two one question. In English they share nothing."""
    earlier = "Aapne apni team ke saath kaam kaise kiya jab deadline bahut kam thi?"
    new = "Aapne apni team ke naye members ko machine ka kaam kaise sikhaya?"
    with pytest.raises(QuestionAskedBefore):
        parse_drafted_question(
            _draft(new, "hi-Latn"), index=0, already_asked=[earlier], language="hi-Latn"
        )
    drafted = parse_drafted_question(
        _draft(new, "hi-Latn", "How did you teach the machine to new members of your team?"),
        index=0,
        already_asked=[earlier],
        asked_in_english=["How did you work with your team when the deadline was very tight?"],
        language="hi-Latn",
    )
    assert drafted.in_english == "How did you teach the machine to new members of your team?"


# --- a paid interview is never stopped by it ----------------------------------------
class WrongLetters(FakeQuestionWriter):
    def __init__(self) -> None:
        self.told: list[tuple[str, ...]] = []

    async def draft(self, *, context: QuestionContext) -> dict[str, Any]:
        self.told.append(context.refused)
        return _draft(HINGLISH, "hi")


async def test_a_writer_that_keeps_using_the_wrong_letters_is_told_then_accepted() -> None:
    writer = WrongLetters()
    drafted = await draft_question(writer, context=_context("hi"), already_asked=())
    assert drafted.prompt == HINGLISH
    assert len(writer.told) == MAX_DRAFT_ATTEMPTS
    assert "letters" in writer.told[-1][0]


# --- what the writer is told --------------------------------------------------------
@pytest.mark.parametrize(
    ("language", "words"),
    [("en", "English"), ("hi", "Devanagari"), ("hi-Latn", "Hinglish"), ("bn", "Bengali")],
)
def test_the_writer_is_told_the_language_in_words(language: str, words: str) -> None:
    [line] = [
        one
        for one in openai_questioner.user_text(_context(language)).splitlines()
        if one.startswith("<language>")
    ]
    assert words in line


def test_a_word_half_in_each_alphabet_is_refused() -> None:
    """The writer once wrote "Chakan" with its first letter in Hindi."""
    assert in_the_wrong_letters("चakan में आपने क्या किया?", "hi")
    assert not in_the_wrong_letters("Chakan में WMS और SAP-EWM पर आपने क्या किया?", "hi")


def test_everyday_english_words_are_in_hindi_letters_and_names_need_not_be() -> None:
    """However it was asked, the writer sometimes left "night shift" in English letters."""
    assert in_the_wrong_letters("Chakan में night shift पर आपने क्या बदला?", "hi")
    assert not in_the_wrong_letters("Chakan में नाइट शिफ्ट पर आपने SAP में क्या बदला?", "hi")
    assert not in_the_wrong_letters(HINGLISH, "hi-Latn")


def test_the_writer_is_told_which_words_to_write_again() -> None:
    """Told only that the letters were wrong, it made the same mistake three times."""
    raw = _draft("Chakan में night shift पर आपने क्या बदला?", "hi")
    with pytest.raises(QuestionInvalid, match=r"wrong letters for its language: night, shift$"):
        parse_drafted_question(raw, index=0, already_asked=(), language="hi")


def test_names_keep_the_spelling_of_the_cv() -> None:
    """Respelt in Hindi letters, "Chakan" came back as another place's name."""
    for language in ("hi", "mr", "ta"):
        asked = openai_questioner.user_text(_context(language))
        assert "left as the CV spells them" in asked
        # Told only that, it left "night shift" in English letters too.
        assert "every word in" in asked
    for language in ("en", "hi-Latn"):
        assert "spells them" not in openai_questioner.user_text(_context(language))


def test_hinglish_is_written_in_english_letters() -> None:
    assert "English letters" in openai_questioner.user_text(_context("hi-Latn"))


def test_the_meaning_in_english_is_asked_for_only_when_it_is_needed() -> None:
    def fields(language: str) -> set[str]:
        return set(openai_questioner.response_schema(_context(language))["properties"])

    assert "in_english" not in fields("en")
    assert "in_english" in fields("hi") and "in_english" in fields("hi-Latn")


def test_hinglish_is_spoken_as_hindi() -> None:
    assert tts_language("hi-Latn") == "hi-IN"


# --- the student's own words, quoted back ---------------------------------------------
@pytest.mark.parametrize(
    "quoted",
    [
        "I ran the night shift",
        '"I ran the night shift"',
        "“I ran the night shift”",
        "‘I ran the night shift…’",  # noqa: RUF001
    ],
)
def test_a_quote_survives_the_quotation_marks_around_it(quoted: str) -> None:
    """The page adds its own. Until 2026-12-25 every quote that came with marks
    was dropped as inexact, in English too."""
    assert _evidence(quoted, "Yes. I ran the night shift for two years.") == "I ran the night shift"


def test_a_quote_in_hindi_survives_too() -> None:
    heard = "मैं रात की शिफ्ट चलाता था, दो साल तक।"
    assert _evidence("“मैं रात की शिफ्ट चलाता था”", heard) == "मैं रात की शिफ्ट चलाता था"


@pytest.mark.parametrize("quoted", ["I managed the night shift", '""', "“ ”"])
def test_words_the_student_did_not_say_are_still_dropped(quoted: str) -> None:
    assert _evidence(quoted, "Yes. I ran the night shift for two years.") is None


def _evidence(quoted: str, heard: str) -> str | None:
    answer = AnswerCoach.model_construct(question_code="S1Q1", evidence=quoted)
    insight = {"observation": "Clear.", "question_codes": ["S1Q1"]}
    coaching = Coaching.model_construct(
        dimensions=Coaching.model_fields["dimensions"].annotation(  # type: ignore[misc]
            STRUCTURE=insight,
            SPECIFICITY=insight,
            OWNERSHIP=insight,
            RELEVANCE=insight,
            CLARITY=insight,
        ),
        strengths=[],
        priorities=[],
        answers=[answer],
    )
    coaching.verify({"S1Q1": heard})
    return answer.evidence
