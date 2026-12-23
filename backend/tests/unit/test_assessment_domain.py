"""Assessments: the definition, the grading and the attempt gate (2026-12-21).

All pure. A pass can move a score by up to 30 (through the course completion),
so grading is exact: integer marks, `Decimal` numbers, no float, no model.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import fields
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError

from app.modules.courses.assessment_domain import (
    MAX_QUESTIONS,
    AnswerInvalid,
    AssessmentDefinition,
    LearnerQuestion,
    MultiQuestion,
    NumberQuestion,
    Option,
    SingleQuestion,
    assessments_enabled_from_config,
    attempt_gate,
    grade,
    is_unlocked,
    learner_questions,
    parse_number,
    publish_issues,
    question_marks,
    review,
    review_allowed,
)

T0 = datetime(2026, 12, 21, 9, 0, tzinfo=UTC)


def _options(*keys: str) -> list[Option]:
    return [Option(key=k, text=f"Option {k}") for k in keys]


def _single(key: str = "q1", correct: str = "a", marks: int | None = None) -> SingleQuestion:
    return SingleQuestion(
        type="SINGLE",
        key=key,
        prompt="Pick one",
        options=_options("a", "b", "c"),
        correct=correct,
        marks=marks,
        reason="Because a is right.",
    )


def _multi(
    key: str = "q2", correct: list[str] | None = None, marks: int | None = None
) -> MultiQuestion:
    return MultiQuestion(
        type="MULTI",
        key=key,
        prompt="Pick all that apply",
        options=_options("a", "b", "c", "d"),
        correct=["a", "c"] if correct is None else correct,
        marks=marks,
    )


def _number(
    key: str = "q3",
    value: str = "10",
    tolerance: str = "0",
    kind: str = "ABSOLUTE",
    marks: int | None = None,
) -> NumberQuestion:
    return NumberQuestion.model_validate(
        {
            "type": "NUMBER",
            "key": key,
            "prompt": "How many?",
            "value": value,
            "tolerance": tolerance,
            "tolerance_kind": kind,
            "unit": "kg",
            "marks": marks,
        }
    )


def _defn(*questions: Any, mode: str = "AUTOMATIC") -> AssessmentDefinition:
    return AssessmentDefinition.model_validate(
        {"marks_mode": mode, "questions": [q.model_dump(mode="json") for q in questions]}
    )


# --- grading ---------------------------------------------------------------
def test_single_right_and_wrong() -> None:
    defn = _defn(_single())
    assert grade(defn, {"q1": "a"}, pass_percent=70).passed
    result = grade(defn, {"q1": "b"}, pass_percent=70)
    assert not result.passed
    assert result.marks_awarded == 0


def test_multi_needs_the_exact_set() -> None:
    defn = _defn(_multi())
    assert grade(defn, {"q2": ["c", "a"]}, pass_percent=100).passed
    assert not grade(defn, {"q2": ["a"]}, pass_percent=1).passed  # subset
    assert not grade(defn, {"q2": ["a", "c", "d"]}, pass_percent=1).passed  # superset


def test_number_tolerance_is_inclusive_at_the_boundary() -> None:
    defn = _defn(_number(value="10", tolerance="0.5"))
    assert grade(defn, {"q3": "10.5"}, pass_percent=100).passed
    assert grade(defn, {"q3": "9.5"}, pass_percent=100).passed
    assert not grade(defn, {"q3": "10.51"}, pass_percent=1).passed


def test_number_percent_tolerance() -> None:
    defn = _defn(_number(value="200", tolerance="10", kind="PERCENT"))
    assert grade(defn, {"q3": "180"}, pass_percent=100).passed
    assert grade(defn, {"q3": "220"}, pass_percent=100).passed
    assert not grade(defn, {"q3": "179"}, pass_percent=1).passed


def test_a_number_is_compared_as_a_decimal_never_a_float() -> None:
    # 0.1 + 0.2 style drift cannot creep in: 0.3 is exactly 0.3.
    defn = _defn(_number(value="0.3", tolerance="0"))
    assert grade(defn, {"q3": "0.30"}, pass_percent=100).passed
    assert grade(defn, {"q3": "1,000"}, pass_percent=1).passed is False


def test_unanswered_is_wrong_not_an_error() -> None:
    defn = _defn(_single(), _multi())
    result = grade(defn, {"q1": "a"}, pass_percent=70)
    assert result.marks_awarded == 1
    assert result.marks_total == 2
    assert [r.correct for r in result.per_question] == [True, False]
    assert grade(defn, {}, pass_percent=70).marks_awarded == 0
    assert grade(defn, {"q1": None, "q2": None}, pass_percent=70).marks_awarded == 0


# --- marks -----------------------------------------------------------------
def test_automatic_marks_are_one_each_whatever_was_typed() -> None:
    defn = _defn(_single(marks=40), _multi(marks=7), _number(marks=99))
    assert question_marks(defn) == {"q1": 1, "q2": 1, "q3": 1}


def test_manual_marks_are_used() -> None:
    defn = _defn(_single(marks=5), _multi(marks=15), mode="MANUAL")
    assert question_marks(defn) == {"q1": 5, "q2": 15}
    result = grade(defn, {"q1": "a"}, pass_percent=20)
    assert (result.marks_awarded, result.marks_total, result.percent) == (5, 20, 25)
    assert result.passed  # 5 * 100 >= 20 * 20


def test_pass_threshold_is_integer_arithmetic() -> None:
    defn = _defn(_single("q1"), _single("q2"), _single("q3"))
    answers = {"q1": "a", "q2": "a", "q3": "b"}  # 2 of 3
    assert grade(defn, answers, pass_percent=66).passed
    assert not grade(defn, answers, pass_percent=67).passed
    assert grade(defn, answers, pass_percent=66).percent == 66  # rounds down


def test_nothing_to_grade_never_passes() -> None:
    result = grade(_defn(), {}, pass_percent=1)
    assert not result.passed
    assert result.percent == 0


# --- parse_number ----------------------------------------------------------
@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("1,000", Decimal(1000)),
        ("1,00,000", Decimal(100000)),  # Indian grouping
        (" 12.5 ", Decimal("12.5")),
        ("-3", Decimal(-3)),
        ("+4.", Decimal(4)),
        (".5", Decimal("0.5")),
        ("0", Decimal(0)),
        (12, Decimal(12)),
        (12.5, Decimal("12.5")),
    ],
)
def test_parse_number_accepts_what_a_person_types(raw: object, expected: Decimal) -> None:
    assert parse_number(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        "१०००",  # Devanagari digits
        "1e3",
        "NaN",
        "nan",
        "Infinity",
        "-inf",
        "",
        "   ",
        "12.5 kg",
        "1,,000",
        ",5",
        "5,",
        "1.2.3",
        "9" * 41,
        True,
        False,
        None,
        float("nan"),
        float("inf"),
        ["1"],
    ],
)
def test_parse_number_refuses_everything_else(raw: object) -> None:
    assert parse_number(raw) is None


# --- answers that are invalid, not merely wrong -----------------------------
@pytest.mark.parametrize(
    ("answers", "reason"),
    [
        ({"nope": "a"}, "unknown_question"),
        ({"q1": "z"}, "unknown_option"),
        ({"q1": ""}, "unknown_option"),
        ({"q1": ["a"]}, "wrong_shape"),
        ({"q2": "a"}, "wrong_shape"),
        ({"q2": ["a", "a"]}, "duplicate_option"),
        ({"q2": ["a", "z"]}, "unknown_option"),
        ({"q2": [1]}, "wrong_shape"),
        ({"q3": "abc"}, "not_a_number"),
        ({"q3": ""}, "not_a_number"),
        ({"q3": "1e3"}, "not_a_number"),
        ({"q3": True}, "not_a_number"),
    ],
)
def test_an_invalid_answer_raises_with_its_reason(answers: dict[str, object], reason: str) -> None:
    defn = _defn(_single(), _multi(), _number())
    with pytest.raises(AnswerInvalid) as caught:
        grade(defn, answers, pass_percent=70)
    assert caught.value.reason == reason


def test_an_invalid_answer_names_its_question() -> None:
    """Two number boxes on a screen: the learner is told which one to fix."""
    defn = _defn(_single(), _multi(), _number())
    with pytest.raises(AnswerInvalid) as caught:
        grade(defn, {"q1": "a", "q3": "12 km"}, pass_percent=70)
    assert (caught.value.reason, caught.value.question_key) == ("not_a_number", "q3")


def test_a_question_that_does_not_exist_is_not_named_back() -> None:
    with pytest.raises(AnswerInvalid) as caught:
        grade(_defn(_single()), {"nope": "a"}, pass_percent=70)
    assert caught.value.question_key is None


def test_one_bad_key_spoils_the_whole_submit() -> None:
    defn = _defn(_single(), _multi())
    with pytest.raises(AnswerInvalid):
        grade(defn, {"q1": "a", "q2": ["zzz"]}, pass_percent=70)


# --- the definition and its publish check ----------------------------------
def test_a_good_definition_has_no_issues() -> None:
    assert publish_issues(_defn(_single(), _multi(), _number())) == []


def _issue_cases() -> dict[str, Callable[[], AssessmentDefinition]]:
    def dup_option() -> AssessmentDefinition:
        question = _single().model_dump(mode="json")
        question["options"] = [{"key": "a", "text": "A"}, {"key": "a", "text": "A again"}]
        return AssessmentDefinition.model_validate(
            {"marks_mode": "AUTOMATIC", "questions": [question]}
        )

    def one_option() -> AssessmentDefinition:
        question = _single().model_dump(mode="json")
        question["options"] = [{"key": "a", "text": "A"}]
        return AssessmentDefinition.model_validate(
            {"marks_mode": "AUTOMATIC", "questions": [question]}
        )

    def blank_prompt() -> AssessmentDefinition:
        question = _single().model_dump(mode="json")
        question["prompt"] = "  "
        return AssessmentDefinition.model_validate(
            {"marks_mode": "AUTOMATIC", "questions": [question]}
        )

    def blank_option() -> AssessmentDefinition:
        question = _single().model_dump(mode="json")
        question["options"][0]["text"] = ""
        return AssessmentDefinition.model_validate(
            {"marks_mode": "AUTOMATIC", "questions": [question]}
        )

    return {
        "no_questions": lambda: _defn(),
        "too_many_questions": lambda: _defn(*[_single(f"q{i}") for i in range(MAX_QUESTIONS + 1)]),
        "duplicate_question_key": lambda: _defn(_single("q1"), _single("q1")),
        "duplicate_option_key": dup_option,
        "question_needs_two_options": one_option,
        "no_correct_answer": lambda: _defn(_single(correct="")),
        "correct_not_an_option": lambda: _defn(_single(correct="zzz")),
        "manual_marks_missing": lambda: _defn(_single(marks=None), mode="MANUAL"),
        "marks_out_of_range": lambda: _defn(_single(marks=101), mode="MANUAL"),
        "number_tolerance_negative": lambda: _defn(_number(tolerance="-1")),
        "text_missing": blank_prompt,
    } | {"text_missing_option": blank_option}


@pytest.mark.parametrize("name", sorted(_issue_cases()))
def test_each_publish_issue_is_found(name: str) -> None:
    expected = "text_missing" if name == "text_missing_option" else name
    assert expected in publish_issues(_issue_cases()[name]())


def test_a_multi_with_no_correct_option_is_flagged() -> None:
    assert "no_correct_answer" in publish_issues(_defn(_multi(correct=[])))
    assert "correct_not_an_option" in publish_issues(_defn(_multi(correct=["a", "zzz"])))


def test_marks_are_ignored_in_automatic_mode() -> None:
    # Typed marks stay on the question (switching back to MANUAL restores them),
    # and they cannot block a publish while the assessment is AUTOMATIC.
    assert publish_issues(_defn(_single(marks=500), _multi(marks=None))) == []


def test_marks_of_zero_and_100_in_manual_mode() -> None:
    assert "marks_out_of_range" in publish_issues(_defn(_single(marks=0), mode="MANUAL"))
    assert publish_issues(_defn(_single(marks=100), mode="MANUAL")) == []
    assert publish_issues(_defn(_single(marks=1), mode="MANUAL")) == []


def test_each_issue_is_reported_once() -> None:
    issues = publish_issues(
        _defn(_single(correct=""), _single("q2", correct=""), _single("q3", correct=""))
    )
    assert issues.count("no_correct_answer") == 1


def test_the_definition_refuses_unknown_fields_and_types() -> None:
    with pytest.raises(ValidationError):
        AssessmentDefinition.model_validate(
            {"marks_mode": "AUTOMATIC", "questions": [], "extra": 1}
        )
    with pytest.raises(ValidationError):
        AssessmentDefinition.model_validate(
            {
                "marks_mode": "AUTOMATIC",
                "questions": [{"type": "SHORT_TEXT", "key": "q1", "prompt": "x"}],
            }
        )
    with pytest.raises(ValidationError):
        AssessmentDefinition.model_validate({"marks_mode": "SOMETIMES", "questions": []})


def test_staff_cannot_store_nan_or_infinity_as_a_value() -> None:
    for bad in ("NaN", "Infinity", "-Infinity"):
        with pytest.raises(ValidationError):
            _number(value=bad)


def test_the_definition_round_trips_through_json_with_numbers_as_text() -> None:
    defn = _defn(_single(), _multi(), _number(value="12.50", tolerance="0.25"))
    stored = defn.model_dump(mode="json")
    assert stored["questions"][2]["value"] == "12.50"
    assert AssessmentDefinition.model_validate(stored) == defn


def test_text_lengths_are_bounded() -> None:
    with pytest.raises(ValidationError):
        SingleQuestion(
            type="SINGLE", key="q1", prompt="x" * 5000, options=_options("a", "b"), correct="a"
        )


# --- what a learner is shown -----------------------------------------------
def test_the_learner_view_has_no_answer_in_it() -> None:
    assert {f.name for f in fields(LearnerQuestion)} == {
        "key",
        "type",
        "prompt",
        "options",
        "unit",
        "marks",
    }


def test_learner_questions_carry_options_unit_and_marks_only() -> None:
    defn = _defn(_single(marks=3), _number(), mode="MANUAL")
    views = learner_questions(defn)
    assert views[0].options == (("a", "Option a"), ("b", "Option b"), ("c", "Option c"))
    assert views[0].marks == 3
    assert views[1].options == ()
    assert views[1].unit == "kg"
    assert views[1].type == "NUMBER"


# --- review ----------------------------------------------------------------
def test_review_gives_the_answer_and_the_reason() -> None:
    defn = _defn(_single(), _multi(), _number(value="10", tolerance="0"))
    result = grade(defn, {"q1": "b", "q2": ["a", "c"]}, pass_percent=70)
    shown = review(defn, result)
    assert [(r.question_key, r.correct) for r in shown] == [
        ("q1", False),
        ("q2", True),
        ("q3", False),
    ]
    assert shown[0].correct_answer == "a"
    assert shown[0].reason == "Because a is right."
    assert shown[1].correct_answer == ["a", "c"]
    assert shown[1].reason is None
    assert shown[2].correct_answer == "10"


def test_a_blank_reason_is_not_shown() -> None:
    question = _single()
    question.reason = "   "
    defn = _defn(question)
    shown = review(defn, grade(defn, {"q1": "a"}, pass_percent=70))
    assert shown[0].reason is None


def test_review_policy_default_hides_until_a_pass_or_the_last_attempt() -> None:
    assert not review_allowed("AFTER_PASS_OR_EXHAUSTED", passed=False, exhausted=False)
    assert review_allowed("AFTER_PASS_OR_EXHAUSTED", passed=True, exhausted=False)
    assert review_allowed("AFTER_PASS_OR_EXHAUSTED", passed=False, exhausted=True)


def test_review_policy_every_attempt_and_never() -> None:
    assert review_allowed("AFTER_EVERY_ATTEMPT", passed=False, exhausted=False)
    assert not review_allowed("NEVER", passed=True, exhausted=True)


# --- the attempt gate ------------------------------------------------------
def _gate(fails: list[datetime], resets: list[datetime] | None = None, now: datetime = T0) -> Any:
    return attempt_gate(
        failed_submissions=fails,
        resets=resets or [],
        max_attempts=3,
        cooldown_hours=24,
        now=now,
    )


def test_a_fresh_learner_has_every_attempt() -> None:
    gate = _gate([])
    assert (gate.state, gate.attempts_left, gate.available_at) == ("AVAILABLE", 3, None)


def test_two_fails_leave_one_attempt() -> None:
    gate = _gate([T0, T0 + timedelta(hours=1)], now=T0 + timedelta(hours=2))
    assert (gate.state, gate.attempts_left) == ("AVAILABLE", 1)


def test_three_fails_start_the_cooldown() -> None:
    fails = [T0, T0 + timedelta(hours=1), T0 + timedelta(hours=2)]
    gate = _gate(fails, now=T0 + timedelta(hours=3))
    assert gate.state == "COOLDOWN"
    assert gate.attempts_left == 0
    assert gate.available_at == fails[-1] + timedelta(hours=24)


def test_after_the_cooldown_a_fresh_round_opens() -> None:
    fails = [T0, T0 + timedelta(hours=1), T0 + timedelta(hours=2)]
    exactly = fails[-1] + timedelta(hours=24)
    assert _gate(fails, now=exactly - timedelta(seconds=1)).state == "COOLDOWN"
    gate = _gate(fails, now=exactly)
    assert (gate.state, gate.attempts_left, gate.available_at) == ("AVAILABLE", 3, None)


def test_a_reset_after_the_third_fail_opens_a_fresh_round() -> None:
    fails = [T0, T0 + timedelta(hours=1), T0 + timedelta(hours=2)]
    gate = _gate(fails, resets=[T0 + timedelta(hours=3)], now=T0 + timedelta(hours=4))
    assert (gate.state, gate.attempts_left) == ("AVAILABLE", 3)


def test_resets_and_fails_are_compared_by_time_not_count() -> None:
    fails = [T0, T0 + timedelta(hours=1)]
    # A reset between the two fails forgets only the first.
    gate = _gate(fails, resets=[T0 + timedelta(minutes=30)], now=T0 + timedelta(hours=2))
    assert gate.attempts_left == 2
    # A reset before everything forgets nothing.
    gate = _gate(fails, resets=[T0 - timedelta(days=1)], now=T0 + timedelta(hours=2))
    assert gate.attempts_left == 1


def test_a_second_round_counts_from_the_fresh_start() -> None:
    first = [T0, T0 + timedelta(hours=1), T0 + timedelta(hours=2)]
    next_day = T0 + timedelta(days=2)
    fails = [*first, next_day]
    gate = _gate(fails, now=next_day + timedelta(minutes=1))
    assert (gate.state, gate.attempts_left) == ("AVAILABLE", 2)


def test_unsorted_fails_are_read_in_time_order() -> None:
    fails = [T0 + timedelta(hours=2), T0, T0 + timedelta(hours=1)]
    gate = _gate(fails, now=T0 + timedelta(hours=3))
    assert gate.state == "COOLDOWN"
    assert gate.available_at == T0 + timedelta(hours=26)


def test_a_zero_hour_cooldown_never_waits() -> None:
    fails = [T0, T0 + timedelta(hours=1), T0 + timedelta(hours=2)]
    gate = attempt_gate(
        failed_submissions=fails,
        resets=[],
        max_attempts=3,
        cooldown_hours=0,
        now=T0 + timedelta(hours=2),
    )
    assert (gate.state, gate.attempts_left) == ("AVAILABLE", 3)


# --- the kill-switch document ----------------------------------------------
def test_the_switch_reads_a_boolean() -> None:
    assert assessments_enabled_from_config({"enabled": True}) is True
    assert assessments_enabled_from_config({"enabled": False}) is False


@pytest.mark.parametrize("value", [{"enabled": 1}, {}, {"enabled": True, "x": 1}, "yes", None, []])
def test_the_switch_is_strict(value: object) -> None:
    with pytest.raises(ValueError):
        assessments_enabled_from_config(value)


# ---------------------------------------------------------------------------
# When a learner may take it
# ---------------------------------------------------------------------------
def _course_of_videos() -> tuple[list[tuple[UUID, UUID]], UUID, UUID]:
    """Module 1 holds videos A and B; module 2 holds C."""
    m1, m2 = uuid4(), uuid4()
    return [(uuid4(), m1), (uuid4(), m1), (uuid4(), m2)], m1, m2


def test_a_lesson_assessment_opens_when_that_video_is_watched() -> None:
    lessons, _, _ = _course_of_videos()
    a, b, _c = (lesson for lesson, _ in lessons)
    kwargs: dict[str, Any] = {"lesson_id": a, "module_id": None, "published_lessons": lessons}
    assert not is_unlocked("LESSON", watched=set(), **kwargs)
    assert not is_unlocked("LESSON", watched={b}, **kwargs), "another video is no help"
    assert is_unlocked("LESSON", watched={a}, **kwargs)


def test_a_module_assessment_needs_every_published_video_in_that_module() -> None:
    lessons, m1, _ = _course_of_videos()
    a, b, c = (lesson for lesson, _ in lessons)
    kwargs: dict[str, Any] = {"lesson_id": None, "module_id": m1, "published_lessons": lessons}
    assert not is_unlocked("MODULE", watched={a}, **kwargs)
    assert not is_unlocked("MODULE", watched={a, c}, **kwargs)
    assert is_unlocked("MODULE", watched={a, b}, **kwargs), "the other module does not matter"


def test_a_course_assessment_needs_every_published_video() -> None:
    lessons, _, _ = _course_of_videos()
    a, b, c = (lesson for lesson, _ in lessons)
    kwargs: dict[str, Any] = {"lesson_id": None, "module_id": None, "published_lessons": lessons}
    assert not is_unlocked("COURSE", watched={a, b}, **kwargs)
    assert is_unlocked("COURSE", watched={a, b, c}, **kwargs)


def test_a_video_that_is_not_published_is_not_asked_for() -> None:
    """Switched off or still uploading, a video cannot be watched, so it cannot
    hold an assessment shut. The database guard reads the same predicate."""
    lessons, m1, _ = _course_of_videos()
    only = lessons[:1]
    assert is_unlocked(
        "MODULE", lesson_id=None, module_id=m1, published_lessons=only, watched={only[0][0]}
    )


def test_a_lesson_assessment_names_its_video_even_when_it_is_not_published() -> None:
    """The video it follows is asked for by name: a learner who never watched it
    cannot have earned the right to be asked about it."""
    lessons, _, _ = _course_of_videos()
    gone = uuid4()
    assert not is_unlocked(
        "LESSON", lesson_id=gone, module_id=None, published_lessons=lessons, watched=set()
    )


def test_an_unknown_anchor_is_never_unlocked() -> None:
    lessons, _, _ = _course_of_videos()
    assert not is_unlocked(
        "CHAPTER",
        lesson_id=None,
        module_id=None,
        published_lessons=lessons,
        watched={lessons[0][0]},
    )


def test_a_character_postgres_cannot_store_never_survives_into_a_definition() -> None:
    """The document goes into JSONB, where `\\x00` is a 500. `ApiSchema` cleans
    the strings of its own fields but does not walk into a plain nested model,
    so the definition cleans its own."""
    defn = AssessmentDefinition.model_validate(
        {
            "marks_mode": "AUTOMATIC",
            "questions": [
                {
                    "key": "q1",
                    "type": "SINGLE",
                    "prompt": "Pick\x00 one\x07",
                    "options": [{"key": "a", "text": "Le\x00ft"}, {"key": "b", "text": "Right"}],
                    "correct": "b",
                    "reason": "Be\x00cause",
                },
                {"key": "q2", "type": "NUMBER", "prompt": "Count", "value": "1", "unit": "k\x00g"},
            ],
        }
    )
    stored = defn.model_dump_json()
    assert "\\u0000" not in stored and "\\u0007" not in stored
    assert defn.questions[0].prompt == "Pick one"
    assert defn.questions[0].reason == "Because"
    assert defn.questions[1].unit == "kg"
    # Tab and newline are layout, and stay.
    kept = AssessmentDefinition.model_validate(
        {
            "marks_mode": "AUTOMATIC",
            "questions": [
                {
                    "key": "q1",
                    "type": "NUMBER",
                    "prompt": "Line one\n\tline two",
                    "value": "1",
                }
            ],
        }
    )
    assert kept.questions[0].prompt == "Line one\n\tline two"
