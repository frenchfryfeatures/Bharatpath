"""courses - assessment tables (2026-12-21).

A course can carry assessments after a video, after a module or at the end. A
learner takes one only after watching what it covers; passing every required
one is part of completing the course (`courses/domain.py`).

**An attempt is a record, and the database holds it.** `guard_course_assessment_attempt`
(migration 0046) refuses an attempt for an assessment that is not published or
whose videos were not watched, for every writer, and refuses any change to a
submitted attempt. `ck_attempt_settled` ties the verdict to the marks, so a
`passed` that disagrees with them cannot be stored. The pass line is copied
onto the attempt when it opens, so changing the assessment later cannot move an
old verdict.

**The definition is a document, and each edit is a new row.** A learner is graded
on the version their attempt opened on. Versions are never updated or deleted
(the app role holds neither grant).

**Nothing here is scored.** `courses` never imports `scoring`; a pass reaches a
score only as a course completion, through `courses.service`.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.core.mixins import Timestamps, UUIDPrimaryKey


class CourseSettings(Base, Timestamps):
    """Per-course settings that are not on the versioned `courses` row: how
    progress is shared out (`AUTOMATIC` = every item equal, `MANUAL` = weights
    staff set). Keyed on the course code, like lessons."""

    __tablename__ = "course_settings"

    course_code: Mapped[str] = mapped_column(String(64), primary_key=True)
    marks_mode: Mapped[str] = mapped_column(
        String(9), default="AUTOMATIC", server_default=text("'AUTOMATIC'"), nullable=False
    )

    __table_args__ = (
        CheckConstraint(
            "marks_mode IN ('AUTOMATIC', 'MANUAL')", name="ck_course_settings_marks_mode"
        ),
    )


class CourseAssessment(Base, UUIDPrimaryKey, Timestamps):
    """One assessment. Switched off, never deleted.

    `anchor_kind` says what it follows: a LESSON (that video), a MODULE (every
    video in it) or the COURSE (every video). The content lives in
    `course_assessment_versions`; everything here is how it behaves.
    """

    __tablename__ = "course_assessments"

    course_code: Mapped[str] = mapped_column(String(64), nullable=False)
    anchor_kind: Mapped[str] = mapped_column(String(8), nullable=False)
    lesson_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("course_lessons.id", ondelete="RESTRICT")
    )
    module_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("course_modules.id", ondelete="RESTRICT")
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    #: A required assessment counts toward completing the course.
    required: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default=text("true"), nullable=False
    )
    pass_percent: Mapped[int] = mapped_column(
        Integer, default=70, server_default=text("70"), nullable=False
    )
    max_attempts: Mapped[int] = mapped_column(
        Integer, default=3, server_default=text("3"), nullable=False
    )
    cooldown_hours: Mapped[int] = mapped_column(
        Integer, default=24, server_default=text("24"), nullable=False
    )
    review_policy: Mapped[str] = mapped_column(
        String(24),
        default="AFTER_PASS_OR_EXHAUSTED",
        server_default=text("'AFTER_PASS_OR_EXHAUSTED'"),
        nullable=False,
    )
    #: Shapes the course's progress percentage in MANUAL mode only. Never
    #: decides completion.
    weight: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(
        String(9), default="DRAFT", server_default=text("'DRAFT'"), nullable=False
    )
    active: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default=text("true"), nullable=False
    )
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )

    __table_args__ = (
        # One target, matching the kind. A kind outside the three matches no
        # branch, so this is also the kind's own check.
        CheckConstraint(
            "(anchor_kind = 'LESSON' AND lesson_id IS NOT NULL AND module_id IS NULL) OR "
            "(anchor_kind = 'MODULE' AND module_id IS NOT NULL AND lesson_id IS NULL) OR "
            "(anchor_kind = 'COURSE' AND lesson_id IS NULL AND module_id IS NULL)",
            name="ck_course_assessments_anchor",
        ),
        CheckConstraint(
            "pass_percent BETWEEN 1 AND 100", name="ck_course_assessments_pass_percent"
        ),
        CheckConstraint("max_attempts >= 1", name="ck_course_assessments_max_attempts"),
        CheckConstraint("cooldown_hours >= 0", name="ck_course_assessments_cooldown"),
        CheckConstraint(
            "weight IS NULL OR weight BETWEEN 1 AND 100", name="ck_course_assessments_weight"
        ),
        CheckConstraint("status IN ('DRAFT', 'PUBLISHED')", name="ck_course_assessments_status"),
        CheckConstraint(
            "review_policy IN ('NEVER', 'AFTER_PASS_OR_EXHAUSTED', 'AFTER_EVERY_ATTEMPT')",
            name="ck_course_assessments_review_policy",
        ),
        Index("ix_course_assessments_course", "course_code", "sort_order"),
        Index("ix_course_assessments_lesson", "lesson_id"),
        Index("ix_course_assessments_module", "module_id"),
        Index("ix_course_assessments_created_by", "created_by"),
    )


class CourseAssessmentVersion(Base, UUIDPrimaryKey):
    """One saved definition of an assessment. Append-only."""

    __tablename__ = "course_assessment_versions"

    assessment_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("course_assessments.id", ondelete="RESTRICT"),
        nullable=False,
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    #: `assessment_domain.AssessmentDefinition`, as JSON. Numbers are text.
    definition: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("assessment_id", "version", name="uq_course_assessment_versions_number"),
        Index("ix_course_assessment_versions_created_by", "created_by"),
    )


class CourseAssessmentAttempt(Base, UUIDPrimaryKey):
    """One try. Opened unsubmitted, then submitted once and never changed.

    `pass_percent` is the line in force when it opened. `marks_awarded`,
    `marks_total`, `percent` and `passed` are written together at the submit.
    """

    __tablename__ = "course_assessment_attempts"

    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    assessment_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("course_assessments.id", ondelete="RESTRICT"),
        nullable=False,
    )
    version_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("course_assessment_versions.id", ondelete="RESTRICT"),
        nullable=False,
    )
    #: 1, 2, 3 ... per learner and assessment, across rounds and resets.
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    pass_percent: Mapped[int] = mapped_column(Integer, nullable=False)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    marks_awarded: Mapped[int | None] = mapped_column(Integer)
    marks_total: Mapped[int | None] = mapped_column(Integer)
    percent: Mapped[int | None] = mapped_column(Integer)
    passed: Mapped[bool | None] = mapped_column(Boolean)
    #: `courses.domain.COMPLETION_RULE_VERSION` when it was graded.
    rule_version: Mapped[str | None] = mapped_column(String(40))

    __table_args__ = (
        UniqueConstraint(
            "user_id", "assessment_id", "number", name="uq_course_assessment_attempts_number"
        ),
        # At most one open attempt, so a double tap or a second tab cannot
        # open two and grade the same answers twice.
        Index(
            "uq_course_assessment_attempts_open",
            "user_id",
            "assessment_id",
            unique=True,
            postgresql_where=text("submitted_at IS NULL"),
        ),
        # Open, or settled with a verdict that agrees with the marks. A zero
        # total can never pass: 0 >= 0 would otherwise read as a pass.
        CheckConstraint(
            "(submitted_at IS NULL AND passed IS NULL AND marks_awarded IS NULL "
            "AND marks_total IS NULL AND percent IS NULL) OR "
            "(submitted_at IS NOT NULL AND passed IS NOT NULL AND percent IS NOT NULL "
            "AND marks_total > 0 AND marks_awarded BETWEEN 0 AND marks_total "
            "AND passed = (marks_awarded * 100 >= pass_percent * marks_total))",
            name="ck_attempt_settled",
        ),
        Index("ix_course_assessment_attempts_assessment", "assessment_id", "submitted_at"),
        Index("ix_course_assessment_attempts_version", "version_id"),
    )


class CourseAssessmentAnswer(Base):
    """What was answered to one question, and what it earned. Append-only."""

    __tablename__ = "course_assessment_answers"

    attempt_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("course_assessment_attempts.id", ondelete="CASCADE"),
        primary_key=True,
    )
    question_key: Mapped[str] = mapped_column(String(64), primary_key=True)
    answer: Mapped[Any] = mapped_column(JSONB)
    marks_awarded: Mapped[int] = mapped_column(Integer, nullable=False)
    correct: Mapped[bool] = mapped_column(Boolean, nullable=False)


class CourseAssessmentReset(Base, UUIDPrimaryKey):
    """Staff gave one learner a fresh round on one assessment. Append-only: the
    attempt gate compares reset and failure *times*, never counts."""

    __tablename__ = "course_assessment_resets"

    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    assessment_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("course_assessments.id", ondelete="RESTRICT"),
        nullable=False,
    )
    reset_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    reset_by: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL")
    )

    __table_args__ = (
        Index("ix_course_assessment_resets_learner", "user_id", "assessment_id", "reset_at"),
        Index("ix_course_assessment_resets_assessment", "assessment_id"),
        Index("ix_course_assessment_resets_reset_by", "reset_by"),
    )
