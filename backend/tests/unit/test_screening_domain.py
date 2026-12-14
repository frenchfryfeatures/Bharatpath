"""`applications.domain.check_screening` and the job's question document.

The server is the authority on every answer: its type, that a choice is
offered, its length, and that a mandatory question is answered.
"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.modules.applications.domain import (
    MAX_LONG_ANSWER_CHARS,
    MAX_SHORT_ANSWER_CHARS,
    AskedQuestion,
    check_screening,
)
from app.modules.jobs.details import (
    JobDetails,
    candidate_screening,
    parse_stored,
    with_new_question_ids,
)

YES_NO = AskedQuestion("q1", "Shifts?", "YES_NO", ("Yes", "No"), mandatory=True)
SINGLE = AskedQuestion("q2", "City?", "SINGLE_CHOICE", ("Pune", "Delhi"), mandatory=False)
MULTI = AskedQuestion(
    "q3",
    "Tools?",
    "MULTIPLE_CHOICE",
    ("Excel", "Tally", "SAP"),
    mandatory=True,
    knockout=True,
    accepted_answers=("SAP",),
)
SHORT = AskedQuestion("q4", "Notice?", "SHORT_ANSWER", (), mandatory=False)
LONG = AskedQuestion("q5", "Project?", "LONG_ANSWER", (), mandatory=False)
NUMBER = AskedQuestion("q6", "Years?", "NUMERIC", (), mandatory=False)
ALL = [YES_NO, SINGLE, MULTI, SHORT, LONG, NUMBER]


def _problems(answers: list[tuple[str, object]]) -> dict[str, str]:
    return check_screening(ALL, answers).problems  # type: ignore[arg-type]


def test_a_complete_valid_form_has_no_problems_and_keeps_every_question() -> None:
    result = check_screening(
        ALL,
        [
            ("q1", "Yes"),
            ("q2", "Pune"),
            ("q3", ["SAP", "Excel"]),
            ("q4", " 30 days "),
            ("q5", "x" * MAX_LONG_ANSWER_CHARS),
            ("q6", "4.5"),
        ],
    )
    assert result.problems == {}
    by_id = {item["question_id"]: item for item in result.items}
    assert by_id["q3"]["answer"] == ["Excel", "SAP"]  # option order, not tap order
    assert by_id["q3"]["meets_knockout"] is True
    assert by_id["q4"]["answer"] == "30 days"
    assert by_id["q1"]["meets_knockout"] is None
    assert [i["question"] for i in result.items] == [q.question for q in ALL]


def test_required_questions_block_and_optional_ones_may_be_skipped() -> None:
    assert _problems([]) == {"q1": "required", "q3": "required"}
    # Blank text and an empty selection are no answer at all.
    assert _problems([("q1", "   "), ("q3", [])]) == {"q1": "required", "q3": "required"}
    result = check_screening(ALL, [("q1", "No"), ("q3", ["Tally"]), ("q2", None)])  # type: ignore[list-item]
    assert result.problems == {}
    assert {i["question_id"]: i["answer"] for i in result.items}["q2"] is None
    assert {i["question_id"]: i["meets_knockout"] for i in result.items}["q3"] is False


@pytest.mark.parametrize(
    ("answer", "problem"),
    [
        (("q1", "Maybe"), "not_an_option"),
        (("q2", "Mumbai"), "not_an_option"),
        (("q2", ["Pune"]), "expects_one"),
        (("q3", "SAP"), "expects_list"),
        (("q3", ["SAP", "Oracle"]), "not_an_option"),
        (("q3", ["SAP", "SAP"]), "not_an_option"),
        (("q4", "x" * (MAX_SHORT_ANSWER_CHARS + 1)), "too_long"),
        (("q5", "x" * (MAX_LONG_ANSWER_CHARS + 1)), "too_long"),
        (("q6", "four"), "not_a_number"),
        (("q6", "nan"), "not_a_number"),
        (("zz", "Yes"), "unknown_question"),
    ],
)
def test_each_wrong_answer_is_named_by_its_question(
    answer: tuple[str, object], problem: str
) -> None:
    base = [("q1", "Yes"), ("q3", ["Excel"])]
    question_id = answer[0]
    base = [a for a in base if a[0] != question_id]
    assert _problems([*base, answer]) == {question_id: problem}


def test_a_question_answered_twice_is_refused() -> None:
    assert _problems([("q1", "Yes"), ("q1", "No"), ("q3", ["SAP"])]) == {"q1": "duplicate_answer"}


def _job(*questions: dict[str, object]) -> JobDetails:
    return JobDetails.model_validate({"screening_questions": list(questions)})


def test_new_questions_get_random_ids_and_sent_ids_are_kept() -> None:
    details = with_new_question_ids(
        _job(
            {"id": "keepme", "question": "Shifts?", "type": "YES_NO"},
            {"question": "Notice period?", "type": "SHORT_ANSWER"},
        )
    )
    first, second = details.screening_questions
    assert first.id == "keepme"
    assert second.id and second.id != "keepme" and not second.id.startswith("legacy")


def test_two_questions_cannot_share_an_id() -> None:
    with pytest.raises(ValidationError):
        _job(
            {"id": "same", "question": "Shifts?", "type": "YES_NO"},
            {"id": "same", "question": "Notice?", "type": "SHORT_ANSWER"},
        )


def test_questions_stored_before_ids_read_with_stable_positional_ids() -> None:
    raw = {"screening_questions": [{"question": "Shifts?", "type": "YES_NO"}]}
    assert parse_stored(raw).screening_questions[0].id == "legacy-1"
    assert candidate_screening(parse_stored(raw)) == candidate_screening(parse_stored(raw))


def test_the_version_follows_what_the_candidate_sees_and_nothing_else() -> None:
    base = {"id": "a", "question": "Tools?", "type": "SINGLE_CHOICE", "options": ["X", "Y"]}
    version = candidate_screening(_job(base)).version
    # Which answer passes a knockout is not on the form.
    knockout = {**base, "knockout": True, "accepted_answers": ["X"]}
    assert candidate_screening(_job(knockout)).version == version
    for change in ({"question": "Which tools?"}, {"options": ["X", "Z"]}, {"mandatory": True}):
        assert candidate_screening(_job({**base, **change})).version != version
    assert candidate_screening(_job()).questions == []


def test_a_long_answer_question_takes_no_options() -> None:
    _job({"question": "Tell us more.", "type": "LONG_ANSWER"})
    with pytest.raises(ValidationError):
        _job({"question": "Tell us more.", "type": "LONG_ANSWER", "options": ["a", "b"]})
