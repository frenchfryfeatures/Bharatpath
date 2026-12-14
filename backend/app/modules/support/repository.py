"""Support conversations: reads and writes.

**Every candidate-side function takes `user_id`** and filters on it. These
tables are not under RLS (see `models`), so that filter is the isolation; a
test in `tests/integration/test_support.py` holds that no candidate can read
another's thread by id.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.listing import contains
from app.modules.support.domain import CANDIDATE_VISIBLE_EVENTS
from app.modules.support.models import SupportMessage, SupportThread, SupportThreadEvent


# ---------------------------------------------------------------------------
# Writes
# ---------------------------------------------------------------------------
async def insert_thread(
    session: AsyncSession, *, user_id: uuid.UUID, subject: str, topic: str, now: datetime
) -> SupportThread:
    row = SupportThread(
        user_id=user_id,
        subject=subject,
        topic=topic,
        state="OPEN",
        last_message_at=now,
        last_author="USER",
        user_read_at=now,
    )
    session.add(row)
    await session.flush()
    return row


async def insert_message(
    session: AsyncSession,
    *,
    thread_id: uuid.UUID,
    author: str,
    author_id: uuid.UUID,
    body: str,
) -> SupportMessage:
    row = SupportMessage(thread_id=thread_id, author=author, author_id=author_id, body=body)
    session.add(row)
    await session.flush()
    await session.refresh(row, attribute_names=["created_at"])
    return row


async def insert_event(
    session: AsyncSession,
    *,
    thread_id: uuid.UUID,
    kind: str,
    actor: str,
    actor_id: uuid.UUID,
    from_state: str | None = None,
    to_state: str | None = None,
    detail: dict[str, Any] | None = None,
    note: str | None = None,
) -> None:
    session.add(
        SupportThreadEvent(
            thread_id=thread_id,
            kind=kind,
            actor=actor,
            actor_id=actor_id,
            from_state=from_state,
            to_state=to_state,
            detail=detail,
            note=note,
        )
    )
    await session.flush()


async def update_thread(
    session: AsyncSession, *, thread_id: uuid.UUID, **values: Any
) -> SupportThread:
    await session.execute(
        update(SupportThread).where(SupportThread.id == thread_id).values(**values)
    )
    row = await session.get(SupportThread, thread_id, populate_existing=True)
    assert row is not None
    return row


# ---------------------------------------------------------------------------
# The candidate's own
# ---------------------------------------------------------------------------
async def threads_for_user(session: AsyncSession, *, user_id: uuid.UUID) -> list[SupportThread]:
    result = await session.execute(
        select(SupportThread)
        .where(SupportThread.user_id == user_id)
        .order_by(SupportThread.last_message_at.desc(), SupportThread.id.desc())
        .limit(200)
    )
    return list(result.scalars())


async def thread_for_user(
    session: AsyncSession, *, user_id: uuid.UUID, thread_id: uuid.UUID, lock: bool = False
) -> SupportThread | None:
    query = select(SupportThread).where(
        SupportThread.id == thread_id, SupportThread.user_id == user_id
    )
    if lock:
        query = query.with_for_update()
    return (await session.execute(query)).scalar_one_or_none()


async def unread_count_for_user(session: AsyncSession, *, user_id: uuid.UUID) -> int:
    result = await session.execute(
        text(
            "SELECT count(*) FROM support_threads WHERE user_id = :u AND last_author = 'STAFF' "
            "AND (user_read_at IS NULL OR last_message_at > user_read_at)"
        ),
        {"u": str(user_id)},
    )
    return int(result.scalar_one())


async def candidate_history(
    session: AsyncSession, *, thread_id: uuid.UUID
) -> list[SupportThreadEvent]:
    """Only the kinds a candidate is shown, and never the note column's
    words: the filter is in the query, so a staff-only row is never loaded
    on the candidate's side."""
    result = await session.execute(
        select(SupportThreadEvent)
        .where(
            SupportThreadEvent.thread_id == thread_id,
            SupportThreadEvent.kind.in_(sorted(CANDIDATE_VISIBLE_EVENTS)),
        )
        .order_by(SupportThreadEvent.created_at, SupportThreadEvent.id)
    )
    return list(result.scalars())


# ---------------------------------------------------------------------------
# Either side, once the thread was found under the caller's rule
# ---------------------------------------------------------------------------
async def messages(session: AsyncSession, *, thread_id: uuid.UUID) -> list[SupportMessage]:
    result = await session.execute(
        select(SupportMessage)
        .where(SupportMessage.thread_id == thread_id)
        .order_by(SupportMessage.created_at, SupportMessage.id)
    )
    return list(result.scalars())


# ---------------------------------------------------------------------------
# Staff
# ---------------------------------------------------------------------------
async def thread(
    session: AsyncSession, *, thread_id: uuid.UUID, lock: bool = False
) -> SupportThread | None:
    query = select(SupportThread).where(SupportThread.id == thread_id)
    if lock:
        query = query.with_for_update()
    return (await session.execute(query)).scalar_one_or_none()


_QUEUE_COLUMNS = """
    t.id, t.ticket_number, t.priority, t.assigned_to, a.email AS assigned_to_email,
    t.user_id, t.subject, t.topic, t.state, t.created_at, t.last_message_at,
    t.last_author, t.staff_read_at, t.closed_at,
    p.full_name AS candidate_name, u.email AS candidate_email
"""

_QUEUE_FROM = (
    "FROM support_threads t "
    "JOIN users u ON u.id = t.user_id "
    "LEFT JOIN users a ON a.id = t.assigned_to "
    "LEFT JOIN candidate_profiles p ON p.user_id = t.user_id "
)


async def staff_queue(
    session: AsyncSession,
    *,
    states: tuple[str, ...],
    topic: str | None,
    query: str | None,
    exact_email: str | None,
    ticket_number: int | None,
    priority: str | None,
    assigned_to: uuid.UUID | None,
    unassigned: bool,
    before: tuple[datetime, uuid.UUID] | None,
    limit: int,
) -> list[Any]:
    """Newest activity first. `query` matches the subject or the
    candidate's name anywhere; an email matches only whole (`exact_email`),
    so the list cannot spell an address out one character at a time."""
    where = ["t.state = ANY(:states)"]
    params: dict[str, Any] = {"states": list(states), "limit": limit}
    if topic:
        where.append("t.topic = :topic")
        params["topic"] = topic
    if priority:
        where.append("t.priority = :priority")
        params["priority"] = priority
    if unassigned:
        where.append("t.assigned_to IS NULL")
    elif assigned_to is not None:
        where.append("t.assigned_to = :assigned_to")
        params["assigned_to"] = str(assigned_to)
    if query:
        clause = "t.subject ILIKE :q ESCAPE '\\' OR p.full_name ILIKE :q ESCAPE '\\'"
        if ticket_number is not None:
            clause += " OR t.ticket_number = :ticket"
            params["ticket"] = ticket_number
        if exact_email:
            clause += " OR lower(u.email) = :email"
            params["email"] = exact_email
        where.append(f"({clause})")
        params["q"] = contains(query)
    if before is not None:
        where.append("(t.last_message_at, t.id) < (:before_at, :before_id)")
        params["before_at"], params["before_id"] = before[0], str(before[1])
    sql = (
        f"SELECT {_QUEUE_COLUMNS} {_QUEUE_FROM}"
        f"WHERE {' AND '.join(where)} "
        "ORDER BY t.last_message_at DESC, t.id DESC LIMIT :limit"
    )
    return list((await session.execute(text(sql), params)).mappings())


async def staff_thread_row(session: AsyncSession, *, thread_id: uuid.UUID) -> Any | None:
    sql = f"SELECT {_QUEUE_COLUMNS} {_QUEUE_FROM}WHERE t.id = :id"
    return (await session.execute(text(sql), {"id": str(thread_id)})).mappings().first()


async def staff_counts(session: AsyncSession, *, me: uuid.UUID) -> dict[str, int]:
    """What waits on staff: open threads, those with a message unread, and
    the in-play ones nobody owns, the caller owns, or are urgent."""
    row = (
        await session.execute(
            text(
                "SELECT count(*) FILTER (WHERE state = 'OPEN') AS open, "
                "count(*) FILTER (WHERE last_author = 'USER' AND state <> 'CLOSED' AND "
                "(staff_read_at IS NULL OR last_message_at > staff_read_at)) AS unread, "
                "count(*) FILTER (WHERE state <> 'CLOSED' AND assigned_to IS NULL) "
                "AS unassigned, "
                "count(*) FILTER (WHERE state <> 'CLOSED' AND assigned_to = :me) AS mine, "
                "count(*) FILTER (WHERE state <> 'CLOSED' AND priority = 'URGENT') AS urgent "
                "FROM support_threads"
            ),
            {"me": str(me)},
        )
    ).one()
    return {
        "open": int(row.open),
        "unread": int(row.unread),
        "unassigned": int(row.unassigned),
        "mine": int(row.mine),
        "urgent": int(row.urgent),
    }


async def staff_history(session: AsyncSession, *, thread_id: uuid.UUID) -> list[Any]:
    """Every event, with staff's email. The candidate's own events name no
    email: the row says USER, and the console shows the candidate's name."""
    result = await session.execute(
        text(
            "SELECT e.id, e.kind, e.actor, e.actor_id, e.from_state, e.to_state, e.detail, "
            "e.note, e.created_at, "
            "CASE WHEN e.actor = 'STAFF' THEN u.email END AS actor_email "
            "FROM support_thread_events e JOIN users u ON u.id = e.actor_id "
            "WHERE e.thread_id = :t ORDER BY e.created_at, e.id"
        ),
        {"t": str(thread_id)},
    )
    return list(result.mappings())


async def tickets_of_candidate(
    session: AsyncSession, *, user_id: uuid.UUID, limit: int = 50
) -> list[SupportThread]:
    result = await session.execute(
        select(SupportThread)
        .where(SupportThread.user_id == user_id)
        .order_by(SupportThread.created_at.desc(), SupportThread.id.desc())
        .limit(limit)
    )
    return list(result.scalars())


async def emails_of(
    session: AsyncSession, *, user_ids: list[uuid.UUID]
) -> dict[uuid.UUID, str | None]:
    if not user_ids:
        return {}
    result = await session.execute(
        text("SELECT id, email FROM users WHERE id = ANY(:ids)"),
        {"ids": [str(i) for i in user_ids]},
    )
    return {uuid.UUID(str(r.id)): r.email for r in result}
