"""Support conversations: a candidate writes, staff answer (2026-11-26)."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import text

from tests.conftest import _seed_url, sessions
from tests.integration.test_admin_console import _audit_rows, _staff

THREADS = "/api/v1/candidate/support/threads"
STAFF = "/api/v1/admin/support/threads"


async def _candidate(mint_token: Any) -> dict[str, Any]:
    user_id, subject = uuid.uuid4(), f"local-support-{uuid.uuid4()}"
    email = f"cand-{uuid.uuid4().hex[:10]}@example.test"
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "INSERT INTO users (id, cognito_sub, pool, email, status, locale) "
                "VALUES (:u, :s, 'CANDIDATE', :e, 'ACTIVE', 'en')"
            ),
            {"u": str(user_id), "s": subject, "e": email},
        )
    headers, _ = mint_token(pool="CANDIDATE", subject=subject, email=email)
    return {"id": user_id, "headers": headers, "email": email}


async def _events(event_type: str, thread_id: str) -> int:
    async with sessions(_seed_url())() as session:
        return int(
            await session.scalar(
                text("SELECT count(*) FROM outbox WHERE event_type = :t AND aggregate_id = :a"),
                {"t": event_type, "a": thread_id},
            )
        )


async def test_a_conversation_from_first_message_to_reply_and_close(
    client: Any, mint_token: Any
) -> None:
    me = await _candidate(mint_token)
    staff = await _staff(mint_token, role="SUPPORT_AGENT")

    started = await client.post(
        THREADS,
        json={
            "topic": "PROFILE_REVIEW",
            "subject": "  I can't apply to jobs  ",
            "body": "It says my profile is under review.",
        },
        headers=me["headers"],
    )
    assert started.status_code == 201, started.text
    thread = started.json()
    assert thread["subject"] == "I can't apply to jobs"
    assert thread["state"] == "OPEN" and thread["unread"] is False
    assert [m["author"] for m in thread["messages"]] == ["USER"]
    assert await _events("support.user_message", thread["id"]) == 1

    # Staff see it in the queue, unread, with the person's name and email.
    queue = await client.get(STAFF, params={"q": me["email"]}, headers=staff["headers"])
    assert queue.status_code == 200, queue.text
    [row] = [r for r in queue.json()["items"] if r["id"] == thread["id"]]
    assert row["unread"] is True and row["candidate_email"] == me["email"]

    opened = await client.get(f"{STAFF}/{thread['id']}", headers=staff["headers"])
    assert opened.status_code == 200
    assert opened.json()["unread"] is False
    assert "live_integrity_signals" in opened.json()
    assert await _audit_rows("admin_support_thread_opened", staff["user_id"], thread["id"]) == 1

    reply = await client.post(
        f"{STAFF}/{thread['id']}/reply",
        json={"body": "We're looking at it now.", "close": True},
        headers=staff["headers"],
    )
    assert reply.status_code == 200, reply.text
    assert reply.json()["state"] == "CLOSED"
    assert await _events("support.staff_replied", thread["id"]) == 1

    # The candidate sees "SUPPORT", never who.
    mine = await client.get(THREADS, headers=me["headers"])
    assert mine.json()["unread_count"] == 1
    read = await client.get(f"{THREADS}/{thread['id']}", headers=me["headers"])
    body = read.json()
    assert [m["author"] for m in body["messages"]] == ["USER", "SUPPORT"]
    assert str(staff["user_id"]) not in read.text
    assert (await client.get(THREADS, headers=me["headers"])).json()["unread_count"] == 0

    # Writing again reopens a closed conversation.
    again = await client.post(
        f"{THREADS}/{thread['id']}/messages", json={"body": "Thanks!"}, headers=me["headers"]
    )
    assert again.status_code == 201
    assert again.json()["state"] == "OPEN"


async def test_a_candidate_cannot_read_someone_elses_conversation(
    client: Any, mint_token: Any
) -> None:
    owner, other = await _candidate(mint_token), await _candidate(mint_token)
    thread = (
        await client.post(
            THREADS, json={"subject": "Payment", "body": "Charged twice"}, headers=owner["headers"]
        )
    ).json()
    for response in (
        await client.get(f"{THREADS}/{thread['id']}", headers=other["headers"]),
        await client.post(
            f"{THREADS}/{thread['id']}/messages", json={"body": "hi"}, headers=other["headers"]
        ),
    ):
        assert response.status_code == 404
        assert response.json()["code"] == "support_thread_not_found"
    assert (await client.get(THREADS, headers=other["headers"])).json()["items"] == []


async def test_a_blank_message_is_refused(client: Any, mint_token: Any) -> None:
    me = await _candidate(mint_token)
    response = await client.post(
        THREADS, json={"subject": "   ", "body": "x"}, headers=me["headers"]
    )
    assert response.status_code == 422


async def test_closing_and_reopening_without_writing(client: Any, mint_token: Any) -> None:
    me = await _candidate(mint_token)
    staff = await _staff(mint_token)
    thread = (
        await client.post(THREADS, json={"subject": "Hi", "body": "Hello"}, headers=me["headers"])
    ).json()
    closed = await client.post(f"{STAFF}/{thread['id']}/close", headers=staff["headers"])
    assert closed.json()["state"] == "CLOSED"
    again = await client.post(f"{STAFF}/{thread['id']}/close", headers=staff["headers"])
    assert again.json()["state"] == "CLOSED"
    assert await _audit_rows("support_thread_closed", staff["user_id"], thread["id"]) == 1
    reopened = await client.post(f"{STAFF}/{thread['id']}/reopen", headers=staff["headers"])
    assert reopened.json()["state"] == "OPEN"


async def test_a_candidate_cannot_reach_the_staff_side(client: Any, mint_token: Any) -> None:
    me = await _candidate(mint_token)
    assert (await client.get(STAFF, headers=me["headers"])).status_code == 403


async def test_a_ticket_has_a_number_and_a_history_the_candidate_can_follow(
    client: Any, mint_token: Any
) -> None:
    me = await _candidate(mint_token)
    staff = await _staff(mint_token, role="SUPPORT_AGENT")
    first = (
        await client.post(THREADS, json={"subject": "One", "body": "a"}, headers=me["headers"])
    ).json()
    second = (
        await client.post(THREADS, json={"subject": "Two", "body": "b"}, headers=me["headers"])
    ).json()
    assert second["ticket_number"] > first["ticket_number"]
    assert first["reference"] == f"BP-{first['ticket_number']:06d}"
    assert [h["kind"] for h in first["history"]] == ["CREATED"]
    assert first["history"][0]["by"] == "YOU"

    # Staff answer and close; the candidate sees it closed "by SUPPORT".
    await client.post(
        f"{STAFF}/{first['id']}/reply",
        json={"body": "Done", "close": True},
        headers=staff["headers"],
    )
    read = (await client.get(f"{THREADS}/{first['id']}", headers=me["headers"])).json()
    assert [(h["kind"], h["by"]) for h in read["history"]] == [
        ("CREATED", "YOU"),
        ("CLOSED", "SUPPORT"),
    ]
    assert read["closed_at"] is not None

    # Writing again reopens it, and the history says so.
    again = await client.post(
        f"{THREADS}/{first['id']}/messages", json={"body": "Still broken"}, headers=me["headers"]
    )
    assert [h["kind"] for h in again.json()["history"]][-1] == "REOPENED"

    # The candidate can mark their own ticket solved, once.
    closed = await client.post(f"{THREADS}/{second['id']}/close", headers=me["headers"])
    assert closed.status_code == 200, closed.text
    assert closed.json()["state"] == "CLOSED"
    assert closed.json()["history"][-1]["kind"] == "CLOSED"
    assert closed.json()["history"][-1]["by"] == "YOU"
    twice = await client.post(f"{THREADS}/{second['id']}/close", headers=me["headers"])
    assert twice.status_code == 409
    assert twice.json()["code"] == "support_thread_already_closed"

    # Staff find a ticket by its number however it is typed.
    for typed in (first["reference"], f"#{first['ticket_number']}"):
        queue = await client.get(
            STAFF, params={"q": typed, "state": "OPEN"}, headers=staff["headers"]
        )
        assert first["id"] in [r["id"] for r in queue.json()["items"]]


async def test_staff_triage_assign_and_note_and_the_candidate_sees_none_of_it(
    client: Any, mint_token: Any
) -> None:
    me = await _candidate(mint_token)
    agent = await _staff(mint_token, role="SUPPORT_AGENT")
    admin = await _staff(mint_token, role="PLATFORM_ADMIN")
    thread = (
        await client.post(
            THREADS, json={"subject": "Charged twice", "body": "Help"}, headers=me["headers"]
        )
    ).json()

    agents = await client.get("/api/v1/admin/support/agents", headers=agent["headers"])
    assert agents.status_code == 200
    assert str(agent["user_id"]) in [a["user_id"] for a in agents.json()]

    updated = await client.patch(
        f"{STAFF}/{thread['id']}",
        json={"priority": "URGENT", "assigned_to": str(agent["user_id"])},
        headers=admin["headers"],
    )
    assert updated.status_code == 200, updated.text
    body = updated.json()
    assert body["priority"] == "URGENT" and body["assigned_to"] == str(agent["user_id"])
    assert [h["kind"] for h in body["history"]][-2:] == ["PRIORITY_CHANGED", "ASSIGNED"]
    assert await _audit_rows("support_thread_updated", admin["user_id"], thread["id"]) == 1

    # A no-op writes nothing.
    await client.patch(
        f"{STAFF}/{thread['id']}", json={"priority": "URGENT"}, headers=admin["headers"]
    )
    assert await _audit_rows("support_thread_updated", admin["user_id"], thread["id"]) == 1

    # Nobody outside support can be given a ticket.
    stranger = await _candidate(mint_token)
    refused = await client.patch(
        f"{STAFF}/{thread['id']}",
        json={"assigned_to": str(stranger["id"])},
        headers=admin["headers"],
    )
    assert refused.status_code == 422
    assert refused.json()["code"] == "support_assignee_invalid"

    secret = f"internal-{uuid.uuid4().hex}"
    noted = await client.post(
        f"{STAFF}/{thread['id']}/notes", json={"note": secret}, headers=agent["headers"]
    )
    assert noted.status_code == 201, noted.text
    assert noted.json()["history"][-1]["note"] == secret
    assert await _audit_rows("support_note_added", agent["user_id"], thread["id"]) == 1

    mine = await client.get(
        STAFF, params={"assignee": "me", "priority": "URGENT"}, headers=agent["headers"]
    )
    assert thread["id"] in [r["id"] for r in mine.json()["items"]]
    counts = (await client.get("/api/v1/admin/support/counts", headers=agent["headers"])).json()
    assert counts["mine"] >= 1 and counts["urgent"] >= 1

    # The candidate's view: no priority, no assignee, no note, no staff id.
    seen = await client.get(f"{THREADS}/{thread['id']}", headers=me["headers"])
    for leak in (secret, "URGENT", str(agent["user_id"]), str(admin["user_id"]), "PRIORITY"):
        assert leak not in seen.text
    listed = await client.get(THREADS, headers=me["headers"])
    assert secret not in listed.text and "URGENT" not in listed.text


async def test_replying_to_an_unowned_ticket_takes_it(client: Any, mint_token: Any) -> None:
    me = await _candidate(mint_token)
    agent = await _staff(mint_token, role="SUPPORT_AGENT")
    thread = (
        await client.post(THREADS, json={"subject": "Hi", "body": "Hello"}, headers=me["headers"])
    ).json()
    reply = await client.post(
        f"{STAFF}/{thread['id']}/reply", json={"body": "Hi!"}, headers=agent["headers"]
    )
    assert reply.json()["assigned_to"] == str(agent["user_id"])
    assert reply.json()["assigned_to_email"]
    # Staff see the candidate's other tickets beside this one.
    other = (
        await client.post(THREADS, json={"subject": "Also", "body": "x"}, headers=me["headers"])
    ).json()
    opened = await client.get(f"{STAFF}/{other['id']}", headers=agent["headers"])
    assert [t["id"] for t in opened.json()["other_tickets"]] == [thread["id"]]


async def test_a_view_only_reader_sees_a_ticket_and_changes_nothing(
    client: Any, mint_token: Any
) -> None:
    me = await _candidate(mint_token)
    admin = await _staff(mint_token)
    role = await client.post(
        "/api/v1/admin/access/roles",
        json={
            "name": f"Ticket reader {uuid.uuid4().hex[:8]}",
            "permissions": ["support.view", "candidate_contact.view"],
        },
        headers=admin["headers"],
    )
    assert role.status_code == 201, role.text
    reader = await _staff(mint_token, roles=(role.json()["key"],))
    agent = await _staff(mint_token, role="SUPPORT_AGENT")
    started = await client.post(
        THREADS,
        json={"topic": "PROFILE_REVIEW", "subject": "A question", "body": "Hello."},
        headers=me["headers"],
    )
    assert started.status_code == 201, started.text
    thread_id = started.json()["id"]

    opened = await client.get(f"{STAFF}/{thread_id}", headers=reader["headers"])
    assert opened.status_code == 200, opened.text
    queue = await client.get(STAFF, params={"q": me["email"]}, headers=agent["headers"])
    assert queue.json()["items"][0]["unread"] is True, "a reader must not clear it for the team"

    reply = await client.post(
        f"{STAFF}/{thread_id}/reply", json={"body": "x"}, headers=reader["headers"]
    )
    assert reply.status_code == 403, reply.text
    agents = await client.get("/api/v1/admin/support/agents", headers=reader["headers"])
    assignable = {a["user_id"] for a in agents.json()}
    assert str(agent["user_id"]) in assignable
    assert str(reader["user_id"]) not in assignable
