"""jobs - SQLAlchemy ORM models.

Composer, validation, publish gate, lifecycle.

Two constraints that are business rules expressed as database rules:

* **Salary range is mandatory** (PRD 5.2). NOT NULL, plus a check that max is
  not below min.
* **No job reaches PUBLISHED without approved KYB** (invariant 8). Enforced by
  a Postgres trigger in the Alembic baseline as well as the domain service, so
  a direct repository call still fails.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.core.mixins import TenantScoped, Timestamps, UUIDPrimaryKey

# SRS 1.20.6
JOB_STATES = ("DRAFT", "PUBLISHED", "PAUSED", "CLOSED")


class Job(Base, UUIDPrimaryKey, TenantScoped, Timestamps):
    __tablename__ = "jobs"

    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    skills: Mapped[list[str]] = mapped_column(
        JSONB, default=list, server_default=text("'[]'::jsonb"), nullable=False
    )
    location: Mapped[str | None] = mapped_column(String(255))
    work_mode: Mapped[str | None] = mapped_column(String(24))
    experience_min_months: Mapped[int | None] = mapped_column(Integer)

    # Money is integer minor units (paise). Never a float.
    salary_min_minor: Mapped[int] = mapped_column(Integer, nullable=False)
    salary_max_minor: Mapped[int] = mapped_column(Integer, nullable=False)

    # A threshold below the base is meaningless - every candidate has at least
    # 700 - so the range is constrained to the live part of the scale.
    min_score: Mapped[int | None] = mapped_column(Integer)

    #: The rest of the posting -- openings, responsibilities, education,
    #: interview rounds, screening questions -- as one document validated by
    #: `jobs.details.JobDetails`. Read whole and shown whole; nothing searches
    #: inside it except the board's `settings.visibility` predicate.
    details: Mapped[dict[str, Any]] = mapped_column(
        JSONB, default=dict, server_default=text("'{}'::jsonb"), nullable=False
    )

    editor_state: Mapped[dict[str, Any]] = mapped_column(
        JSONB, default=dict, server_default=text("'{}'::jsonb"), nullable=False
    )

    @property
    def incomplete(self) -> bool:
        return bool(self.editor_state.get("incomplete"))

    @property
    def missing_pay(self) -> list[str]:
        return list(self.editor_state.get("missing_pay", []))

    @property
    def history(self) -> list[dict[str, Any]]:
        return list(self.editor_state.get("history", []))

    status: Mapped[str] = mapped_column(String(16), default="DRAFT", nullable=False)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint(
            "status IN ('DRAFT', 'PUBLISHED', 'PAUSED', 'CLOSED')",
            name="ck_jobs_status",
        ),
        CheckConstraint("salary_max_minor >= salary_min_minor", name="ck_jobs_salary_range"),
        CheckConstraint("salary_min_minor >= 0", name="ck_jobs_salary_non_negative"),
        CheckConstraint(
            "min_score IS NULL OR min_score BETWEEN 700 AND 990",
            name="ck_jobs_min_score_range",
        ),
        # The candidate board pages on (published_at, id). The trigger
        # `trg_stamp_published_at` fills it; this holds it.
        CheckConstraint(
            "status <> 'PUBLISHED' OR published_at IS NOT NULL",
            name="ck_jobs_published_at",
        ),
        # The target of `applications (job_id, tenant_id)`, so an application
        # can only ever be filed under the tenant that owns its job.
        UniqueConstraint("id", "tenant_id", name="uq_jobs_id_tenant"),
        Index(
            "ix_jobs_published",
            "status",
            "published_at",
            postgresql_where="status = 'PUBLISHED'",
        ),
        Index("ix_jobs_tenant_status", "tenant_id", "status"),
    )


class SavedJob(Base, UUIDPrimaryKey):
    """A job a candidate bookmarked from the board (2026-12-01).

    The candidate's own list, never an employer's: no `tenant_id`, nothing
    an organisation can read, and no signal that reaches discovery or
    scoring. RLS (migration 0033) shows a row to its candidate alone, lets
    them save only a job that accepts applications, and widens the board
    policy so a saved job that later closes keeps its title on their list.
    Erased with the person (`privacy/domain.py`).
    """

    __tablename__ = "saved_jobs"

    candidate_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    job_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("jobs.id", ondelete="CASCADE"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()"), nullable=False
    )

    __table_args__ = (
        UniqueConstraint("candidate_id", "job_id", name="uq_saved_jobs_candidate_job"),
        Index("ix_saved_jobs_candidate_created", "candidate_id", "created_at", "id"),
        Index("ix_saved_jobs_job_id", "job_id"),
    )


class JobExposure(Base, UUIDPrimaryKey):
    """One result sent. Only a client visibility receipt makes it an impression."""

    __tablename__ = "job_exposures"
    __table_args__ = (
        Index("ix_job_exposure_owner", "candidate_id", "created_at"),
        Index("ix_job_exposure_expiry", "created_at"),
        Index("ix_job_exposure_listing", "listing_id"),
    )
    candidate_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    listing_id: Mapped[uuid.UUID | None]
    company_key: Mapped[str] = mapped_column(String(80))
    batch_id: Mapped[uuid.UUID]
    position: Mapped[int]
    surface: Mapped[str] = mapped_column(String(32))
    version: Mapped[str] = mapped_column(String(32))
    external: Mapped[bool]
    features: Mapped[dict[str, Any]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
    seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    feedback: Mapped[str | None] = mapped_column(String(20))


class JobVector(Base):
    """Public listing embeddings only. Text is portable to Postgres without pgvector."""

    __tablename__ = "job_vectors"
    listing_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    digest: Mapped[str] = mapped_column(String(64))
    embedding: Mapped[str] = mapped_column(Text)
    indexed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=text("now()")
    )
