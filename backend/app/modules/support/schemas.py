"""support - Pydantic request/response DTOs.

**The candidate's view never names a member of staff**: a message has
`author` USER or SUPPORT and nothing else. Staff schemas carry who wrote
(`author_id`) and the candidate's name and email, which the console already
shows on a person's page.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import Field, field_validator

from app.core.schemas import ApiSchema
from app.modules.support.domain import (
    MAX_BODY,
    MAX_NOTE,
    MAX_SUBJECT,
    EventKind,
    Priority,
    ThreadState,
    Topic,
)


def _not_blank(value: str) -> str:
    stripped = value.strip()
    if not stripped:
        raise ValueError("must not be blank")
    return stripped


# ---------------------------------------------------------------------------
# The candidate
# ---------------------------------------------------------------------------
class StartThreadRequest(ApiSchema):
    topic: Topic = "OTHER"
    subject: str = Field(min_length=1, max_length=MAX_SUBJECT)
    body: str = Field(min_length=1, max_length=MAX_BODY)

    _subject = field_validator("subject")(_not_blank)
    _body = field_validator("body")(_not_blank)


class PostMessageRequest(ApiSchema):
    body: str = Field(min_length=1, max_length=MAX_BODY)

    _body = field_validator("body")(_not_blank)


class SupportMessageView(ApiSchema):
    id: uuid.UUID
    #: USER is the candidate; SUPPORT is BharatPath, never a named person.
    author: Literal["USER", "SUPPORT"]
    body: str
    created_at: datetime


class SupportHistoryItem(ApiSchema):
    """A state change the candidate is shown: opened, closed, reopened.
    Never priority, assignment or an internal note."""

    kind: Literal["CREATED", "CLOSED", "REOPENED"]
    #: YOU or SUPPORT, never a named person.
    by: Literal["YOU", "SUPPORT"]
    at: datetime


class SupportThreadSummary(ApiSchema):
    id: uuid.UUID
    #: The number to quote, and its printed form ``BP-000042``.
    ticket_number: int
    reference: str
    subject: str
    topic: Topic
    state: ThreadState
    created_at: datetime
    last_message_at: datetime
    #: Support wrote since the candidate last opened it.
    unread: bool


class SupportThreadsResponse(ApiSchema):
    items: list[SupportThreadSummary]
    unread_count: int


class SupportThreadDetail(SupportThreadSummary):
    messages: list[SupportMessageView]
    history: list[SupportHistoryItem]
    closed_at: datetime | None


# ---------------------------------------------------------------------------
# Staff
# ---------------------------------------------------------------------------
class StaffSupportThreadRow(ApiSchema):
    id: uuid.UUID
    ticket_number: int
    reference: str
    priority: Priority
    assigned_to: uuid.UUID | None
    assigned_to_email: str | None
    user_id: uuid.UUID
    candidate_name: str | None
    candidate_email: str | None
    subject: str
    topic: Topic
    state: ThreadState
    created_at: datetime
    last_message_at: datetime
    last_author: Literal["USER", "STAFF"]
    #: The candidate wrote since staff last opened it.
    unread: bool
    closed_at: datetime | None


class StaffSupportThreadsPage(ApiSchema):
    items: list[StaffSupportThreadRow]
    next_cursor: str | None


class StaffSupportMessageView(ApiSchema):
    id: uuid.UUID
    author: Literal["USER", "STAFF"]
    author_id: uuid.UUID
    body: str
    created_at: datetime


class StaffCandidateTicket(ApiSchema):
    id: uuid.UUID
    reference: str
    subject: str
    state: ThreadState
    created_at: datetime


class StaffSupportHistoryItem(ApiSchema):
    id: uuid.UUID
    kind: EventKind
    actor: Literal["USER", "STAFF"]
    actor_id: uuid.UUID
    #: Staff's email; for the candidate's own events, None (the row says USER).
    actor_email: str | None
    from_state: ThreadState | None
    to_state: ThreadState | None
    detail: dict[str, str | None] | None
    #: An internal note's words. Staff only.
    note: str | None
    created_at: datetime


class StaffSupportThreadDetail(StaffSupportThreadRow):
    messages: list[StaffSupportMessageView]
    history: list[StaffSupportHistoryItem]
    #: Every ticket this candidate has raised, newest first, so whoever
    #: answers sees what came before.
    other_tickets: list[StaffCandidateTicket]
    #: OPEN or CONFIRMED integrity signals on the candidate, by severity, so
    #: whoever answers a "my profile is under review" message sees why.
    live_integrity_signals: dict[str, int]


class StaffUpdateTicketRequest(ApiSchema):
    """Triage: either field, or both. `assigned_to: null` unassigns; leave
    the field out to keep it."""

    priority: Priority | None = None
    assigned_to: uuid.UUID | None = None
    unassign: bool = False


class StaffNoteRequest(ApiSchema):
    note: str = Field(min_length=1, max_length=MAX_NOTE)

    _note = field_validator("note")(_not_blank)


class SupportAgent(ApiSchema):
    user_id: uuid.UUID
    email: str | None


class StaffReplyRequest(ApiSchema):
    body: str = Field(min_length=1, max_length=MAX_BODY)
    #: Close the thread with this reply.
    close: bool = False

    _body = field_validator("body")(_not_blank)


class SupportCounts(ApiSchema):
    open: int
    unread: int
    #: Still in play (not CLOSED) and nobody owns it.
    unassigned: int
    #: Still in play and assigned to whoever asked.
    mine: int
    urgent: int
