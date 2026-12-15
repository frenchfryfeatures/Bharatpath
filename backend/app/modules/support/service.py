"""support - business logic (2026-11-26).

A candidate writes to BharatPath support from the app or the web; staff read
and answer from the admin console. Manual by design: nothing here answers on
its own.

* **Candidate side**: every read takes `user_id` from the token, and a
  thread that is not theirs is a 404 (`repository` filters on it -- these
  tables are not under RLS).
* **Staff side**: callers are the admin router's `support.view` and `support.reply`
  routes. The queue page and every open are audited on the request's
  session, ids only; a reply or a close is audited as a write. The text of
  a message never enters an audit row or an event.
* **Events carry ids only**: `support.user_message` tells the staff who hold
  the capability, in-app; `support.staff_replied` tells the candidate,
  in-app and by an email that says only that there is a reply.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import AuditAction, audit_event
from app.core.errors import ConflictError, NotFoundError, ValidationError
from app.core.listing import search_text
from app.core.outbox import emit
from app.core.pagination import clamp_limit, decode_cursor, encode_cursor
from app.core.ratelimit import enforce
from app.core.tenant import TenantContext
from app.modules.access import service as access_service
from app.modules.identity import service as identity_service
from app.modules.integrity import service as integrity_service
from app.modules.support import repository
from app.modules.support.domain import (
    STAFF_REPLY_EVENT,
    SUPPORT_PERMISSION,
    THREAD_STATES,
    USER_MESSAGE_EVENT,
    Author,
    Priority,
    ThreadState,
    Topic,
    parse_ticket_reference,
    state_after_message,
    ticket_reference,
    unread,
)
from app.modules.support.models import SupportMessage, SupportThread
from app.modules.support.schemas import (
    StaffCandidateTicket,
    StaffSupportHistoryItem,
    StaffSupportMessageView,
    StaffSupportThreadDetail,
    StaffSupportThreadRow,
    StaffSupportThreadsPage,
    SupportAgent,
    SupportCounts,
    SupportHistoryItem,
    SupportMessageView,
    SupportThreadDetail,
    SupportThreadsResponse,
    SupportThreadSummary,
)


class SupportThreadNotFoundError(NotFoundError):
    code = "support_thread_not_found"
    title = "Conversation not found"


class SupportAssigneeInvalidError(ValidationError):
    code = "support_assignee_invalid"
    title = "That person does not answer support"


class SupportAlreadyClosedError(ConflictError):
    code = "support_thread_already_closed"
    title = "This conversation is already closed"


def _now(now: datetime | None) -> datetime:
    return now or datetime.now(UTC)


# ---------------------------------------------------------------------------
# The candidate
# ---------------------------------------------------------------------------
def _summary(row: SupportThread) -> SupportThreadSummary:
    return SupportThreadSummary(
        id=row.id,
        ticket_number=row.ticket_number,
        reference=ticket_reference(row.ticket_number),
        subject=row.subject,
        topic=row.topic,
        state=row.state,
        created_at=row.created_at,
        last_message_at=row.last_message_at,
        unread=unread(row.last_message_at, row.last_author, row.user_read_at, reader="USER"),
    )


def _candidate_message(row: SupportMessage) -> SupportMessageView:
    return SupportMessageView(
        id=row.id,
        author="USER" if row.author == "USER" else "SUPPORT",
        body=row.body,
        created_at=row.created_at,
    )


async def _candidate_detail(session: AsyncSession, row: SupportThread) -> SupportThreadDetail:
    messages = await repository.messages(session, thread_id=row.id)
    history = await repository.candidate_history(session, thread_id=row.id)
    return SupportThreadDetail(
        **_summary(row).model_dump(),
        messages=[_candidate_message(m) for m in messages],
        history=[
            SupportHistoryItem(
                kind=e.kind,  # filtered to the visible kinds in the query
                by="YOU" if e.actor == "USER" else "SUPPORT",
                at=e.created_at,
            )
            for e in history
        ],
        closed_at=row.closed_at,
    )


async def my_threads(session: AsyncSession, *, user_id: uuid.UUID) -> SupportThreadsResponse:
    rows = await repository.threads_for_user(session, user_id=user_id)
    items = [_summary(r) for r in rows]
    return SupportThreadsResponse(items=items, unread_count=sum(1 for i in items if i.unread))


async def start_thread(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    topic: Topic,
    subject: str,
    body: str,
    now: datetime | None = None,
) -> SupportThreadDetail:
    await enforce("support.message", subject=str(user_id))
    moment = _now(now)
    row = await repository.insert_thread(
        session, user_id=user_id, subject=subject.strip(), topic=topic, now=moment
    )
    await repository.insert_event(
        session, thread_id=row.id, kind="CREATED", actor="USER", actor_id=user_id, to_state="OPEN"
    )
    message = await repository.insert_message(
        session, thread_id=row.id, author="USER", author_id=user_id, body=body.strip()
    )
    await repository.insert_event(
        session, thread_id=row.id, kind="USER_MESSAGE", actor="USER", actor_id=user_id
    )
    row = await repository.update_thread(
        session,
        thread_id=row.id,
        last_message_at=message.created_at,
        user_read_at=message.created_at,
    )
    await _announce_user_message(session, row, message)
    return await _candidate_detail(session, row)


async def open_my_thread(
    session: AsyncSession, *, user_id: uuid.UUID, thread_id: uuid.UUID, now: datetime | None = None
) -> SupportThreadDetail:
    """Read it, and mark it read."""
    row = await repository.thread_for_user(session, user_id=user_id, thread_id=thread_id)
    if row is None:
        raise SupportThreadNotFoundError()
    row = await repository.update_thread(session, thread_id=row.id, user_read_at=_now(now))
    return await _candidate_detail(session, row)


async def post_my_message(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    thread_id: uuid.UUID,
    body: str,
) -> SupportThreadDetail:
    """A candidate's message hands the turn to staff, and reopens a closed
    thread: "closed" never means "we stopped listening"."""
    await enforce("support.message", subject=str(user_id))
    row = await repository.thread_for_user(session, user_id=user_id, thread_id=thread_id, lock=True)
    if row is None:
        raise SupportThreadNotFoundError()
    was = row.state
    message = await repository.insert_message(
        session, thread_id=row.id, author="USER", author_id=user_id, body=body.strip()
    )
    await _record_message(session, row, "USER", user_id)
    row = await repository.update_thread(
        session,
        thread_id=row.id,
        **_after(row, "USER", message.created_at),
        user_read_at=message.created_at,
    )
    await _record_reopen(session, was, row, "USER", user_id)
    await _announce_user_message(session, row, message)
    return await _candidate_detail(session, row)


async def close_my_thread(
    session: AsyncSession, *, user_id: uuid.UUID, thread_id: uuid.UUID, now: datetime | None = None
) -> SupportThreadDetail:
    """The candidate marks their own ticket solved. Writing again reopens
    it, exactly as after staff close one. Closing a closed one is a 409 so
    the app can say so rather than pretend."""
    row = await repository.thread_for_user(session, user_id=user_id, thread_id=thread_id, lock=True)
    if row is None:
        raise SupportThreadNotFoundError()
    if row.state == "CLOSED":
        raise SupportAlreadyClosedError()
    moment = _now(now)
    await repository.insert_event(
        session,
        thread_id=row.id,
        kind="CLOSED",
        actor="USER",
        actor_id=user_id,
        from_state=row.state,
        to_state="CLOSED",
    )
    row = await repository.update_thread(
        session,
        thread_id=row.id,
        state="CLOSED",
        closed_at=moment,
        closed_by=user_id,
        user_read_at=moment,
    )
    return await _candidate_detail(session, row)


async def _record_message(
    session: AsyncSession, row: SupportThread, author: Author, actor_id: uuid.UUID
) -> None:
    await repository.insert_event(
        session,
        thread_id=row.id,
        kind="USER_MESSAGE" if author == "USER" else "STAFF_REPLY",
        actor=author,
        actor_id=actor_id,
    )


async def _record_reopen(
    session: AsyncSession, was: str, row: SupportThread, actor: Author, actor_id: uuid.UUID
) -> None:
    """A message on a closed ticket reopened it: say so in the history."""
    if was == "CLOSED" and row.state != "CLOSED":
        await repository.insert_event(
            session,
            thread_id=row.id,
            kind="REOPENED",
            actor=actor,
            actor_id=actor_id,
            from_state="CLOSED",
            to_state=row.state,
        )


def _after(row: SupportThread, author: Author, at: datetime) -> dict[str, Any]:
    values: dict[str, Any] = {
        "state": state_after_message(author),
        "last_author": author,
        "last_message_at": at,
    }
    if row.state == "CLOSED":
        values.update(closed_at=None, closed_by=None)
    return values


async def _announce_user_message(
    session: AsyncSession, row: SupportThread, message: SupportMessage
) -> None:
    await emit(
        session,
        event_type=USER_MESSAGE_EVENT,
        aggregate_type="support_thread",
        aggregate_id=row.id,
        payload={"thread_id": str(row.id), "message_id": str(message.id)},
    )


# ---------------------------------------------------------------------------
# Staff
# ---------------------------------------------------------------------------
def _staff_row(row: Any) -> StaffSupportThreadRow:
    return StaffSupportThreadRow(
        id=row["id"],
        ticket_number=row["ticket_number"],
        reference=ticket_reference(row["ticket_number"]),
        priority=row["priority"],
        assigned_to=row["assigned_to"],
        assigned_to_email=row["assigned_to_email"],
        user_id=row["user_id"],
        candidate_name=row["candidate_name"],
        candidate_email=row["candidate_email"],
        subject=row["subject"],
        topic=row["topic"],
        state=row["state"],
        created_at=row["created_at"],
        last_message_at=row["last_message_at"],
        last_author=row["last_author"],
        unread=unread(
            row["last_message_at"], row["last_author"], row["staff_read_at"], reader="STAFF"
        ),
        closed_at=row["closed_at"],
    )


async def staff_queue(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    state: ThreadState | None,
    topic: Topic | None,
    query: str | None,
    cursor: str | None,
    limit: int | None,
    priority: Priority | None = None,
    assignee: str | None = None,
    request_id: str | None = None,
) -> StaffSupportThreadsPage:
    """Newest activity first. Without `state`, the threads still in play
    (OPEN and ANSWERED). Each page is audited: every row names a person.

    `assignee` is ``me``, ``none``, or a staff user id. `query` also finds a
    ticket by its number (``BP-000042``, ``#42``, ``42``)."""
    assigned_to: uuid.UUID | None = None
    unassigned = assignee == "none"
    if assignee == "me":
        assigned_to = ctx.user_id
    elif assignee and not unassigned:
        try:
            assigned_to = uuid.UUID(assignee)
        except ValueError as exc:
            raise SupportAssigneeInvalidError() from exc
    size = clamp_limit(limit)
    before = None
    if cursor:
        raw = decode_cursor(cursor)
        before = (datetime.fromisoformat(raw["at"]), uuid.UUID(raw["id"]))
    states = (state,) if state else tuple(s for s in THREAD_STATES if s != "CLOSED")
    text = search_text(query)
    rows = await repository.staff_queue(
        session,
        states=states,
        topic=topic,
        query=text,
        exact_email=identity_service.normalise_email(text) if text else None,
        ticket_number=parse_ticket_reference(text) if text else None,
        priority=priority,
        assigned_to=assigned_to,
        unassigned=unassigned,
        before=before,
        limit=size + 1,
    )
    await audit_event(
        session,
        action=AuditAction.ADMIN_SUPPORT_QUEUE_LISTED,
        actor_id=ctx.user_id,
        actor_role=ctx.role,
        target_type="support_thread",
        target_id=None,
        request_id=request_id,
        metadata={
            "state": state,
            "topic": topic,
            "priority": priority,
            "assignee": assignee if assignee in ("me", "none") else (assignee and "staff"),
            "searched": text is not None,
        },
    )
    page, more = rows[:size], len(rows) > size
    next_cursor = (
        encode_cursor({"at": page[-1]["last_message_at"].isoformat(), "id": str(page[-1]["id"])})
        if more and page
        else None
    )
    return StaffSupportThreadsPage(items=[_staff_row(r) for r in page], next_cursor=next_cursor)


async def staff_counts(session: AsyncSession, *, ctx: TenantContext) -> SupportCounts:
    return SupportCounts(**await repository.staff_counts(session, me=ctx.user_id))


async def support_agents(session: AsyncSession) -> list[SupportAgent]:
    """Who a ticket can be assigned to: active staff holding `support`."""
    ids = await access_service.staff_holding(session, permission=SUPPORT_PERMISSION)
    emails = await repository.emails_of(session, user_ids=ids)
    agents = [SupportAgent(user_id=i, email=emails.get(i)) for i in ids]
    return sorted(agents, key=lambda a: (a.email or "", str(a.user_id)))


async def _staff_detail(session: AsyncSession, thread_id: uuid.UUID) -> StaffSupportThreadDetail:
    row = await repository.staff_thread_row(session, thread_id=thread_id)
    if row is None:
        raise SupportThreadNotFoundError()
    messages = await repository.messages(session, thread_id=thread_id)
    history = await repository.staff_history(session, thread_id=thread_id)
    others = await repository.tickets_of_candidate(session, user_id=row["user_id"])
    return StaffSupportThreadDetail(
        **_staff_row(row).model_dump(),
        history=[
            StaffSupportHistoryItem(
                id=e["id"],
                kind=e["kind"],
                actor=e["actor"],
                actor_id=e["actor_id"],
                actor_email=e["actor_email"],
                from_state=e["from_state"],
                to_state=e["to_state"],
                detail=e["detail"],
                note=e["note"],
                created_at=e["created_at"],
            )
            for e in history
        ],
        other_tickets=[
            StaffCandidateTicket(
                id=t.id,
                reference=ticket_reference(t.ticket_number),
                subject=t.subject,
                state=t.state,
                created_at=t.created_at,
            )
            for t in others
            if t.id != thread_id
        ],
        messages=[
            StaffSupportMessageView(
                id=m.id,
                author=m.author,
                author_id=m.author_id,
                body=m.body,
                created_at=m.created_at,
            )
            for m in messages
        ],
        live_integrity_signals=await integrity_service.live_signal_counts(
            session, candidate_id=row["user_id"]
        ),
    )


async def _staff_thread(
    session: AsyncSession, thread_id: uuid.UUID, *, lock: bool = False
) -> SupportThread:
    row = await repository.thread(session, thread_id=thread_id, lock=lock)
    if row is None:
        raise SupportThreadNotFoundError()
    return row


async def staff_open(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    thread_id: uuid.UUID,
    request_id: str | None = None,
    now: datetime | None = None,
) -> StaffSupportThreadDetail:
    row = await _staff_thread(session, thread_id)
    await audit_event(
        session,
        action=AuditAction.ADMIN_SUPPORT_THREAD_OPENED,
        actor_id=ctx.user_id,
        actor_role=ctx.role,
        target_type="support_thread",
        target_id=row.id,
        request_id=request_id,
        metadata={"candidate_id": str(row.user_id)},
    )
    # Only whoever can answer clears it: the flag is the team's, not a reader's.
    if ctx.can("support.reply"):
        await repository.update_thread(session, thread_id=row.id, staff_read_at=_now(now))
    return await _staff_detail(session, row.id)


async def staff_reply(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    thread_id: uuid.UUID,
    body: str,
    close: bool,
    request_id: str | None = None,
) -> StaffSupportThreadDetail:
    """Answer the candidate. Replying to a closed thread reopens it as
    ANSWERED; `close` closes it with this reply."""
    row = await _staff_thread(session, thread_id, lock=True)
    was = row.state
    message = await repository.insert_message(
        session, thread_id=row.id, author="STAFF", author_id=ctx.user_id, body=body.strip()
    )
    await _record_message(session, row, "STAFF", ctx.user_id)
    values = _after(row, "STAFF", message.created_at)
    if close:
        values.update(state="CLOSED", closed_at=message.created_at, closed_by=ctx.user_id)
    # Whoever answers an unowned ticket owns it from now on.
    claimed = row.assigned_to is None
    if claimed:
        values["assigned_to"] = ctx.user_id
    updated = await repository.update_thread(
        session, thread_id=row.id, **values, staff_read_at=message.created_at
    )
    if claimed:
        await repository.insert_event(
            session,
            thread_id=row.id,
            kind="ASSIGNED",
            actor="STAFF",
            actor_id=ctx.user_id,
            detail={"from": None, "to": str(ctx.user_id)},
        )
    if close and was != "CLOSED":
        await repository.insert_event(
            session,
            thread_id=row.id,
            kind="CLOSED",
            actor="STAFF",
            actor_id=ctx.user_id,
            from_state=was,
            to_state="CLOSED",
        )
    elif not close:
        await _record_reopen(session, was, updated, "STAFF", ctx.user_id)
    await audit_event(
        session,
        action=AuditAction.SUPPORT_REPLIED,
        actor_id=ctx.user_id,
        actor_role=ctx.role,
        target_type="support_thread",
        target_id=row.id,
        request_id=request_id,
        metadata={"candidate_id": str(row.user_id), "closed": close},
    )
    await emit(
        session,
        event_type=STAFF_REPLY_EVENT,
        aggregate_type="support_thread",
        aggregate_id=row.id,
        payload={
            "thread_id": str(row.id),
            "message_id": str(message.id),
            "user_id": str(row.user_id),
        },
    )
    return await _staff_detail(session, row.id)


async def staff_set_closed(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    thread_id: uuid.UUID,
    closed: bool,
    request_id: str | None = None,
    now: datetime | None = None,
) -> StaffSupportThreadDetail:
    """Close, or reopen, without writing. Idempotent: closing a closed
    thread changes nothing and writes no audit row."""
    row = await _staff_thread(session, thread_id, lock=True)
    if closed == (row.state == "CLOSED"):
        return await _staff_detail(session, row.id)
    if closed:
        values: dict[str, Any] = {
            "state": "CLOSED",
            "closed_at": _now(now),
            "closed_by": ctx.user_id,
        }
    else:
        values = {
            "state": state_after_message("USER" if row.last_author == "USER" else "STAFF"),
            "closed_at": None,
            "closed_by": None,
        }
    await repository.update_thread(session, thread_id=row.id, **values)
    await repository.insert_event(
        session,
        thread_id=row.id,
        kind="CLOSED" if closed else "REOPENED",
        actor="STAFF",
        actor_id=ctx.user_id,
        from_state=row.state,
        to_state=values["state"],
    )
    await audit_event(
        session,
        action=AuditAction.SUPPORT_THREAD_CLOSED if closed else AuditAction.SUPPORT_THREAD_REOPENED,
        actor_id=ctx.user_id,
        actor_role=ctx.role,
        target_type="support_thread",
        target_id=row.id,
        request_id=request_id,
        metadata={"candidate_id": str(row.user_id)},
    )
    return await _staff_detail(session, row.id)


async def staff_update(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    thread_id: uuid.UUID,
    priority: Priority | None,
    assigned_to: uuid.UUID | None,
    unassign: bool,
    request_id: str | None = None,
) -> StaffSupportThreadDetail:
    """Triage: set the priority, assign or unassign. Each change that
    actually changes something is a history row and an audit row; a no-op
    writes neither. An assignee must hold `support.reply`."""
    row = await _staff_thread(session, thread_id, lock=True)
    values: dict[str, Any] = {}
    changes: dict[str, Any] = {}
    if priority is not None and priority != row.priority:
        values["priority"] = priority
        await repository.insert_event(
            session,
            thread_id=row.id,
            kind="PRIORITY_CHANGED",
            actor="STAFF",
            actor_id=ctx.user_id,
            detail={"from": row.priority, "to": priority},
        )
        changes["priority"] = priority
    target: uuid.UUID | None = row.assigned_to
    if unassign:
        target = None
    elif assigned_to is not None:
        if assigned_to not in await access_service.staff_holding(
            session, permission=SUPPORT_PERMISSION
        ):
            raise SupportAssigneeInvalidError()
        target = assigned_to
    if target != row.assigned_to:
        values["assigned_to"] = target
        await repository.insert_event(
            session,
            thread_id=row.id,
            kind="ASSIGNED",
            actor="STAFF",
            actor_id=ctx.user_id,
            detail={
                "from": str(row.assigned_to) if row.assigned_to else None,
                "to": str(target) if target else None,
            },
        )
        changes["assigned_to"] = str(target) if target else None
    if values:
        await repository.update_thread(session, thread_id=row.id, **values)
        await audit_event(
            session,
            action=AuditAction.SUPPORT_THREAD_UPDATED,
            actor_id=ctx.user_id,
            actor_role=ctx.role,
            target_type="support_thread",
            target_id=row.id,
            request_id=request_id,
            metadata={"candidate_id": str(row.user_id), **changes},
        )
    return await _staff_detail(session, row.id)


async def staff_add_note(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    thread_id: uuid.UUID,
    note: str,
    request_id: str | None = None,
) -> StaffSupportThreadDetail:
    """An internal note: staff's words to each other about this ticket. The
    candidate never sees it, and it changes nothing about whose turn it is.
    Audited as a write, without the words."""
    row = await _staff_thread(session, thread_id, lock=True)
    await repository.insert_event(
        session,
        thread_id=row.id,
        kind="NOTE",
        actor="STAFF",
        actor_id=ctx.user_id,
        note=note.strip(),
    )
    await audit_event(
        session,
        action=AuditAction.SUPPORT_NOTE_ADDED,
        actor_id=ctx.user_id,
        actor_role=ctx.role,
        target_type="support_thread",
        target_id=row.id,
        request_id=request_id,
        metadata={"candidate_id": str(row.user_id)},
    )
    return await _staff_detail(session, row.id)


__all__ = [
    "SupportAlreadyClosedError",
    "SupportAssigneeInvalidError",
    "SupportThreadNotFoundError",
    "close_my_thread",
    "my_threads",
    "open_my_thread",
    "post_my_message",
    "staff_add_note",
    "staff_counts",
    "staff_open",
    "staff_queue",
    "staff_reply",
    "staff_set_closed",
    "staff_update",
    "start_thread",
    "support_agents",
]
