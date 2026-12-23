"""courses - Pydantic request/response DTOs

Catalogue, purchase, completion, +30 contribution.

Separate Create / Update / Read schemas. ORM models are never exposed
directly - the schema IS the API contract, and for several modules it is also
where an invariant is enforced structurally.

**No assessment response carries an answer** outside `QuestionReviewSchema`, and
that only once the assessment's review policy lets a graded attempt see it
(`tests/invariants/test_assessment_never_leaks_answers.py` walks every model).

**No field says what a course is worth to the score.** The score is never
explained (R11), and a price beside a points figure is the "points for sale"
reading the course pricing note in `subscriptions/catalogue.py` warns about.
How the app describes the course is copy for the client to approve.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import Field

from app.core.schemas import ApiSchema
from app.modules.courses.assessment_domain import MAX_QUESTIONS


class _Base(ApiSchema):
    """Every schema in this module. `ApiSchema` strips the control
    characters Postgres cannot store -- see `app/core/schemas.py`."""


class CourseResponse(_Base):
    id: uuid.UUID
    code: str
    title: str
    price_minor: int = Field(ge=0, description="Paise.")
    currency: str = "INR"
    purchased: bool
    completed: bool
    locked: bool = Field(
        description="True until the candidate buys the course. A locked course shows its "
        "syllabus and never a playable lesson."
    )
    lessons_total: int = Field(ge=0, description="Lessons published now.")
    lessons_completed: int = Field(ge=0)
    assessments_total: int = Field(
        ge=0, description="Required assessments published now. Optional ones are not counted."
    )
    assessments_passed: int = Field(ge=0, description="Of those, how many this candidate passed.")
    percent_complete: int = Field(
        ge=0,
        le=100,
        description="Whole percent, rounded down, over the lessons and required assessments. "
        "100 means complete, and stays 100 once the course is complete.",
    )


class AssessmentSummary(_Base):
    """One assessment in a list. Questions come only with an open attempt."""

    id: uuid.UUID
    title: str
    anchor_kind: Literal["LESSON", "MODULE", "COURSE"]
    lesson_id: uuid.UUID | None = Field(description="The video it follows, when LESSON.")
    required: bool = Field(description="Counts toward completing the course.")
    state: Literal["LOCKED", "AVAILABLE", "COOLDOWN", "PASSED"] = Field(
        description="LOCKED until the videos it follows are watched. COOLDOWN when this "
        "round's attempts are used: `available_at` says when the next opens."
    )
    pass_percent: int = Field(ge=1, le=100)
    attempts_left: int = Field(ge=0, description="In this round.")
    available_at: datetime | None
    best_percent: int | None = Field(description="Best submitted attempt, whole percent.")
    question_count: int = Field(ge=0)


class OptionSchema(_Base):
    key: str
    text: str


class LearnerQuestionSchema(_Base):
    """A question as a learner sees it. **No field may hold the answer.**"""

    key: str
    type: Literal["SINGLE", "MULTI", "NUMBER"]
    prompt: str
    options: list[OptionSchema] = Field(description="Empty for NUMBER.")
    unit: str | None = Field(description="NUMBER only: shown beside the box.")
    marks: int = Field(ge=1, description="What it is worth, for the learner's own planning.")


class AttemptQuestions(_Base):
    attempt_id: uuid.UUID
    number: int = Field(ge=1)
    questions: list[LearnerQuestionSchema]


class AssessmentDetail(AssessmentSummary):
    open_attempt: AttemptQuestions | None = Field(
        description="The attempt already open, if any. Starting again returns this one."
    )


class SubmitRequest(_Base):
    answers: dict[str, str | list[str]] = Field(
        max_length=MAX_QUESTIONS,
        description="By question key. SINGLE: the option key. MULTI: a list of option keys. "
        'NUMBER: the number **as text** (`"12.5"`). A question left out is wrong.',
    )


class QuestionReviewSchema(_Base):
    """The one model that may carry an answer: what a review shows."""

    question_key: str
    correct: bool
    correct_answer: str | list[str]
    reason: str | None


class AttemptResult(_Base):
    percent: int = Field(ge=0, le=100)
    passed: bool
    attempts_left: int = Field(ge=0)
    available_at: datetime | None
    course_completed: bool = Field(description="This pass completed the course.")
    review: list[QuestionReviewSchema] | None = Field(
        description="Null unless the assessment's review policy shows it now."
    )


class AttemptHistoryItem(_Base):
    number: int
    submitted_at: datetime
    percent: int = Field(ge=0, le=100)
    passed: bool


class LessonSchema(_Base):
    id: uuid.UUID
    title: str
    description: str | None = None
    duration_seconds: int
    media_kind: Literal["YOUTUBE", "UPLOAD"]
    media_url: str | None = Field(
        description="None while the course is locked. YOUTUBE: an embed URL for an iframe. "
        "UPLOAD: a presigned GET for a <video> element, valid for four hours; fetch the "
        "course again for a fresh one."
    )
    position_seconds: int = Field(ge=0, description="Where to resume.")
    completed: bool


class ModuleSchema(_Base):
    id: uuid.UUID
    title: str
    lessons: list[LessonSchema]
    assessments: list[AssessmentSummary] = Field(
        description="Those that follow a video here or the module itself; a video's carries "
        "its `lesson_id`. Empty until the course is bought."
    )


class CourseDetailResponse(CourseResponse):
    modules: list[ModuleSchema]
    course_assessments: list[AssessmentSummary] = Field(
        description="Those that follow the whole course. Empty until it is bought."
    )


class LessonProgressRequest(_Base):
    position_seconds: int = Field(
        ge=0, le=86_400, description="Where the player is now, in whole seconds."
    )


class LessonProgressResponse(_Base):
    lesson_id: uuid.UUID
    position_seconds: int
    completed: bool = Field(description="This lesson counts as watched.")
    lessons_total: int
    lessons_completed: int
    percent_complete: int = Field(ge=0, le=100)
    course_completed: bool = Field(
        description="The course is complete: every video watched and every required "
        "assessment passed. Watching the last video with an assessment owed is not."
    )
