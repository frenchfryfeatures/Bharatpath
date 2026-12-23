"""courses - assessments, pure domain logic (2026-12-21)

The definition of an assessment, how an answer is validated and graded, what a
learner may be shown, and when they may try again.

No I/O. No database, no HTTP, no clock (`now` is passed in), no randomness.

**Why this is exact, not approximate.** A pass can complete a course, and a
completion moves a real consumer's score by up to 30 points
(`courses/domain.py`). So marks are integers, a number is a `Decimal` end to
end (never a float), and a pass is decided by integer arithmetic
(`marks_awarded * 100 >= pass_percent * marks_total`), not by a rounded
percentage. There is no model in the loop: nobody can aim at a target by
writing instructions into an answer.

**An answer that is not an answer is refused, not marked wrong.** An unknown
question, an option that does not exist, a number that is not one: the client
is broken or hostile, and silently grading it as wrong would charge the
learner an attempt for our bug. `AnswerInvalid` becomes a 422 in the service.

**No answer leaves this module except through `review`**, and `review` is only
called once the policy allows it. `LearnerQuestion` has no field that could
hold one; a test holds its field list.

Question types are classes: a new one (a short text with keywords, say) is one
more class and one more member of `Question`, and no schema change, because the
definition is one JSONB document.
"""

from __future__ import annotations

import math
import re
from collections.abc import Collection, Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal, localcontext
from typing import Annotated, Final, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.core.schemas import strip_control_characters
from app.modules.courses.domain import MarksMode

ReviewPolicy = Literal["NEVER", "AFTER_PASS_OR_EXHAUSTED", "AFTER_EVERY_ATTEMPT"]

#: Most questions one assessment may carry. A published one past this is refused.
MAX_QUESTIONS: Final = 50
#: Most options on a SINGLE or MULTI question.
MAX_OPTIONS: Final = 10
MAX_PROMPT_CHARS: Final = 2000
MAX_OPTION_CHARS: Final = 500
MAX_REASON_CHARS: Final = 1000
MAX_UNIT_CHARS: Final = 20
#: Marks a question may carry in MANUAL mode.
MIN_MANUAL_MARKS: Final = 1
MAX_MANUAL_MARKS: Final = 100
#: Longest number a learner may type (and most digits it may hold).
MAX_NUMBER_CHARS: Final = 40

#: A key is a short token the client sends back. Staff choose them; no spaces,
#: nothing that needs escaping anywhere it is later used.
_KEY_PATTERN: Final = r"^[A-Za-z0-9_-]{1,40}$"


class AnswerInvalid(ValueError):
    """The answer document is malformed, as opposed to wrong.

    `reason` is a code (never a sentence): unknown_question, unknown_option,
    duplicate_option, wrong_shape, not_a_number. `question_key` says which
    question to fix; None when the answer was to a question that does not exist.
    """

    def __init__(self, reason: str, question_key: str | None = None) -> None:
        super().__init__(reason)
        self.reason = reason
        self.question_key = question_key


# ---------------------------------------------------------------------------
# Numbers
# ---------------------------------------------------------------------------
# A learner types a number into a box. What they may type is narrower than what
# `Decimal()` accepts on purpose: `1e3`, `NaN`, `Infinity`, `١٢٣` (any script's
# digits) and an unmatched comma are all things `Decimal` or `float` would take
# and none of them is an answer a person meant.
_DECIMAL_NUMBER: Final = re.compile(
    r"[+-]?"
    r"(?:[0-9]{1,3}(?:,[0-9]{3})+"  # 1,000,000
    r"|[0-9]{1,2}(?:,[0-9]{2})+,[0-9]{3}"  # 1,00,000 (Indian grouping)
    r"|[0-9]+)?"
    r"(?:\.[0-9]*)?"
)


def parse_number(raw: object) -> Decimal | None:
    """The number a learner meant, or None.

    Accepts plain digits with an optional sign and fraction, western or Indian
    digit grouping (`1,000`, `1,00,000`), and surrounding spaces. A grouping
    comma that is not unambiguously one (`1,50` might be 1.50) is refused, as
    are exponents, `NaN`, `Infinity`, other scripts' digits, a unit, and a
    boolean. A JSON number is accepted as it is.
    """
    if raw is None or isinstance(raw, bool):
        return None
    parsed: Decimal
    if isinstance(raw, int):
        parsed = Decimal(raw)
    elif isinstance(raw, float):
        if not math.isfinite(raw):
            return None
        parsed = Decimal(repr(raw))
    elif isinstance(raw, str):
        text = raw.strip()
        if not text or len(text) > MAX_NUMBER_CHARS:
            return None
        if _DECIMAL_NUMBER.fullmatch(text) is None or not any(c.isdigit() for c in text):
            return None
        parsed = Decimal(text.replace(",", ""))
    else:
        return None
    if len(parsed.as_tuple().digits) > MAX_NUMBER_CHARS:
        return None
    return parsed


def _within_tolerance(answer: Decimal, value: Decimal, tolerance: Decimal, kind: str) -> bool:
    """Inclusive at the boundary, computed with room to spare so no rounding of
    the arithmetic itself can move a boundary answer to the wrong side."""
    with localcontext() as context:
        context.prec = 120
        gap = abs(answer - value)
        if kind == "PERCENT":
            return gap * 100 <= abs(value) * tolerance
        return gap <= tolerance


# ---------------------------------------------------------------------------
# The definition
# ---------------------------------------------------------------------------
class Option(BaseModel):
    model_config = ConfigDict(extra="forbid")

    key: str = Field(pattern=_KEY_PATTERN)
    text: str = Field(max_length=MAX_OPTION_CHARS)


@dataclass(frozen=True, slots=True)
class LearnerQuestion:
    """What a learner is shown of a question. **No field here may hold an
    answer**; `test_the_learner_view_has_no_answer_in_it` holds the list."""

    key: str
    type: str
    prompt: str
    options: tuple[tuple[str, str], ...]
    unit: str | None
    marks: int


class _QuestionBase(BaseModel):
    """What every question type shares. A type adds its fields and overrides
    the five behaviours below; nothing else dispatches on the type."""

    model_config = ConfigDict(extra="forbid")

    key: str = Field(pattern=_KEY_PATTERN)
    prompt: str = Field(max_length=MAX_PROMPT_CHARS)
    #: Counts only in MANUAL mode; kept when switching back to AUTOMATIC.
    marks: int | None = None
    #: Shown with the answer once the review policy allows it. Optional.
    reason: str | None = Field(default=None, max_length=MAX_REASON_CHARS)

    # -- the five behaviours -------------------------------------------------
    def own_issues(self) -> list[str]:
        raise NotImplementedError

    def validate_answer(self, raw: object) -> None:
        """Raise `AnswerInvalid` unless `raw` is a well-formed answer or None."""
        raise NotImplementedError

    def is_correct(self, raw: object) -> bool:
        """Only called on an answer `validate_answer` accepted."""
        raise NotImplementedError

    def learner_options(self) -> tuple[tuple[str, str], ...]:
        return ()

    def learner_unit(self) -> str | None:
        return None

    def correct_answer(self) -> object:
        raise NotImplementedError

    # -- shared --------------------------------------------------------------
    def common_issues(self, marks_mode: MarksMode) -> list[str]:
        issues: list[str] = []
        if not self.prompt.strip():
            issues.append("text_missing")
        if marks_mode == "MANUAL":
            if self.marks is None:
                issues.append("manual_marks_missing")
            elif not MIN_MANUAL_MARKS <= self.marks <= MAX_MANUAL_MARKS:
                issues.append("marks_out_of_range")
        return issues


class _ChoiceQuestion(_QuestionBase):
    options: list[Option] = Field(max_length=MAX_OPTIONS)

    def option_keys(self) -> set[str]:
        return {option.key for option in self.options}

    def choice_issues(self) -> list[str]:
        issues: list[str] = []
        if any(not option.text.strip() for option in self.options):
            issues.append("text_missing")
        if len(self.options) < 2:
            issues.append("question_needs_two_options")
        if len(self.option_keys()) != len(self.options):
            issues.append("duplicate_option_key")
        return issues

    def learner_options(self) -> tuple[tuple[str, str], ...]:
        return tuple((option.key, option.text) for option in self.options)


class SingleQuestion(_ChoiceQuestion):
    """One right option. A true/false question is a SINGLE with two options."""

    type: Literal["SINGLE"]
    correct: str

    def own_issues(self) -> list[str]:
        issues = self.choice_issues()
        if not self.correct:
            issues.append("no_correct_answer")
        elif self.correct not in self.option_keys():
            issues.append("correct_not_an_option")
        return issues

    def validate_answer(self, raw: object) -> None:
        if raw is None:
            return
        if not isinstance(raw, str):
            raise AnswerInvalid("wrong_shape")
        if raw not in self.option_keys():
            raise AnswerInvalid("unknown_option")

    def is_correct(self, raw: object) -> bool:
        return isinstance(raw, str) and raw == self.correct

    def correct_answer(self) -> object:
        return self.correct


class MultiQuestion(_ChoiceQuestion):
    """Several right options. The learner must choose exactly that set: a
    superset is wrong and so is a subset, so ticking everything is no strategy."""

    type: Literal["MULTI"]
    correct: list[str]

    def own_issues(self) -> list[str]:
        issues = self.choice_issues()
        if not self.correct:
            issues.append("no_correct_answer")
        elif not set(self.correct) <= self.option_keys():
            issues.append("correct_not_an_option")
        return issues

    def validate_answer(self, raw: object) -> None:
        if raw is None:
            return
        if not isinstance(raw, list) or not all(isinstance(item, str) for item in raw):
            raise AnswerInvalid("wrong_shape")
        if len(set(raw)) != len(raw):
            raise AnswerInvalid("duplicate_option")
        if not set(raw) <= self.option_keys():
            raise AnswerInvalid("unknown_option")

    def is_correct(self, raw: object) -> bool:
        return isinstance(raw, list) and set(raw) == set(self.correct)

    def correct_answer(self) -> object:
        return list(self.correct)


class NumberQuestion(_QuestionBase):
    """A number, right within a tolerance (inclusive), absolute or a percent of
    the value. Stored and compared as `Decimal`; the document keeps it as text."""

    type: Literal["NUMBER"]
    value: Decimal = Field(allow_inf_nan=False, max_digits=30, decimal_places=10)
    tolerance: Decimal = Field(
        default=Decimal(0), allow_inf_nan=False, max_digits=30, decimal_places=10
    )
    tolerance_kind: Literal["ABSOLUTE", "PERCENT"] = "ABSOLUTE"
    unit: str | None = Field(default=None, max_length=MAX_UNIT_CHARS)

    def own_issues(self) -> list[str]:
        return ["number_tolerance_negative"] if self.tolerance < 0 else []

    def validate_answer(self, raw: object) -> None:
        if raw is None:
            return
        if parse_number(raw) is None:
            raise AnswerInvalid("not_a_number")

    def is_correct(self, raw: object) -> bool:
        answer = parse_number(raw)
        if answer is None:
            return False
        return _within_tolerance(answer, self.value, self.tolerance, self.tolerance_kind)

    def learner_unit(self) -> str | None:
        return self.unit

    def correct_answer(self) -> object:
        return format(self.value, "f")


Question = Annotated[SingleQuestion | MultiQuestion | NumberQuestion, Field(discriminator="type")]


def _without_control_characters(value: object) -> object:
    if isinstance(value, str):
        return strip_control_characters(value)
    if isinstance(value, list):
        return [_without_control_characters(v) for v in value]
    if isinstance(value, dict):
        return {k: _without_control_characters(v) for k, v in value.items()}
    return value


class AssessmentDefinition(BaseModel):
    """The whole of an assessment's content: one validated document."""

    model_config = ConfigDict(extra="forbid")

    marks_mode: MarksMode
    questions: list[Question]

    @model_validator(mode="before")
    @classmethod
    def _clean(cls, data: object) -> object:
        """The document is stored as JSONB, where a NUL is a 500. `ApiSchema`
        cleans the strings of its own fields and does not walk into a plain
        nested model, so the definition cleans every string it is given, at any
        depth, whoever builds it."""
        return _without_control_characters(data)


def publish_issues(defn: AssessmentDefinition) -> list[str]:
    """Why this cannot be published, as codes, each once, in first-seen order.
    Empty means it can."""
    issues: list[str] = []
    if not defn.questions:
        issues.append("no_questions")
    if len(defn.questions) > MAX_QUESTIONS:
        issues.append("too_many_questions")
    keys = [question.key for question in defn.questions]
    if len(set(keys)) != len(keys):
        issues.append("duplicate_question_key")
    for question in defn.questions:
        issues += question.common_issues(defn.marks_mode)
        issues += question.own_issues()
    return list(dict.fromkeys(issues))


def question_marks(defn: AssessmentDefinition) -> dict[str, int]:
    """Marks per question: 1 each in AUTOMATIC (typed marks are ignored, not
    erased), the stored value in MANUAL. A MANUAL question with no marks counts
    0 here and `publish_issues` refuses to publish it."""
    if defn.marks_mode == "AUTOMATIC":
        return {question.key: 1 for question in defn.questions}
    return {question.key: question.marks or 0 for question in defn.questions}


# ---------------------------------------------------------------------------
# Grading
# ---------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class QuestionResult:
    question_key: str
    correct: bool
    marks_awarded: int


@dataclass(frozen=True, slots=True)
class GradeResult:
    marks_awarded: int
    marks_total: int
    percent: int
    passed: bool
    per_question: tuple[QuestionResult, ...]


def grade(
    defn: AssessmentDefinition, answers: Mapping[str, object], *, pass_percent: int
) -> GradeResult:
    """Validate every answer, then grade each question.

    Every key in `answers` is checked first and one bad one refuses the whole
    submit (`AnswerInvalid`). A question with no answer, or `None`, is simply
    wrong. The percent is rounded down for display; **the pass is decided on
    integers**, so 66.67% against a 67 line is a fail and never a rounding.
    """
    if not 1 <= pass_percent <= 100:
        raise ValueError("pass_percent is between 1 and 100")
    by_key = {question.key: question for question in defn.questions}
    for key, raw in answers.items():
        question = by_key.get(key)
        if question is None:
            raise AnswerInvalid("unknown_question")
        try:
            question.validate_answer(raw)
        except AnswerInvalid as invalid:
            raise AnswerInvalid(invalid.reason, key) from invalid
    marks = question_marks(defn)
    results = tuple(
        QuestionResult(
            question.key,
            correct := question.is_correct(answers.get(question.key)),
            marks[question.key] if correct else 0,
        )
        for question in defn.questions
    )
    awarded = sum(result.marks_awarded for result in results)
    total = sum(marks.values())
    percent = (awarded * 100) // total if total > 0 else 0
    passed = total > 0 and awarded * 100 >= pass_percent * total
    return GradeResult(awarded, total, percent, passed, results)


# ---------------------------------------------------------------------------
# What the learner sees
# ---------------------------------------------------------------------------
def learner_questions(defn: AssessmentDefinition) -> list[LearnerQuestion]:
    marks = question_marks(defn)
    return [
        LearnerQuestion(
            key=question.key,
            type=question.type,
            prompt=question.prompt,
            options=question.learner_options(),
            unit=question.learner_unit(),
            marks=marks[question.key],
        )
        for question in defn.questions
    ]


@dataclass(frozen=True, slots=True)
class QuestionReview:
    question_key: str
    correct: bool
    correct_answer: object
    reason: str | None


def review(defn: AssessmentDefinition, result: GradeResult) -> list[QuestionReview]:
    """The answers and reasons. **Only call this once `review_allowed` says so.**
    A blank reason is not shown."""
    correct = {r.question_key: r.correct for r in result.per_question}
    return [
        QuestionReview(
            question_key=question.key,
            correct=correct.get(question.key, False),
            correct_answer=question.correct_answer(),
            reason=(question.reason or "").strip() or None,
        )
        for question in defn.questions
    ]


def review_allowed(policy: ReviewPolicy, *, passed: bool, exhausted: bool) -> bool:
    """Whether a learner may see the answers after a submit. The default holds
    them back until a pass or the last attempt, so a failed attempt cannot be
    turned into the key for the next one."""
    if policy == "NEVER":
        return False
    if policy == "AFTER_EVERY_ATTEMPT":
        return True
    return passed or exhausted


# ---------------------------------------------------------------------------
# When it opens
# ---------------------------------------------------------------------------
def is_unlocked(
    anchor_kind: str,
    *,
    lesson_id: UUID | None,
    module_id: UUID | None,
    published_lessons: Sequence[tuple[UUID, UUID]],
    watched: Collection[UUID],
) -> bool:
    """Has the learner watched what this assessment follows? `published_lessons`
    is `(lesson_id, module_id)` for every video a learner can reach.

    A LESSON assessment asks for its own video by name, published or not; a
    MODULE or COURSE one asks for every published video in its scope. This is
    the rule `guard_course_assessment_attempt` holds in the database, so a
    service that read it wrongly would still be refused there."""
    if anchor_kind == "LESSON":
        return lesson_id is not None and lesson_id in watched
    if anchor_kind == "MODULE":
        return module_id is not None and all(
            lesson in watched for lesson, module in published_lessons if module == module_id
        )
    if anchor_kind == "COURSE":
        return all(lesson in watched for lesson, _ in published_lessons)
    return False


# ---------------------------------------------------------------------------
# Trying again
# ---------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class Gate:
    state: Literal["AVAILABLE", "COOLDOWN"]
    attempts_left: int
    available_at: datetime | None


def attempt_gate(
    *,
    failed_submissions: Sequence[datetime],
    resets: Sequence[datetime],
    max_attempts: int,
    cooldown_hours: int,
    now: datetime,
) -> Gate:
    """Where a learner stands: attempts left in this round, or when the next
    round opens. **Never a permanent lock**: after `max_attempts` failures the
    learner waits `cooldown_hours` and gets a fresh round.

    Failures after the latest staff reset are walked in time order and grouped
    into rounds of `max_attempts`; the answer comes from the last round. Resets
    and failures are compared by time, not by count.
    """
    if max_attempts < 1 or cooldown_hours < 0:
        raise ValueError("max_attempts is at least 1 and cooldown_hours at least 0")
    latest_reset = max(resets) if resets else None
    fails = sorted(f for f in failed_submissions if latest_reset is None or f > latest_reset)
    in_round = len(fails) % max_attempts
    if fails and in_round == 0:
        opens_at = fails[-1] + timedelta(hours=cooldown_hours)
        if now < opens_at:
            return Gate("COOLDOWN", 0, opens_at)
        return Gate("AVAILABLE", max_attempts, None)
    return Gate("AVAILABLE", max_attempts - in_round, None)


# ---------------------------------------------------------------------------
# The kill-switch
# ---------------------------------------------------------------------------
def assessments_enabled_from_config(value: object) -> bool:
    """`courses.assessments` is `{"enabled": bool}` and nothing else. Strict on
    purpose: a malformed row is an error, never a silent default, because
    defaulting either way changes who can complete a course."""
    if not isinstance(value, dict) or set(value) != {"enabled"}:
        raise ValueError("courses.assessments must be exactly {'enabled': bool}")
    enabled = value["enabled"]
    if not isinstance(enabled, bool):
        raise ValueError("courses.assessments 'enabled' must be a boolean")
    return enabled
