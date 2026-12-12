from datetime import date, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import ForeignKey, String, Text, UniqueConstraint, func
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


class ExternalJob(Base, UUIDPrimaryKey):
    __tablename__ = "external_jobs"
    __table_args__ = (UniqueConstraint("source_id", "external_id"),)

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


class ExternalJobRun(Base, UUIDPrimaryKey):
    __tablename__ = "external_job_runs"

    source_id: Mapped[UUID] = mapped_column(ForeignKey("external_job_sources.id"), index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    found: Mapped[int]
    held: Mapped[int]
    closed: Mapped[int]
    error: Mapped[str | None] = mapped_column(String(200))


class ExternalJobClick(Base):
    __tablename__ = "external_job_clicks"

    job_id: Mapped[UUID] = mapped_column(ForeignKey("external_jobs.id"), primary_key=True)
    day: Mapped[date] = mapped_column(primary_key=True)
    surface: Mapped[str] = mapped_column(String(16), primary_key=True)
    clicks: Mapped[int]
