"""Support conversations (2026-11-26).

**Not under RLS**, like `dsr_requests` and `application_messages`: a
candidate binds no tenant, and staff read across every candidate. Isolation
is the query: every candidate-side read in `repository` takes the caller's
`user_id`, from the token and never from the request, and staff reach these
tables only through console routes guarded by the `support.view` and `support.reply` permissions.

Both tables are personal data (the person's own words) and are erased with
them (`privacy/domain.py`, `erase_candidate` from 0029).
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Identity,
    Index,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.core.mixins import Timestamps, UUIDPrimaryKey
from app.modules.support.domain import (
    AUTHORS,
    EVENT_KINDS,
    MAX_BODY,
    MAX_NOTE,
    MAX_SUBJECT,
    PRIORITIES,
    THREAD_STATES,
    TOPICS,
)


def _in(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


class SupportThread(Base, UUIDPrimaryKey, Timestamps):
    __tablename__ = "support_threads"

    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    subject: Mapped[str] = mapped_column(String(MAX_SUBJECT), nullable=False)
    topic: Mapped[str] = mapped_column(String(16), nullable=False)
    state: Mapped[str] = mapped_column(String(16), nullable=False, default="OPEN")
    last_message_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    last_author: Mapped[str] = mapped_column(String(8), nullable=False)
    #: When each side last opened it; drives "unread" on both sides.
    user_read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    staff_read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_by: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT")
    )
    #: The ticket number people quote, ``BP-000042`` (2026-11-27). Issued by
    #: the database, never by the application, so two tickets cannot share one.
    ticket_number: Mapped[int] = mapped_column(
        BigInteger, Identity(always=True), nullable=False, unique=True
    )
    #: Staff's triage, never shown to the candidate.
    priority: Mapped[str] = mapped_column(String(8), nullable=False, server_default="NORMAL")
    #: The member of staff who owns it, or nobody yet.
    assigned_to: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT")
    )

    __table_args__ = (
        CheckConstraint(_in("topic", TOPICS), name="ck_support_threads_topic"),
        CheckConstraint(_in("priority", PRIORITIES), name="ck_support_threads_priority"),
        Index("ix_support_threads_assigned_to", "assigned_to"),
        CheckConstraint(_in("state", THREAD_STATES), name="ck_support_threads_state"),
        CheckConstraint(_in("last_author", AUTHORS), name="ck_support_threads_last_author"),
        CheckConstraint(
            f"char_length(btrim(subject)) BETWEEN 1 AND {MAX_SUBJECT}",
            name="ck_support_threads_subject",
        ),
        # Closed means closed by someone, at a time.
        CheckConstraint(
            "(state = 'CLOSED') = (closed_at IS NOT NULL AND closed_by IS NOT NULL)",
            name="ck_support_threads_closed",
        ),
        Index("ix_support_threads_user_id", "user_id"),
        Index("ix_support_threads_queue", "state", "last_message_at"),
        Index("ix_support_threads_closed_by", "closed_by"),
    )


class SupportMessage(Base, UUIDPrimaryKey):
    __tablename__ = "support_messages"

    thread_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("support_threads.id", ondelete="CASCADE"), nullable=False
    )
    author: Mapped[str] = mapped_column(String(8), nullable=False)
    author_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.clock_timestamp()
    )

    __table_args__ = (
        CheckConstraint(_in("author", AUTHORS), name="ck_support_messages_author"),
        CheckConstraint(
            f"char_length(btrim(body)) BETWEEN 1 AND {MAX_BODY}",
            name="ck_support_messages_body",
        ),
        Index("ix_support_messages_thread", "thread_id", "created_at"),
        Index("ix_support_messages_author_id", "author_id"),
    )


class SupportThreadEvent(Base, UUIDPrimaryKey):
    """A ticket's history (2026-11-27): append-only, one row per thing that
    happened. The app role holds no UPDATE or DELETE (0031).

    A ``NOTE`` carries `note`, staff's words about the person that were never
    written to them; it is never shown to the candidate
    (`domain.CANDIDATE_VISIBLE_EVENTS`)."""

    __tablename__ = "support_thread_events"

    thread_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("support_threads.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(24), nullable=False)
    actor: Mapped[str] = mapped_column(String(8), nullable=False)
    actor_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    from_state: Mapped[str | None] = mapped_column(String(16))
    to_state: Mapped[str | None] = mapped_column(String(16))
    #: For PRIORITY_CHANGED and ASSIGNED: ``{"from": ..., "to": ...}``.
    detail: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.clock_timestamp()
    )

    __table_args__ = (
        CheckConstraint(_in("kind", EVENT_KINDS), name="ck_support_thread_events_kind"),
        CheckConstraint(_in("actor", AUTHORS), name="ck_support_thread_events_actor"),
        # Words only on a note, and a note always has words.
        CheckConstraint(
            f"(kind = 'NOTE') = (note IS NOT NULL) AND "
            f"(note IS NULL OR char_length(btrim(note)) BETWEEN 1 AND {MAX_NOTE})",
            name="ck_support_thread_events_note",
        ),
        Index("ix_support_thread_events_thread", "thread_id", "created_at"),
        Index("ix_support_thread_events_actor_id", "actor_id"),
    )
