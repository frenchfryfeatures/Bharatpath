"""courses - who showed interest in a course, and which reminders followed
(2026-12-22).

`course_views` remembers that someone opened a course they had not bought: when
first and when last, **never how many times**, as the streak's days do. It is
keyed on the course code, so a repriced course is the same course.

`course_nudges` is the claim on each reminder. A row is inserted before any
message is written and its unique key is the concurrency guard: two sweeps at
once give a person one reminder, and `sequence` is the cap. `anchor_at` is when
the quiet spell began, which is what makes a later spell a new episode
(`notifications.domain`, "Course reminders").

Both are erased with the person and neither can be deleted by the app role.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.core.mixins import UUIDPrimaryKey


class CourseView(Base):
    __tablename__ = "course_views"

    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    course_code: Mapped[str] = mapped_column(String(64), primary_key=True)
    first_viewed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    last_viewed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        CheckConstraint("last_viewed_at >= first_viewed_at", name="ck_course_views_order"),
        # The staff funnel: who first looked at this course in a window.
        Index("ix_course_views_course", "course_code", "first_viewed_at"),
    )


class CourseNudge(Base, UUIDPrimaryKey):
    __tablename__ = "course_nudges"

    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    course_code: Mapped[str] = mapped_column(String(64), nullable=False)
    kind: Mapped[str] = mapped_column(String(24), nullable=False)
    #: When the quiet spell this reminder belongs to began.
    anchor_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    #: The `notifications.course_nudges` row it was sent under; 0 is our defaults.
    rules_version: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "course_code",
            "kind",
            "anchor_at",
            "sequence",
            name="uq_course_nudges_claim",
        ),
        CheckConstraint(
            "kind IN ('COURSE_CONTINUE', 'COURSE_FINISH_CHECKOUT', 'COURSE_VIEWED')",
            name="ck_course_nudges_kind",
        ),
        CheckConstraint("sequence >= 1", name="ck_course_nudges_sequence"),
    )
