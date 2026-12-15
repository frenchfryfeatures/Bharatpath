from datetime import date, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import ForeignKey, Index, SmallInteger, String, Text, UniqueConstraint, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import DateTime

from app.core.db import Base
from app.core.mixins import UUIDPrimaryKey


class ExternalSource(Base, UUIDPrimaryKey):
    __tablename__ = "external_job_sources"

    key: Mapped[str] = mapped_column(String(300), unique=True)
    config: Mapped[dict[str, Any]] = mapped_column(JSONB)
    enabled: Mapped[bool] = mapped_column(default=False)
    version: Mapped[int] = mapped_column(default=1)
    # `domain.company_key` of the company's name: the identity compared with onboarded
    # employers and shared by two boards of one company.
    company_key: Mapped[str] = mapped_column(String(200), default="", server_default="", index=True)
    website: Mapped[str | None] = mapped_column(String(255))
    # Set by `service.refresh_employer_blocks`, never by a request: the company is an
    # approved BharatPath employer, so its jobs are not read and not shown.
    blocked: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    blocked_by: Mapped[str | None] = mapped_column(String(255))
    # Staff decision about a name match: `same` blocks, `different` shows regardless.
    employer_match_override: Mapped[str | None] = mapped_column(String(12))


class ExternalJob(Base, UUIDPrimaryKey):
    __tablename__ = "external_jobs"
    __table_args__ = (
        UniqueConstraint("source_id", "external_id"),
        Index("ix_external_jobs_fingerprint", "fingerprint"),
        Index("ix_external_jobs_apply_key", "apply_key"),
    )

    source_id: Mapped[UUID] = mapped_column(ForeignKey("external_job_sources.id"), index=True)
    external_id: Mapped[str] = mapped_column(String(300))
    title: Mapped[str] = mapped_column(String(300))
    location_search: Mapped[str] = mapped_column(Text)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB)
    content_hash: Mapped[str] = mapped_column(String(64))
    active: Mapped[bool] = mapped_column(default=True)
    review_reason: Mapped[str | None] = mapped_column(String(200))
    moderation: Mapped[str | None] = mapped_column(String(16))
    valid_through: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_verified_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # Two listings with the same fingerprint (company, title, cities) or the same
    # `apply_key` (the page they send people to) are one job. Only a listing from
    # *another* source can hide this one: see `repository.duplicate_of`.
    fingerprint: Mapped[str] = mapped_column(String(40), default="", server_default="")
    apply_key: Mapped[str] = mapped_column(String(40), default="", server_default="")
    rank: Mapped[int] = mapped_column(SmallInteger, default=10, server_default=text("10"))
    first_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # `import` (read from the source) or `manual` (written by staff under that source).
    origin: Mapped[str] = mapped_column(String(8), default="import", server_default="import")
    # Staff changed the text: the nightly read keeps it open but no longer rewrites it.
    admin_edited: Mapped[bool] = mapped_column(default=False, server_default=text("false"))
    # Soft delete. A row removed from the source stays, so the next read cannot bring it back.
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ExternalJobRun(Base, UUIDPrimaryKey):
    __tablename__ = "external_job_runs"

    source_id: Mapped[UUID] = mapped_column(ForeignKey("external_job_sources.id"), index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    found: Mapped[int]
    held: Mapped[int]
    closed: Mapped[int]
    error: Mapped[str | None] = mapped_column(String(200))
    # Postings the source listed that are not in India, and the places we could not place.
    skipped: Mapped[int] = mapped_column(default=0, server_default=text("0"))
    unmatched: Mapped[list[str] | None] = mapped_column(JSONB)


class ExternalJobClick(Base):
    __tablename__ = "external_job_clicks"

    job_id: Mapped[UUID] = mapped_column(ForeignKey("external_jobs.id"), primary_key=True)
    day: Mapped[date] = mapped_column(primary_key=True)
    surface: Mapped[str] = mapped_column(String(16), primary_key=True)
    clicks: Mapped[int]


class ExternalPlace(Base):
    """An Indian city seen on a posting the source said is in India (or added by staff).

    This is how "any city in India" works without a list in the code: the sources
    teach us, and a bare `Lucknow` from a source that states no country is accepted
    once any source has shown it in India."""

    __tablename__ = "external_places"

    name_key: Mapped[str] = mapped_column(String(80), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    origin: Mapped[str] = mapped_column(String(8), default="learned", server_default="learned")
    jobs_seen: Mapped[int] = mapped_column(default=0, server_default=text("0"))
    first_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    last_seen_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
