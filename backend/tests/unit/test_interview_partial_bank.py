import asyncio
from types import SimpleNamespace

from app.modules.interview import service
from app.modules.interview.bank import SET_TWO
from app.modules.interview.domain import ADAPTIVE_SET_CODE, SOURCE_BANK, SOURCE_MODEL


def test_partial_bank_exposes_all_six_questions_without_changing_saved_wording(monkeypatch):
    saved = [
        SimpleNamespace(
            question_index=i,
            code=q.code,
            key=q.key,
            prompt="Saved wording" if i == 0 else q.prompt,
            looking_for=q.looking_for,
            prompt_in_english=None,
            source=SOURCE_BANK,
        )
        for i, q in enumerate(SET_TWO.questions[:2])
    ]

    async def questions_for(*args, **kwargs):
        return saved

    monkeypatch.setattr(service.repository, "questions_for", questions_for)
    row = SimpleNamespace(id="fixture", question_set_code=SET_TWO.code, session_number=2)
    result = asyncio.run(service._questions_of(None, row))
    assert len(result.questions) == 6
    assert result.questions[0].prompt == "Saved wording"
    assert result.questions[2:] == SET_TWO.questions[2:]
    assert not any(q.audio_offered for q in result.questions)


def test_adaptive_session_does_not_receive_fixed_bank_questions(monkeypatch):
    q = SET_TWO.questions[0]

    async def questions_for(*args, **kwargs):
        return [
            SimpleNamespace(
                question_index=0,
                code=q.code,
                key=None,
                prompt=q.prompt,
                looking_for=q.looking_for,
                prompt_in_english=None,
                source=SOURCE_BANK,
            ),
            SimpleNamespace(
                question_index=1,
                code="generated",
                key=None,
                prompt="What would you do next?",
                looking_for="A clear next step",
                prompt_in_english=None,
                source=SOURCE_MODEL,
            ),
        ]

    monkeypatch.setattr(service.repository, "questions_for", questions_for)
    row = SimpleNamespace(id="adaptive", question_set_code=ADAPTIVE_SET_CODE, session_number=2)
    result = asyncio.run(service._questions_of(None, row))
    assert [question.audio_offered for question in result.questions] == [False, True]
