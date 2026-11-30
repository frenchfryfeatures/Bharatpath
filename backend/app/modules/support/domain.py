"""Support conversations: a candidate writes to us, staff answer (2026-11-26).

Pure rules only. A conversation is a thread of messages between one
candidate and "BharatPath support". It is manual: nobody and nothing answers
but a member of staff, from the admin console.

**Whose turn it is decides the state**, so nobody sets it by hand except to
close:

* ``OPEN`` -- the candidate wrote last; staff owe an answer.
* ``ANSWERED`` -- staff wrote last; the candidate may reply or leave it.
* ``CLOSED`` -- staff closed it. The candidate writing again reopens it,
  because "closed" must never mean "we stopped listening".

**A candidate never learns which member of staff wrote.** Messages say
``SUPPORT`` to them; staff see who.
"""

from __future__ import annotations

from typing import Final, Literal

Topic = Literal["PROFILE_REVIEW", "APPLICATION", "PAYMENT", "ACCOUNT", "OTHER"]
TOPICS: Final[tuple[Topic, ...]] = ("PROFILE_REVIEW", "APPLICATION", "PAYMENT", "ACCOUNT", "OTHER")

ThreadState = Literal["OPEN", "ANSWERED", "CLOSED"]
THREAD_STATES: Final[tuple[ThreadState, ...]] = ("OPEN", "ANSWERED", "CLOSED")

Author = Literal["USER", "STAFF"]
AUTHORS: Final[tuple[Author, ...]] = ("USER", "STAFF")

MAX_SUBJECT: Final = 120
MAX_BODY: Final = 4000
MAX_NOTE: Final = 2000

#: How urgent staff judge a ticket (2026-11-27). Staff set it; a candidate
#: never sees it, so it can never read as "you matter less".
Priority = Literal["LOW", "NORMAL", "HIGH", "URGENT"]
PRIORITIES: Final[tuple[Priority, ...]] = ("LOW", "NORMAL", "HIGH", "URGENT")

#: The roles that answer support: the console's `support` capability. A
#: ticket is assigned only to one of them; a test holds the two equal.
SUPPORT_STAFF_ROLES: Final = frozenset({"PLATFORM_ADMIN", "SUPPORT_AGENT"})

#: A ticket's history (2026-11-27), one append-only row per thing that
#: happened to it. Messages are their own rows; the history says *that*
#: someone wrote, so the timeline reads in order without repeating words.
EventKind = Literal[
    "CREATED",
    "USER_MESSAGE",
    "STAFF_REPLY",
    "CLOSED",
    "REOPENED",
    "PRIORITY_CHANGED",
    "ASSIGNED",
    "NOTE",
]
EVENT_KINDS: Final[tuple[EventKind, ...]] = (
    "CREATED",
    "USER_MESSAGE",
    "STAFF_REPLY",
    "CLOSED",
    "REOPENED",
    "PRIORITY_CHANGED",
    "ASSIGNED",
    "NOTE",
)

#: **The only history a candidate is shown.** Priority, assignment and
#: internal notes are staff's working state: a NOTE holds words about the
#: person that were never written to them. An allow-list, so a new kind stays
#: staff-only until somebody decides otherwise.
CANDIDATE_VISIBLE_EVENTS: Final[frozenset[EventKind]] = frozenset({"CREATED", "CLOSED", "REOPENED"})


def ticket_reference(number: int) -> str:
    """What a person reads out on the phone: ``BP-000042``."""
    return f"BP-{number:06d}"


def parse_ticket_reference(text: str) -> int | None:
    """``BP-000042``, ``bp42``, ``#42`` or ``42`` -> 42; anything else None."""
    cleaned = text.strip().upper().lstrip("#")
    if cleaned.startswith("BP"):
        cleaned = cleaned[2:].lstrip("-").strip()
    if not (cleaned.isascii() and cleaned.isdigit()) or len(cleaned) > 12:
        return None
    return int(cleaned)


#: Raised by the candidate's first message, read by staff in their inbox.
USER_MESSAGE_EVENT: Final = "support.user_message"
#: Raised by a staff reply, read by the candidate (in-app and email).
STAFF_REPLY_EVENT: Final = "support.staff_replied"


def state_after_message(author: Author) -> ThreadState:
    """Whoever wrote last hands the turn to the other side. A candidate's
    message reopens a closed thread."""
    return "OPEN" if author == "USER" else "ANSWERED"


def unread(last_message_at: object, last_author: str, read_at: object, *, reader: Author) -> bool:
    """Whether the other side wrote since `reader` last opened the thread."""
    if last_author == reader:
        return False
    if read_at is None:
        return True
    return bool(last_message_at > read_at)  # type: ignore[operator]
