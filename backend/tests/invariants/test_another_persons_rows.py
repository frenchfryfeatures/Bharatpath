"""One candidate asking for another's row gets a 404.

`test_cross_tenant_routes.py` holds this for organisations and
`test_admin_console.py` for the console. This holds it for what belongs to one
person: a CV, an interview, an application, a payment, a request for their
data, a conversation with support (2026-12-24).

**Every such route that takes an identifier must be in `ROUTES`, or this file
fails the build.** Each is called twice: by a stranger who has the same kind of
row and every right to use the route, and then by the owner. The owner's call
is what gives the stranger's 404 a meaning -- a mistyped path is also a 404 --
and it finds the row as the owner left it.
"""

from __future__ import annotations

import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import pytest

from app.modules.ai_interviews.copy import consent_version
from app.modules.resume import history
from tests.conftest import _seed_url, sessions
from tests.integration.ai_interview_helpers import (
    bought_job,
    invite,
    on_sale,
    passed_applicant,
)
from tests.integration.test_candidate_marketplace import _candidate, _job
from tests.integration.test_college import _allocate, _college
from tests.integration.test_course_assessments_learning import _published, _start, _watch, _world
from tests.integration.test_course_lessons import _buyer
from tests.integration.test_interview import _paying
from tests.integration.test_interview_questions import _start as _interview
from tests.integration.test_notifications import _dispatch, _event_id, _rows
from tests.integration.test_payments import _catalogue, _checkout  # noqa: F401 - fixture
from tests.integration.test_pipeline import _applied
from tests.integration.test_resume_history import _file, _version
from tests.integration.test_resume_intake import PDF, FakeS3, fake_s3  # noqa: F401
from tests.integration.test_roster_import import (
    CONSENT_VERSION,
    _committed_and_sent,
    _phone,
    _student,
)
from tests.integration.test_roster_import import STUDENT as MY_COLLEGES
from tests.integration.test_shortlist import _opened, _shortlist

pytestmark = [pytest.mark.invariant, pytest.mark.integration]

API = "/api/v1"
RESUME, INTERVIEW = "/candidate/resume", "/candidate/interview/sessions/{session_id}"
APPLICATION = "/candidate/applications/{application_id}"
AI_INTERVIEW = "/candidate/ai-interviews/{interview_id}"
ATTEMPT = "/candidate/courses/{course_id}/assessments/{assessment_id}/attempts/{attempt_id}"

Ids = dict[str, Any]
Person = tuple[dict[str, str], Ids]
#: By the kind of row each names. Reads come first, so the owner's later calls
#: meet a row that is still there. `current_id` is always the caller's own.
ROUTES: dict[str, list[tuple[str, str, Any]]] = {
    "resume": [
        ("GET", RESUME + "/files/{resume_file_id}", None),
        ("GET", RESUME + "/versions/{resume_version_id}", None),
        ("GET", RESUME + "/versions/{resume_version_id}/document", None),
        ("GET", RESUME + "/versions/{resume_version_id}/preview", None),
        ("GET", RESUME + "/versions/{resume_version_id}/render", None),
        ("GET", RESUME + "/history/{version_id}/compare?current_id={current_id}", None),
        ("GET", RESUME + "/history/{version_id}/preview", None),
        ("GET", "/candidate/profile/resume/{version_id}/changes", None),
        ("POST", RESUME + "/history/{version_id}/explain", {"current_id": "{current_id}"}),
        ("PATCH", RESUME + "/history/{version_id}", {"name": "Taken over"}),
        ("POST", RESUME + "/history/{version_id}/restore", {"current_id": "{current_id}"}),
        ("POST", "/candidate/profile/prefill/{resume_version_id}", None),
        ("POST", "/candidate/profile/resume/{version_id}/save", None),
        ("POST", RESUME + "/versions/{resume_version_id}/confirm", None),
        ("POST", RESUME + "/versions/{resume_version_id}/edit", {"text": "Taken over. " * 20}),
        ("POST", RESUME + "/uploads/{upload_id}/complete", None),
    ],
    "interview": [
        ("GET", INTERVIEW, None),
        ("GET", INTERVIEW + "/questions/{question_index}/audio", None),
        ("GET", INTERVIEW + "/recordings", None),
        ("GET", INTERVIEW + "/report", None),
        ("POST", INTERVIEW + "/answers/{question_index}/upload", None),
        ("POST", INTERVIEW + "/answers/{question_index}/complete", {"duration_ms": 30_000}),
        ("GET", INTERVIEW + "/camera/tips", None),
        ("POST", INTERVIEW + "/answers/{question_index}/photos/upload", {"sizes": [30_000]}),
        (
            "POST",
            INTERVIEW + "/answers/{question_index}/photos/complete",
            {"camera_off_seconds": 0},
        ),
        ("DELETE", INTERVIEW + "/camera", None),
        ("POST", INTERVIEW + "/finish-early", {"expected_saved": 5}),
        ("POST", INTERVIEW + "/next-question", None),
        ("POST", INTERVIEW + "/complete", None),
    ],
    "an employer's interview": [
        ("GET", AI_INTERVIEW, None),
        (
            "POST",
            AI_INTERVIEW + "/start",
            {"kind": "AUDIO", "consent_version": consent_version("AUDIO")},
        ),
        ("POST", AI_INTERVIEW + "/next-question", None),
        ("GET", AI_INTERVIEW + "/questions/{question_index}/audio", None),
        ("POST", AI_INTERVIEW + "/questions/{question_index}/begin", None),
        ("POST", AI_INTERVIEW + "/questions/{question_index}/recorded", None),
        ("POST", AI_INTERVIEW + "/questions/{question_index}/upload", None),
        ("PUT", AI_INTERVIEW + "/questions/{question_index}", {"duration_ms": 30_000}),
        ("POST", AI_INTERVIEW + "/decline", None),
    ],
    "application": [
        ("GET", APPLICATION, None),
        ("GET", APPLICATION + "/messages", None),
        ("POST", APPLICATION + "/hire/confirm", None),
        ("POST", APPLICATION + "/hire/dispute", None),
        ("POST", APPLICATION + "/withdraw", None),
        ("POST", "/notifications/{notification_id}/read", None),
        ("POST", "/notifications/{notification_id}/engagement?action=OPEN", None),
    ],
    "shortlist": [
        ("POST", "/candidate/shortlist-invitations/{shortlist_id}/accept", None),
        ("POST", "/candidate/shortlist-invitations/{shortlist_id}/decline", None),
    ],
    "college, accepting": [
        (
            "POST",
            "/candidate/colleges/invitations/{invitation_id}/accept",
            {"consent_version": CONSENT_VERSION},
        ),
    ],
    "college, declining": [
        ("POST", "/candidate/colleges/invitations/{invitation_id}/decline", None),
    ],
    "payment": [
        ("GET", "/billing/payments/{payment_id}", None),
        ("POST", "/billing/dev/payments/{payment_id}/simulate", {"outcome": "SUCCEEDED"}),
    ],
    "data request": [
        ("GET", "/privacy/requests/{dsr_id}", None),
        ("GET", "/privacy/requests/{dsr_id}/download", None),
        ("POST", "/privacy/requests/{dsr_id}/withdraw", None),
    ],
    "support": [
        ("GET", "/candidate/support/threads/{thread_id}", None),
        ("POST", "/candidate/support/threads/{thread_id}/messages", {"body": "Taken over"}),
        ("POST", "/candidate/support/threads/{thread_id}/close", None),
    ],
    "assessment": [("POST", ATTEMPT + "/submit", {"answers": {"q1": "b", "q2": "12.5"}})],
}

#: An id here is not one person's: a published job, a course, a college, a
#: payment provider. What these routes read or write is the caller's own.
NOBODYS = (
    "/candidate/jobs/{job_id}",
    # A job, and the block kept or removed is the caller's own. A stranger's
    # unblock is a 204 that removes nothing: `test_employer_blocks.py`.
    "/candidate/applications/employer-blocks/{job_id}",
    "/candidate/courses/{course_id}",
    "/candidate/colleges/{college_id}/",
    "/billing/callbacks/{provider}",
)
#: Held by the other two files, or public.
ELSEWHERE = ("/employer/", "/college/", "/admin/", "/public/")


# --- one row of each kind -----------------------------------------------------
async def _resume(client: Any, mint_token: Any, s3: FakeS3) -> Person:
    me = await _candidate(mint_token)
    versions = []
    for number in range(2):
        file_id = await _file(me["id"], name="CV.pdf", minutes_ago=30 - number)
        s3.objects[f"resumes/{me['id']}/{file_id}"] = PDF
        versions.append(await _version(me["id"], file_id=file_id))
        async with sessions(_seed_url())() as session, session.begin():
            await history.record(session, me["id"], uuid.UUID(versions[-1]), None, {}, None)
    ticket = await client.post(f"{API}{RESUME}/uploads", headers=me["headers"])
    s3.objects[ticket.json()["url"].split("/", 4)[4].split("?")[0]] = PDF
    old, new = versions
    return me["headers"], {
        "version_id": old,
        "current_id": new,
        "resume_version_id": new,
        "resume_file_id": file_id,
        "upload_id": ticket.json()["upload_id"],
    }


async def _session(client: Any, mint_token: Any, s3: FakeS3) -> Person:
    me = await _paying(client, mint_token)
    return me["headers"], {"session_id": (await _interview(client, me, s3))["id"]}


async def _ai_interview(client: Any, mint_token: Any, _: FakeS3) -> Person:
    async with on_sale():
        employer, job = await bought_job(client, mint_token)
        applicant = await passed_applicant(client, mint_token, employer, job)
        invited = await invite(client, applicant)
    assert invited.status_code == 201, invited.text
    return applicant["candidate"]["headers"], {"interview_id": invited.json()["id"]}


async def _application(client: Any, mint_token: Any, _: FakeS3) -> Person:
    a = await _applied(client, mint_token)
    event = await _event_id("applications.application_submitted", a["id"])
    await _dispatch(event)
    told = [
        r
        for r in await _rows(source_event_id=event)
        if r["channel"] == "IN_APP" and str(r["user_id"]) == str(a["candidate"]["id"])
    ]
    return a["candidate"]["headers"], {
        "application_id": a["id"],
        "notification_id": told[0]["id"],
    }


async def _invited(client: Any, mint_token: Any, _: FakeS3) -> Person:
    employer, candidate = await _opened(client, mint_token)
    asked = await _shortlist(client, employer, candidate, await _job(client, employer))
    assert asked.status_code == 201, asked.text
    return candidate["headers"], {"shortlist_id": asked.json()["id"]}


async def _college_invitation(client: Any, mint_token: Any, _: FakeS3) -> Person:
    college = await _college(client, mint_token)
    await _allocate(college["tenant_id"], 5)
    phone = _phone()
    await _committed_and_sent(client, college, f"name,phone\nAsha,{phone}\n")
    me = await _student(mint_token, phone)
    waiting = await client.get(f"{MY_COLLEGES}/invitations", headers=me["headers"])
    return me["headers"], {"invitation_id": waiting.json()[0]["id"]}


async def _payment(client: Any, mint_token: Any, _: FakeS3) -> Person:
    me = await _candidate(mint_token, scored=False, subscribed=False)
    checkout = await _checkout(client, me, "CANDIDATE_MONTHLY")
    assert checkout.status_code == 201, checkout.text
    return me["headers"], {"payment_id": checkout.json()["payment_id"]}


async def _data_request(client: Any, mint_token: Any, _: FakeS3) -> Person:
    me = await _candidate(mint_token, scored=False, subscribed=False)
    asked = await client.post(f"{API}/privacy/requests/export", headers=me["headers"])
    assert asked.status_code == 202, asked.text
    return me["headers"], {"dsr_id": asked.json()["id"]}


async def _conversation(client: Any, mint_token: Any, _: FakeS3) -> Person:
    me = await _candidate(mint_token, scored=False, subscribed=False)
    started = await client.post(
        f"{API}/candidate/support/threads",
        json={"topic": "PROFILE_REVIEW", "subject": "My profile", "body": "Please look."},
        headers=me["headers"],
    )
    assert started.status_code == 201, started.text
    return me["headers"], {"thread_id": started.json()["id"]}


Maker = Callable[[Any, Any, FakeS3], Awaitable[Person]]
MAKERS: dict[str, Maker] = {
    "resume": _resume,
    "interview": _session,
    "an employer's interview": _ai_interview,
    "application": _application,
    "shortlist": _invited,
    "college, accepting": _college_invitation,
    "college, declining": _college_invitation,
    "payment": _payment,
    "data request": _data_request,
    "support": _conversation,
}


async def _two_people(kind: str, client: Any, mint_token: Any, s3: FakeS3) -> tuple[Person, Person]:
    if kind != "assessment":
        make = MAKERS[kind]
        return await make(client, mint_token, s3), await make(client, mint_token, s3)
    # An attempt sits inside a course, so both have bought the same one.
    world = await _world(client, mint_token, layout=(1,))
    record = await _published(world)
    await _watch(world, world.lessons[0][0])
    attempt, _ = await _start(world, record.id)
    ids = {"course_id": world.course_id, "assessment_id": record.id, "attempt_id": attempt.id}
    other = await _buyer(client, mint_token, world.course_id)
    return (world.headers, ids), (other["headers"], ids)


def _filled(value: Any, ids: Ids) -> Any:
    if isinstance(value, dict):
        return {key: _filled(item, ids) for key, item in value.items()}
    if not isinstance(value, str):
        return value
    for name, given in ids.items():
        value = value.replace(f"{{{name}}}", str(given))
    return value


@pytest.mark.parametrize("kind", ROUTES)
async def test_a_strangers_request_for_it_finds_nothing(
    kind: str,
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,  # noqa: F811
) -> None:
    (owner, ids), (stranger, own) = await _two_people(kind, client, mint_token, fake_s3)

    async def answers(me: dict[str, str], **current: Any) -> list[tuple[str, Any]]:
        given = {**ids, "question_index": 0, **current}
        return [
            (
                f"{method} {path}",
                await client.request(
                    method, f"{API}{_filled(path, given)}", json=_filled(body, given), headers=me
                ),
            )
            for method, path, body in ROUTES[kind]
        ]

    theirs = await answers(stranger, current_id=own.get("current_id"))
    reached = [f"{route} -> {r.status_code}" for route, r in theirs if r.status_code != 404]
    assert not reached, "answered somebody else:\n  " + "\n  ".join(reached)
    mine = await answers(owner)
    missing = [f"{route} -> {r.text[:120]}" for route, r in mine if r.status_code == 404]
    assert not missing, "a 404 for the owner too proves nothing:\n  " + "\n  ".join(missing)


async def test_another_persons_id_in_a_body_or_a_query_is_no_id_at_all(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,  # noqa: F811
) -> None:
    """The id in the address is the caller's own and the second one is not. The
    answer is the refusal an id that names nothing gets, word for word."""
    (_, theirs), (me, mine) = await _two_people("resume", client, mint_token, fake_s3)
    application = (await _applied(client, mint_token))["id"]
    old = f"{API}{RESUME}/history/{mine['version_id']}"

    async def refusals(version: Any, upload: Any, applied: Any) -> list[tuple[int, str]]:
        calls = [
            ("GET", f"{old}/compare?current_id={version}", None),
            ("POST", f"{old}/explain", {"current_id": version}),
            ("POST", f"{old}/restore", {"current_id": version}),
            (
                "PUT",
                f"{API}/candidate/profile/details",
                {"details": {}, "resume_version_id": version},
            ),
            ("POST", f"{API}/profile/photo/confirm", {"upload_id": upload}),
            (
                "POST",
                f"{API}/disputes",
                {"kind": "HIRE", "application_id": applied, "description": "Not mine to dispute."},
            ),
        ]
        answered = [await client.request(m, url, json=body, headers=me) for m, url, body in calls]
        return [(r.status_code, r.json().get("code", r.text[:200])) for r in answered]

    named = await refusals(theirs["current_id"], theirs["upload_id"], application)
    assert named == await refusals(*(str(uuid.uuid4()) for _ in range(3)))
    assert [status for status, _ in named] == [409, 409, 409, 404, 404, 404], named


async def test_every_route_that_names_one_persons_row_is_held_here(app: Any) -> None:
    held = {(m, path.split("?")[0]) for routes in ROUTES.values() for m, path, _ in routes}
    named = {
        (method.upper(), path.removeprefix(API))
        for path, operations in app.openapi()["paths"].items()
        for method in operations
        if "{" in path and not path.removeprefix(API).startswith(ELSEWHERE)
    }
    personal = {r for r in named if r in held or not r[1].startswith(NOBODYS)}
    assert personal - held == set(), "add these to ROUTES, or to NOBODYS with the reason"
    assert held - named == set(), "these routes no longer exist"
