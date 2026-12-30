"""ai_interviews - SQLAlchemy ORM models.

An employer's recorded interviews (2026-12-24). **Kept apart from the mock
interview on purpose**: a student's practice is private from employers and
these recordings exist to be watched by one, so they share no table and no
bucket. Rules, grants and triggers are migration `0054_ai_interviews`.

* `ai_interview_products` -- the price list. Versioned, never edited.
* `ai_interview_checkouts` -- what an employer was shown before paying. The
  payment names this row, so what was bought is exactly what was shown.
* `ai_interview_packages` -- what a verified payment bought for one job.
* `ai_interview_setups` -- one row per job with a package: the language the
  questions are asked in. Audio or video is each package's and each invitation's.
* `ai_interview_questions` -- the employer's own questions for the job.
* `ai_interviews` -- one row per invitation, which becomes the interview.
* `ai_interview_answers` -- one row per question asked, and its recording.
* `ai_interview_reviews` -- the AI feedback on a submitted interview (0067).

**No column here is a score or an age**, and none may be added: the employer
watches and decides, and "I am 18 or older" is a line of the consent
(`copy.py`), not a fact stored about a person (invariant 5).
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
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
from app.modules.ai_interviews.domain import (
    ANSWER_STATES,
    END_REASONS,
    KINDS,
    MAX_VIDEO_BYTES,
    QUESTIONS,
    REVIEW_STATUSES,
    STATES,
)


def _in(values: tuple[str, ...]) -> str:
    return ", ".join(f"'{v}'" for v in values)


def _when(*, nullable: bool = True, now: bool = False) -> Any:
    return mapped_column(
        DateTime(timezone=True), nullable=nullable, server_default=func.now() if now else None
    )


class AiInterviewProduct(Base, UUIDPrimaryKey, Timestamps):
    __tablename__ = "ai_interview_products"

    code: Mapped[str] = mapped_column(String(64), nullable=False)
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    seats: Mapped[int] = mapped_column(Integer, nullable=False)
    #: Before GST, as every employer plan is.
    price_minor: Mapped[int] = mapped_column(Integer, nullable=False)
    active: Mapped[bool] = mapped_column(default=True, nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)

    __table_args__ = (
        CheckConstraint(f"kind IN ({_in(KINDS)})", name="ck_ai_interview_products_kind"),
        CheckConstraint("seats > 0 AND price_minor > 0", name="ck_ai_interview_products_positive"),
        UniqueConstraint("code", "version", name="uq_ai_interview_product_code_version"),
    )


class AiInterviewCheckout(Base, UUIDPrimaryKey):
    """Insert-only, and the evidence of what was promised before the money moved.

    Not under row security: settling a payment binds no tenant, and this row is
    what names it. It holds no candidate.
    """

    __tablename__ = "ai_interview_checkouts"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("tenants.id", ondelete="RESTRICT"), nullable=False
    )
    job_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    product_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("ai_interview_products.id", ondelete="RESTRICT"),
        nullable=False,
    )
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    seats: Mapped[int] = mapped_column(Integer, nullable=False)
    price_minor: Mapped[int] = mapped_column(Integer, nullable=False)
    #: The terms on the screen, word for word (`copy.package_terms`).
    shown: Mapped[list[str]] = mapped_column(JSONB, nullable=False)
    created_by: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    created_at: Mapped[datetime] = _when(nullable=False, now=True)

    __table_args__ = (
        ForeignKeyConstraint(
            ["job_id", "tenant_id"],
            ["jobs.id", "jobs.tenant_id"],
            name="fk_ai_interview_checkouts_job_tenant",
            ondelete="RESTRICT",
        ),
        Index("ix_ai_interview_checkouts_job", "job_id", "tenant_id", "created_at"),
        Index("ix_ai_interview_checkouts_tenant", "tenant_id"),
    )


class AiInterviewPackage(Base, UUIDPrimaryKey):
    """Written only by a verified payment (`guard_ai_interview_package`)."""

    __tablename__ = "ai_interview_packages"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("tenants.id", ondelete="RESTRICT"), nullable=False
    )
    job_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    checkout_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("ai_interview_checkouts.id", ondelete="RESTRICT"),
        nullable=False,
    )
    payment_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("payments.id", ondelete="RESTRICT"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    seats: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = _when(nullable=False, now=True)

    __table_args__ = (
        CheckConstraint("seats > 0", name="ck_ai_interview_packages_seats"),
        UniqueConstraint("payment_id", name="uq_ai_interview_package_payment"),
        ForeignKeyConstraint(
            ["job_id", "tenant_id"],
            ["jobs.id", "jobs.tenant_id"],
            name="fk_ai_interview_packages_job_tenant",
            ondelete="RESTRICT",
        ),
        Index("ix_ai_interview_packages_job", "job_id", "tenant_id"),
        Index("ix_ai_interview_packages_tenant", "tenant_id"),
        Index("ix_ai_interview_packages_checkout", "checkout_id"),
    )


class AiInterviewSetup(Base, UUIDPrimaryKey, Timestamps):
    __tablename__ = "ai_interview_setups"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("tenants.id", ondelete="RESTRICT"), nullable=False
    )
    job_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    #: What was bought first. Nothing reads it since `0059_both_interview_kinds`.
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    language: Mapped[str] = mapped_column(String(16), default="en", nullable=False)

    __table_args__ = (
        CheckConstraint(f"kind IN ({_in(KINDS)})", name="ck_ai_interview_setups_kind"),
        UniqueConstraint("job_id", name="uq_ai_interview_setup_job"),
        ForeignKeyConstraint(
            ["job_id", "tenant_id"],
            ["jobs.id", "jobs.tenant_id"],
            name="fk_ai_interview_setups_job_tenant",
            ondelete="RESTRICT",
        ),
        Index("ix_ai_interview_setups_tenant", "tenant_id"),
    )


class AiInterviewQuestion(Base, UUIDPrimaryKey):
    """The employer's own questions, replaced as a list. `priority` ones are
    always asked; the others are ideas the AI may use. The database refuses
    either before the job has a package."""

    __tablename__ = "ai_interview_questions"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("tenants.id", ondelete="RESTRICT"), nullable=False
    )
    job_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    text: Mapped[str] = mapped_column(String(400), nullable=False)
    priority: Mapped[bool] = mapped_column(nullable=False)
    created_by: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    created_at: Mapped[datetime] = _when(nullable=False, now=True)

    __table_args__ = (
        UniqueConstraint("job_id", "position", name="uq_ai_interview_question_position"),
        ForeignKeyConstraint(
            ["job_id", "tenant_id"],
            ["jobs.id", "jobs.tenant_id"],
            name="fk_ai_interview_questions_job_tenant",
            ondelete="RESTRICT",
        ),
        Index("ix_ai_interview_questions_tenant", "tenant_id"),
    )


class AiInterview(Base, UUIDPrimaryKey, Timestamps):
    """One invitation, and the interview it becomes.

    A seat is a row here, not a counter. `kind` is what the student chose
    (`offered_kind`, or audio on a video job); `plan` is the six places with the
    Priority questions as they stood when the student started, so an edit never
    reaches somebody mid-interview. `recordings_delete_after` only ever moves
    earlier.
    """

    __tablename__ = "ai_interviews"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("tenants.id", ondelete="RESTRICT"), nullable=False
    )
    job_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    application_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("applications.id", ondelete="CASCADE"), nullable=False
    )
    candidate_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    offered_kind: Mapped[str] = mapped_column(String(8), nullable=False)
    state: Mapped[str] = mapped_column(String(16), default="INVITED", nullable=False)
    invited_by: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id"), nullable=False
    )
    invited_at: Mapped[datetime] = _when(nullable=False)
    expires_at: Mapped[datetime] = _when(nullable=False)
    reminded_at: Mapped[datetime | None] = _when()

    kind: Mapped[str | None] = mapped_column(String(8))
    language: Mapped[str | None] = mapped_column(String(16))
    plan: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    consent_version: Mapped[str | None] = mapped_column(String(64))
    consented_at: Mapped[datetime | None] = _when()
    started_at: Mapped[datetime | None] = _when()
    finish_by: Mapped[datetime | None] = _when()
    submitted_at: Mapped[datetime | None] = _when()

    ended_at: Mapped[datetime | None] = _when()
    end_reason: Mapped[str | None] = mapped_column(String(32))

    recordings_delete_after: Mapped[datetime | None] = _when()
    recordings_deleted_at: Mapped[datetime | None] = _when()

    __table_args__ = (
        CheckConstraint(f"state IN ({_in(STATES)})", name="ck_ai_interviews_state"),
        CheckConstraint(
            f"offered_kind IN ({_in(KINDS)}) AND (kind IS NULL OR kind = offered_kind "
            "OR (offered_kind = 'VIDEO' AND kind = 'AUDIO'))",
            name="ck_ai_interviews_kind",
        ),
        # Nobody is recorded without the words they agreed to being on the row.
        CheckConstraint(
            "(state IN ('STARTED', 'SUBMITTED')) = (started_at IS NOT NULL) "
            "AND (started_at IS NULL OR (kind IS NOT NULL AND plan IS NOT NULL "
            "AND consent_version IS NOT NULL AND consented_at IS NOT NULL "
            "AND finish_by IS NOT NULL AND recordings_delete_after IS NOT NULL))",
            name="ck_ai_interviews_started_with_consent",
        ),
        CheckConstraint(
            "(state = 'SUBMITTED') = (submitted_at IS NOT NULL)", name="ck_ai_interviews_submitted"
        ),
        CheckConstraint(
            f"end_reason IS NULL OR (state = 'CANCELLED' AND end_reason IN ({_in(END_REASONS)}))",
            name="ck_ai_interviews_end_reason",
        ),
        UniqueConstraint(
            "id", "tenant_id", "candidate_id", name="uq_ai_interviews_id_tenant_candidate"
        ),
        ForeignKeyConstraint(
            ["job_id", "tenant_id"],
            ["jobs.id", "jobs.tenant_id"],
            name="fk_ai_interviews_job_tenant",
            ondelete="RESTRICT",
        ),
        # One live interview per application: a second invitation waits for the
        # first to end.
        Index(
            "uq_ai_interviews_live",
            "application_id",
            unique=True,
            postgresql_where=text("state IN ('INVITED', 'STARTED', 'SUBMITTED')"),
        ),
        Index("ix_ai_interviews_application", "application_id"),
        Index("ix_ai_interviews_job", "job_id", "tenant_id", "state"),
        Index("ix_ai_interviews_tenant", "tenant_id"),
        Index("ix_ai_interviews_candidate", "candidate_id", "invited_at"),
        Index(
            "ix_ai_interviews_open",
            "tenant_id",
            "state",
            postgresql_where=text("state IN ('INVITED', 'STARTED')"),
        ),
        Index(
            "ix_ai_interviews_to_delete",
            "tenant_id",
            "recordings_delete_after",
            postgresql_where=text(
                "recordings_deleted_at IS NULL AND recordings_delete_after IS NOT NULL"
            ),
        ),
    )


class AiInterviewAnswer(Base, UUIDPrimaryKey):
    """One question asked, and its recording.

    A STORED recording never changes: a finished question is never asked again
    and there are no retakes. `times_begun` above one is what the employer sees
    as *Restarted*. `transcript` exists only while the interview is being taken,
    to help write the next question; it is cleared when the interview is
    submitted, or moves to `ai_interview_reviews` when the student was told of
    AI feedback.
    """

    __tablename__ = "ai_interview_answers"

    interview_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    tenant_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    candidate_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    question_index: Mapped[int] = mapped_column(Integer, nullable=False)
    prompt: Mapped[str] = mapped_column(String(400), nullable=False)
    source: Mapped[str] = mapped_column(String(16), nullable=False)
    priority: Mapped[bool] = mapped_column(nullable=False)
    #: Which writer, for an AI question; null for the employer's own.
    model_id: Mapped[str | None] = mapped_column(String(128))
    prompt_version: Mapped[str | None] = mapped_column(String(64))

    state: Mapped[str] = mapped_column(String(16), default="ASKED", nullable=False)
    times_begun: Mapped[int] = mapped_column(
        Integer, default=0, server_default=text("0"), nullable=False
    )
    mime: Mapped[str | None] = mapped_column(String(64))
    size_bytes: Mapped[int | None] = mapped_column(Integer)
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    transcript: Mapped[str | None] = mapped_column(String(20_000))
    heard_at: Mapped[datetime | None] = _when()
    created_at: Mapped[datetime] = _when(nullable=False, now=True)
    stored_at: Mapped[datetime | None] = _when()

    __table_args__ = (
        CheckConstraint(f"state IN ({_in(ANSWER_STATES)})", name="ck_ai_interview_answers_state"),
        CheckConstraint(
            f"question_index >= 0 AND question_index < {QUESTIONS}",
            name="ck_ai_interview_answers_index",
        ),
        CheckConstraint(
            "source IN ('EMPLOYER', 'AI') AND (priority = false OR source = 'EMPLOYER')",
            name="ck_ai_interview_answers_source",
        ),
        CheckConstraint(
            "(state = 'STORED') = (stored_at IS NOT NULL) AND (state <> 'STORED' OR "
            "(mime IS NOT NULL AND size_bytes IS NOT NULL AND duration_ms IS NOT NULL))",
            name="ck_ai_interview_answers_stored",
        ),
        CheckConstraint(
            f"size_bytes IS NULL OR size_bytes BETWEEN 1 AND {MAX_VIDEO_BYTES}",
            name="ck_ai_interview_answers_size",
        ),
        # The ceiling of 0054, not the limit: `domain.MAX_ANSWER_MS` is below it,
        # so the limit can change without a migration.
        CheckConstraint(
            "duration_ms IS NULL OR duration_ms BETWEEN 1 AND 185000",
            name="ck_ai_interview_answers_duration",
        ),
        UniqueConstraint("interview_id", "question_index", name="uq_ai_interview_answer_slot"),
        ForeignKeyConstraint(
            ["interview_id", "tenant_id", "candidate_id"],
            ["ai_interviews.id", "ai_interviews.tenant_id", "ai_interviews.candidate_id"],
            name="fk_ai_interview_answers_interview",
            ondelete="CASCADE",
        ),
        Index("ix_ai_interview_answers_interview", "interview_id", "tenant_id", "candidate_id"),
        Index("ix_ai_interview_answers_tenant", "tenant_id"),
    )


class AiInterviewReview(Base, UUIDPrimaryKey, Timestamps):
    """The AI feedback on one submitted interview, for the organisation it was for.

    Only for an interview started under words that say it is written
    (`copy.covers_feedback`), and gone with the recordings. `heard` is what each
    answer said, by question number. `ratings` are kept to explain a level and
    **never leave the service**: an employer reads words. `busy_until` is one
    worker's claim, so two never pay for the same model call.
    """

    __tablename__ = "ai_interview_reviews"

    interview_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    tenant_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    candidate_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    failure_reason: Mapped[str | None] = mapped_column(String(32))
    attempts: Mapped[int] = mapped_column(
        Integer, default=0, server_default=text("0"), nullable=False
    )
    busy_until: Mapped[datetime | None] = _when()
    heard: Mapped[dict[str, str]] = mapped_column(
        JSONB, default=dict, server_default=text("'{}'::jsonb"), nullable=False
    )
    ratings: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB(none_as_null=True))
    feedback: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    model_id: Mapped[str | None] = mapped_column(String(128))
    prompt_version: Mapped[str | None] = mapped_column(String(64))
    rubric_version: Mapped[str | None] = mapped_column(String(64))
    finished_at: Mapped[datetime | None] = _when()

    __table_args__ = (
        CheckConstraint(
            f"status IN ({_in(REVIEW_STATUSES)})", name="ck_ai_interview_reviews_status"
        ),
        CheckConstraint(
            "(status = 'READY') = (feedback IS NOT NULL AND ratings IS NOT NULL) "
            "AND (status = 'FAILED') = (failure_reason IS NOT NULL) "
            "AND (status = 'PENDING') = (finished_at IS NULL)",
            name="ck_ai_interview_reviews_outcome",
        ),
        UniqueConstraint("interview_id", name="uq_ai_interview_reviews_interview"),
        ForeignKeyConstraint(
            ["interview_id", "tenant_id", "candidate_id"],
            ["ai_interviews.id", "ai_interviews.tenant_id", "ai_interviews.candidate_id"],
            name="fk_ai_interview_reviews_interview",
            ondelete="CASCADE",
        ),
        Index("ix_ai_interview_reviews_interview", "interview_id", "tenant_id", "candidate_id"),
        Index("ix_ai_interview_reviews_tenant", "tenant_id"),
    )
