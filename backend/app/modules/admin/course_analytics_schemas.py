"""admin - one course's analytics, as the console sees it (2026-12-22).

**No answer, question or option is here.** A question is its position and how
often it was answered correctly: `courses.view` does not read an assessment's
content, and this is not another way to it. **Contacts are masked for every
role**, as on the candidate list; the candidate's own page shows them whole,
with a reason (`candidate_contact.view`).
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from app.core.schemas import ApiSchema
from app.modules.courses.domain import LearnerStatus


class _Base(ApiSchema):
    pass


class LearnerCounts(_Base):
    """Everyone enrolled is in exactly one of the other five."""

    enrolled: int
    not_started: int
    in_progress: int
    stalled: int
    inactive: int
    completed: int


class CourseLessonStat(_Base):
    lesson_id: uuid.UUID
    title: str
    module_title: str
    #: Learners who opened it, and who watched it to the end.
    started: int
    completed: int


class CourseQuestionStat(_Base):
    """Of the newest version, over the attempts submitted on it."""

    position: int
    attempts: int
    #: Percent answered correctly; null until somebody has answered it.
    correct_rate: int | None


class CourseAssessmentStat(_Base):
    assessment_id: uuid.UUID
    title: str
    anchor_kind: Literal["LESSON", "MODULE", "COURSE"]
    required: bool
    status: Literal["DRAFT", "PUBLISHED"]
    pass_percent: int
    #: People, not attempts: a pass on the third try is one learner passed.
    learners_attempted: int
    learners_passed: int
    attempts: int
    #: Each learner's best mark, averaged. Null until somebody submits.
    average_best_percent: int | None
    #: Over the learners who passed. Null until somebody does.
    average_attempts_to_pass: float | None
    questions: list[CourseQuestionStat]


class CourseAnalytics(_Base):
    code: str
    title: str
    #: Days without activity after which a learner reads STALLED, then INACTIVE.
    stalled_after_days: int
    inactive_after_days: int
    learners: LearnerCounts
    #: Null while nobody is enrolled.
    average_percent: int | None
    #: From buying to finishing, over those who finished.
    average_days_to_complete: float | None
    lessons: list[CourseLessonStat]
    assessments: list[CourseAssessmentStat]


class CourseLearnerRow(_Base):
    """One person who bought the course, whichever version they bought."""

    user_id: uuid.UUID
    full_name: str | None
    email_masked: str | None
    phone_masked: str | None
    purchased_at: datetime
    status: LearnerStatus
    percent: int
    lessons_completed: int
    lessons_total: int
    #: Required assessments: how many there are, and how many they passed.
    assessments_passed: int
    assessments_total: int
    #: Taken at least once and not passed yet.
    assessments_failing: int
    attempts: int
    #: Null for someone who bought it and never opened it.
    last_activity_at: datetime | None
    #: Whole days since the last activity, or since buying if there is none.
    days_inactive: int
    completed_at: datetime | None
    #: The latest reminder about this course. Null when there has been none.
    last_nudge_at: datetime | None


class CourseLearnersPage(_Base):
    items: list[CourseLearnerRow]
    next_cursor: str | None


class LearnerLesson(_Base):
    lesson_id: uuid.UUID
    title: str
    module_title: str
    duration_seconds: int
    furthest_seconds: int
    first_opened_at: datetime | None
    completed_at: datetime | None


class LearnerAttempt(_Base):
    """The result, never what was answered. An attempt still open has no
    `submitted_at`, percent or verdict."""

    number: int
    started_at: datetime
    submitted_at: datetime | None
    percent: int | None
    passed: bool | None


class LearnerAssessment(_Base):
    assessment_id: uuid.UUID
    title: str
    #: As the learner's own screen has it; TAKEN_DOWN is one no longer shown to
    #: them that they had attempted.
    state: Literal["LOCKED", "AVAILABLE", "COOLDOWN", "PASSED", "TAKEN_DOWN"]
    required: bool
    attempts_left: int
    #: When a cooldown ends.
    available_at: datetime | None
    attempts: list[LearnerAttempt]


class CourseLearnerDetail(_Base):
    learner: CourseLearnerRow
    lessons: list[LearnerLesson]
    assessments: list[LearnerAssessment]
