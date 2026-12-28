"""candidate - SQLAlchemy ORM models

Candidate profile, settings, language preference.

Every tenant-scoped table carries `tenant_id` and an RLS policy.
Money is stored as integer minor units (paise) - never a float.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class CandidateProfile(Base):
    """What a candidate tells us about themselves that a CV does not.

    Today that is **where they are**: the location filter in masked search
    (SRS 1.14.1) needs one, and nothing else in the schema has it -- Layer 1
    extracts no location, and adding one to the extraction would change the
    prompt version and so every score. Declared by the candidate, optional,
    and changeable at any time.

    One row per candidate, keyed on the user. No `tenant_id`: a candidate
    belongs to no tenant.

    **Employers see this row's city and state on a masked card**, which is why
    `domain.normalise_city` refuses digits and `@`, and why there is no address
    or PIN code column.
    """

    __tablename__ = "candidate_profiles"

    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    #: Asked at sign-up. The masked card and the reveal both show it -- the
    #: one identifying field a card may carry (`ALLOWED_IDENTIFYING` in
    #: `test_masked_candidate.py`). Never guessed from a CV.
    full_name: Mapped[str | None] = mapped_column(String(200))
    city: Mapped[str | None] = mapped_column(String(100))
    #: A code from `app.core.reference.INDIAN_STATES`.
    state_code: Mapped[str | None] = mapped_column(String(2))
    primary_resume_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("resume_versions.id", ondelete="SET NULL"),
        index=True,
    )
    approved_version_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("resume_versions.id", ondelete="SET NULL"), index=True
    )
    profile_percent: Mapped[int | None]
    career: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default="{}")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    __table_args__ = (
        # Trigram, so the city filter's contains-match ("pun" finds "Pune",
        # "Pimpri-Chinchwad" is found by "chinch") is an index scan. pg_trgm is
        # created with the database (scripts/init_db_extensions.sql).
        Index(
            "ix_candidate_profiles_city_trgm",
            "city",
            postgresql_using="gin",
            postgresql_ops={"city": "gin_trgm_ops"},
        ),
        Index("ix_candidate_profiles_state", "state_code"),
        # Part of a name, in the console's lists (2026-10-21).
        Index(
            "ix_candidate_profiles_full_name_trgm",
            "full_name",
            postgresql_using="gin",
            postgresql_ops={"full_name": "gin_trgm_ops"},
        ),
    )


class PersonalCode(Base):
    """Public invite, separate from the tenant credential in referral_codes."""

    __tablename__ = "personal_codes"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True)


class ReferralJourney(Base):
    __tablename__ = "referral_journeys"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    referrer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    referred_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"), unique=True)
    clicked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
    registered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), index=True)
    utm_source: Mapped[str | None] = mapped_column(String(128))
    utm_medium: Mapped[str | None] = mapped_column(String(128))
    utm_campaign: Mapped[str | None] = mapped_column(String(128))
    utm_content: Mapped[str | None] = mapped_column(String(128))
    utm_term: Mapped[str | None] = mapped_column(String(128))

    __table_args__ = (
        CheckConstraint("referrer_id <> referred_id", name="ck_referral_other_user"),
        CheckConstraint(
            "(registered_at IS NULL) = (referred_id IS NULL) AND "
            "(registered_at IS NULL OR started_at IS NOT NULL)",
            name="ck_referral_registration",
        ),
        Index("ix_referral_history", "referrer_id", "registered_at", "id"),
    )


class ReferralReward(Base):
    """The first real settlement, including a zero-point settlement while paused."""

    __tablename__ = "referral_rewards"

    referred_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    referrer_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    payment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("payments.id"), unique=True)
    paid_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    points: Mapped[int]
    __table_args__ = (
        CheckConstraint(
            "referrer_id <> referred_id AND points BETWEEN 0 AND 1000000", name="ck_referral_reward"
        ),
    )
