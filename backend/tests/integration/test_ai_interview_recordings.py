"""Who can play an AI Interview, for how long, and what the clean-up task does.

The clock is passed in: a sweep is run for one organisation, at the moment the
test is about, because the database is shared.
"""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import text

from app.modules.ai_interviews.domain import recording_key
from tests.conftest import _seed_url, sessions
from tests.integration.ai_interview_helpers import (
    BASE,
    FILMED,
    act,
    answer,
    as_migrator,
    bought_job,
    fake_storage,
    invite,
    look,
    next_question,
    on_sale,
    overview,
    passed_applicant,
    rows,
    save_questions,
    scalar,
    sit,
    start,
    when,
)
from tests.integration.test_admin_console import _staff
from tests.integration.test_candidate_marketplace import API, _employer
from tests.integration.test_pipeline import _move
from tests.integration.test_resume_intake import FakeS3

pytestmark = pytest.mark.integration

PRIORITY = "How would you close the books when an invoice is missing?"


@pytest.fixture(autouse=True)
async def _on_sale() -> AsyncIterator[None]:
    async with on_sale():
        yield


@pytest.fixture
def s3(monkeypatch: pytest.MonkeyPatch) -> FakeS3:
    return fake_storage(monkeypatch)


async def _invited(client: Any, mint_token: Any, *, kind: str = "AUDIO") -> dict[str, Any]:
    employer, job = await bought_job(client, mint_token, kind=kind)
    assert (await save_questions(client, employer, job, (PRIORITY, True))).status_code == 200
    a = await passed_applicant(client, mint_token, employer, job)
    invited = await invite(client, a, kind=kind)
    assert invited.status_code == 201, invited.text
    return {
        **a,
        "interview": invited.json()["id"],
        "expires_at": when(invited.json()["expires_at"]),
    }


async def _started(client: Any, mint_token: Any, *, kind: str = "AUDIO") -> dict[str, Any]:
    a = await _invited(client, mint_token, kind=kind)
    started = await start(client, a, a["interview"], kind=kind)
    assert started.status_code == 200, started.text
    return {**a, "finish_by": when(started.json()["finish_by"])}


async def _submitted(
    client: Any, mint_token: Any, s3: FakeS3, *, kind: str = "AUDIO"
) -> dict[str, Any]:
    a = await _started(client, mint_token, kind=kind)
    body = {"body": FILMED} if kind == "VIDEO" else {}
    assert (await sit(client, a, s3, a["interview"], **body))["state"] == "SUBMITTED"
    return a


async def _play(client: Any, a: dict[str, Any], who: dict[str, Any] | None = None) -> Any:
    return await client.get(
        f"{BASE}/applications/{a['id']}/recordings", headers=(who or a["employer"])["headers"]
    )


async def _sweep(a: dict[str, Any], *, now: datetime) -> dict[str, int]:
    from app.tasks.ai_interviews import sweep_employer

    return await sweep_employer(uuid.UUID(a["employer"]["tenant_id"]), now=now)


async def _events(a: dict[str, Any], event_type: str) -> list[dict[str, Any]]:
    found = await rows(
        "SELECT payload FROM outbox WHERE event_type = :e AND aggregate_id = :i "
        "ORDER BY created_at",
        e=f"ai_interviews.{event_type}",
        i=a["interview"],
    )
    return [r["payload"] for r in found]


def _recordings(a: dict[str, Any], s3: FakeS3) -> list[str]:
    folder = f"ai-interviews/{a['candidate']['id']}/{a['interview']}/"
    return sorted(k for k in s3.objects if k.startswith(folder))


# ===========================================================================
# Playing
# ===========================================================================
@pytest.mark.parametrize(("kind", "mime"), [("AUDIO", "audio/ogg"), ("VIDEO", "video/webm")])
async def test_the_employer_plays_the_six_answers_in_order(
    client: Any, mint_token: Any, s3: FakeS3, kind: str, mime: str
) -> None:
    a = await _submitted(client, mint_token, s3, kind=kind)
    response = await _play(client, a)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["interview"]["state"] == "SUBMITTED" and body["interview"]["kind"] == kind
    assert (body["questions_total"], body["answered"]) == (6, 6)
    assert [q["index"] for q in body["questions"]] == list(range(6))
    assert [q["prompt"] for q in body["questions"] if q["priority"]] == [PRIORITY]
    assert body["questions"][1]["priority"], "after the opening question"
    assert not any(q["restarted"] for q in body["questions"])
    for q in body["questions"]:
        key = recording_key(
            candidate_id=a["candidate"]["id"],
            interview_id=uuid.UUID(a["interview"]),
            question_index=q["index"],
        )
        assert key in q["recording"]["url"]
        assert q["recording"]["mime"] == mime and q["recording"]["duration_ms"] == 60_000
    assert body["expires_in_seconds"] <= 900
    assert when(body["kept_until"]) > datetime.now(UTC) + timedelta(days=179)


async def test_nothing_about_the_applicant_is_judged_or_transcribed(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _submitted(client, mint_token, s3)
    played = await _play(client, a)
    assert played.status_code == 200, played.text
    text_ = played.text.lower()
    for word in ("transcript", "score", "rating", "summary", "source"):
        assert f'"{word}' not in text_, word


async def test_every_opening_is_on_the_record(client: Any, mint_token: Any, s3: FakeS3) -> None:
    a = await _submitted(client, mint_token, s3)
    for _ in range(2):
        assert (await _play(client, a)).status_code == 200
    seen = await rows(
        "SELECT actor_role, tenant_id::text AS tenant, metadata FROM audit_events "
        "WHERE action = 'ai_interview_recordings_opened' AND target_id = :i",
        i=a["interview"],
    )
    assert len(seen) == 2
    assert seen[0]["tenant"] == a["employer"]["tenant_id"]
    assert seen[0]["metadata"] == {
        "application_id": a["id"],
        "candidate_id": str(a["candidate"]["id"]),
    }


async def test_a_question_started_twice_says_so(client: Any, mint_token: Any, s3: FakeS3) -> None:
    a = await _started(client, mint_token)
    assert (await next_question(client, a, a["interview"])).status_code == 200
    assert (await act(client, a, a["interview"], 0, "begin")).status_code == 200
    assert (await answer(client, a, s3, a["interview"], 0)).status_code == 200
    await _sweep(a, now=a["finish_by"] + timedelta(minutes=1))
    body = (await _play(client, a)).json()
    assert body["questions"][0]["restarted"] is True


async def test_nobody_else_can_play_them(client: Any, mint_token: Any, s3: FakeS3) -> None:
    a = await _submitted(client, mint_token, s3)
    stranger = await _employer(client, mint_token)
    assert (await _play(client, a, stranger)).status_code == 404
    assert (await _play(client, a, a["candidate"])).status_code == 403

    email = f"viewer-{uuid.uuid4().hex[:10]}@example.test"
    added = await client.post(
        f"{API}/employer/team",
        json={"email": email, "role": "EMPLOYER_VIEWER"},
        headers=a["employer"]["headers"],
    )
    assert added.status_code == 201, added.text
    viewer, _ = mint_token(pool="BUSINESS", email=email)
    assert (await _play(client, a, {"headers": viewer})).status_code == 403


async def test_an_interview_still_running_is_not_watched(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _started(client, mint_token)
    assert (await next_question(client, a, a["interview"])).status_code == 200
    assert (await answer(client, a, s3, a["interview"], 0)).status_code == 200
    refused = await _play(client, a)
    assert refused.status_code == 409, refused.text
    assert refused.json()["code"] == "ai_interview_recordings_unavailable"
    assert refused.json()["params"] == {"reason": "NOT_SUBMITTED"}


async def test_an_applicant_nobody_invited_has_no_interview(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    employer, job = await bought_job(client, mint_token)
    a = await passed_applicant(client, mint_token, employer, job)
    assert (await _play(client, a)).json()["code"] == "ai_interview_not_found"


async def test_a_withdrawn_student_is_not_played_from_that_moment(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _submitted(client, mint_token, s3)
    left = await client.post(
        f"{API}/candidate/applications/{a['id']}/withdraw", headers=a["candidate"]["headers"]
    )
    assert left.status_code == 200, left.text
    refused = await _play(client, a)
    assert refused.json()["params"] == {"reason": "DELETED"}, refused.text
    # The files themselves go with the next clean-up.
    assert (await _sweep(a, now=datetime.now(UTC) + timedelta(seconds=5)))["deleted"] == 1
    assert _recordings(a, s3) == []


async def test_an_applicant_held_for_review_is_not_played(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _submitted(client, mint_token, s3)
    await as_migrator(
        "DELETE FROM integrity_checks WHERE candidate_id = :c", c=a["candidate"]["id"]
    )
    refused = await _play(client, a)
    assert refused.json()["params"] == {"reason": "APPLICANT_UNAVAILABLE"}, refused.text


# ===========================================================================
# The clean-up task
# ===========================================================================
async def test_an_invitation_nobody_opened_runs_out_and_its_seat_comes_back(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _invited(client, mint_token)
    assert (await _sweep(a, now=a["expires_at"] - timedelta(minutes=1)))["expired"] == 0
    assert (await _sweep(a, now=a["expires_at"] + timedelta(minutes=1)))["expired"] == 1
    assert await scalar("SELECT state FROM ai_interviews WHERE id = :i", i=a["interview"]) == (
        "EXPIRED"
    )
    assert len(await _events(a, "expired")) == 1
    seats = (await overview(client, a["employer"], a["job"]))["seats"]
    assert (seats["reserved"], seats["remaining"]) == (0, 25)
    assert (await _sweep(a, now=a["expires_at"] + timedelta(hours=1)))["expired"] == 0
    # Still passed, and can be asked again.
    assert await scalar("SELECT stage FROM applications WHERE id = :i", i=a["id"]) == "INTERVIEW"
    assert (await invite(client, a)).status_code == 201


async def test_one_reminder_a_day_before_the_last_day(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _invited(client, mint_token)
    early = a["expires_at"] - timedelta(hours=25)
    assert (await _sweep(a, now=early))["reminded"] == 0
    due = a["expires_at"] - timedelta(hours=23)
    assert (await _sweep(a, now=due))["reminded"] == 1
    assert (await _sweep(a, now=due + timedelta(hours=1)))["reminded"] == 0
    assert len(await _events(a, "reminded")) == 1


async def test_somebody_who_has_started_is_not_reminded_to_start(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _started(client, mint_token)
    assert (await _sweep(a, now=a["expires_at"] - timedelta(hours=23)))["reminded"] == 0


async def test_nobody_is_told_an_interview_is_ready_for_an_application_that_ended(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    """The employer has already said no; "ready to review" would be noise."""
    a = await _started(client, mint_token)
    assert (await next_question(client, a, a["interview"])).status_code == 200
    assert (await answer(client, a, s3, a["interview"], 0)).status_code == 200
    assert (await _move(client, a, "REJECTED")).status_code == 200
    assert (await _sweep(a, now=a["finish_by"] + timedelta(minutes=1)))["submitted"] == 1
    assert await _events(a, "submitted") == []


async def test_an_unfinished_interview_is_handed_over_after_a_day(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _started(client, mint_token)
    for index in range(2):
        assert (await next_question(client, a, a["interview"])).status_code == 200
        assert (await answer(client, a, s3, a["interview"], index)).status_code == 200
    assert (await next_question(client, a, a["interview"])).status_code == 200
    assert (await _sweep(a, now=a["finish_by"] - timedelta(minutes=1)))["submitted"] == 0
    assert (await _sweep(a, now=a["finish_by"] + timedelta(minutes=1)))["submitted"] == 1

    (event,) = await _events(a, "submitted")
    assert event["answered"] == "2"
    body = (await _play(client, a)).json()
    assert (body["answered"], body["questions_total"]) == (2, 6)
    assert [q["recording"] is not None for q in body["questions"]] == [True, True, False]
    assert (
        await scalar(
            "SELECT count(*) FROM ai_interview_answers "
            "WHERE interview_id = :i AND transcript IS NOT NULL",
            i=a["interview"],
        )
        == 0
    ), "what was heard is forgotten"
    assert (await look(client, a, a["interview"]))["state"] == "SUBMITTED"


async def test_recordings_go_thirty_days_after_the_decision(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _submitted(client, mint_token, s3)
    assert len(_recordings(a, s3)) >= 6
    assert (await _move(client, a, "REJECTED")).status_code == 200
    decided = datetime.now(UTC)
    assert (await _play(client, a)).status_code == 200, "still theirs to look back at"

    assert (await _sweep(a, now=decided + timedelta(days=29)))["deleted"] == 0
    assert (await _sweep(a, now=decided + timedelta(days=30, minutes=1)))["deleted"] == 1
    assert _recordings(a, s3) == []
    assert (await _play(client, a)).json()["params"] == {"reason": "DELETED"}
    assert (await _sweep(a, now=decided + timedelta(days=31)))["deleted"] == 0


async def test_a_file_sent_and_never_confirmed_goes_with_them(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _submitted(client, mint_token, s3)
    folder = f"ai-interviews/{a['candidate']['id']}/{a['interview']}/"
    s3.objects[f"uploads/{folder}5"] = b"sent twice, confirmed once"
    after = datetime.now(UTC) + timedelta(days=180, minutes=1)
    assert (await _sweep(a, now=after))["deleted"] == 1
    assert [key for key in s3.objects if folder in key] == []


async def test_recordings_never_outlive_six_months(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _submitted(client, mint_token, s3)
    now = datetime.now(UTC)
    assert (await _sweep(a, now=now + timedelta(days=179)))["deleted"] == 0
    assert (await _sweep(a, now=now + timedelta(days=180, minutes=1)))["deleted"] == 1
    assert _recordings(a, s3) == []


async def test_files_that_will_not_delete_are_tried_again(
    client: Any, mint_token: Any, s3: FakeS3, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Marked deleted only once they are, or nothing would ever look again."""
    from app.core import storage

    a = await _submitted(client, mint_token, s3)
    late = datetime.now(UTC) + timedelta(days=181)

    async def _refuse(**_: Any) -> None:
        raise ConnectionError("storage is away")

    with monkeypatch.context() as broken:
        broken.setattr(storage, "delete_prefix", _refuse)
        result = await _sweep(a, now=late)
    assert (result["deleted"], result["failed"]) == (0, 1)
    assert len(_recordings(a, s3)) >= 6
    assert (await _sweep(a, now=late))["deleted"] == 1


# ===========================================================================
# A job that closes
# ===========================================================================
async def test_closing_the_job_tells_whoever_had_not_started(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    from app.tasks.ai_interviews import tell_invited

    a = await _invited(client, mint_token)
    b = await passed_applicant(client, mint_token, a["employer"], a["job"])
    begun = await invite(client, b)
    b = {**b, "interview": begun.json()["id"]}
    assert (await start(client, b, b["interview"])).status_code == 200

    closed = await client.post(
        f"{API}/employer/jobs/{a['job']['id']}/close", headers=a["employer"]["headers"]
    )
    assert closed.status_code == 200, closed.text
    told = await tell_invited(
        job_id=uuid.UUID(a["job"]["id"]), tenant_id=uuid.UUID(a["employer"]["tenant_id"])
    )
    assert told == 1
    (event,) = await _events(a, "cancelled")
    assert event["ended"] == "JOB_CLOSED"
    assert await _events(b, "cancelled") == [], "somebody part way through can finish"
    assert (await next_question(client, b, b["interview"])).status_code == 200


# ===========================================================================
# Erasure and export
# ===========================================================================
async def test_erasing_a_student_takes_their_recordings(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    from app.modules.privacy import repository as privacy_repository

    a = await _submitted(client, mint_token, s3)
    async with sessions(_seed_url())() as session:
        keys = await privacy_repository.erasable_object_keys(session, user_id=a["candidate"]["id"])
    held = {key for bucket, key in keys if bucket == "employer_interviews"}
    assert set(_recordings(a, s3)) <= held, "every file there is, rebuilt from the rows"

    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text("SELECT erase_candidate(:u, :v)"),
            {"u": str(a["candidate"]["id"]), "v": "test"},
        )
    for table in ("ai_interviews", "ai_interview_answers"):
        assert (
            await scalar(
                f"SELECT count(*) FROM {table} WHERE candidate_id = :c", c=a["candidate"]["id"]
            )
            == 0
        ), table


async def test_deleting_the_account_deletes_the_recordings_themselves(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    """The whole deletion, as the task runs it. The files are looked up by the
    app's own role, which sees none of these rows unless the student is bound."""
    from app.tasks.privacy_requests import erase_one

    a = await _submitted(client, mint_token, s3)
    assert _recordings(a, s3)
    me = a["candidate"]
    asked = await client.post(f"{API}/privacy/requests/deletion", headers=me["headers"])
    assert asked.status_code == 202, asked.text
    outcome = await erase_one(
        dsr_id=uuid.UUID(asked.json()["id"]), user_id=me["id"], now=datetime.now(UTC)
    )
    assert outcome == "erased"
    assert _recordings(a, s3) == []


async def test_the_bucket_for_them_is_known_to_the_erasure() -> None:
    from app.settings import get_settings
    from app.tasks.privacy_requests import _bucket

    assert _bucket("employer_interviews") == get_settings().s3_bucket_employer_interviews


async def test_a_students_export_lists_their_interviews(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    from app.modules.privacy import repository as privacy_repository

    a = await _submitted(client, mint_token, s3)
    async with sessions(_seed_url())() as session:
        found = await privacy_repository.export_section(
            session, section="employer_interviews", user_id=a["candidate"]["id"]
        )
        asked = await privacy_repository.export_section(
            session, section="employer_interview_questions", user_id=a["candidate"]["id"]
        )
    assert [str(r["id"]) for r in found] == [a["interview"]]
    assert found[0]["consented_at"] is not None
    assert len(asked) == 6 and "priority" not in asked[0], "whose question it was is the employer's"


# ===========================================================================
# Staff
# ===========================================================================
async def _staff_play(client: Any, a: dict[str, Any], staff: dict[str, Any]) -> Any:
    return await client.get(
        f"{API}/admin/candidates/{a['candidate']['id']}/ai-interviews/{a['interview']}/recordings",
        headers=staff["headers"],
    )


async def test_only_a_super_admin_can_watch_until_somebody_is_given_it(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _submitted(client, mint_token, s3, kind="VIDEO")
    support = await _staff(mint_token, "SUPPORT_AGENT")
    assert (await _staff_play(client, a, support)).status_code == 403

    admin = await _staff(mint_token)
    played = await _staff_play(client, a, admin)
    assert played.status_code == 200, played.text
    assert [q["recording"]["mime"] for q in played.json()["questions"]] == ["video/webm"] * 6
    assert (
        await scalar(
            "SELECT count(*) FROM audit_events WHERE action = "
            "'admin_ai_interview_recordings_opened' AND target_id = :i AND actor_id = :u",
            i=a["interview"],
            u=str(admin["user_id"]),
        )
        == 1
    )


async def test_staff_see_which_interviews_a_student_was_invited_to(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _submitted(client, mint_token, s3)
    support = await _staff(mint_token, "SUPPORT_AGENT")
    listed = await client.get(
        f"{API}/admin/candidates/{a['candidate']['id']}/ai-interviews", headers=support["headers"]
    )
    assert listed.status_code == 200, listed.text
    (item,) = listed.json()
    assert item["id"] == a["interview"] and item["state"] == "SUBMITTED"
    assert item["job_title"] and item["employer_name"]
    assert item["answered"] == 6 and item["recordings_deleted_at"] is None


async def test_staff_cannot_watch_what_was_deleted(
    client: Any, mint_token: Any, s3: FakeS3
) -> None:
    a = await _submitted(client, mint_token, s3)
    await _sweep(a, now=datetime.now(UTC) + timedelta(days=181))
    admin = await _staff(mint_token)
    refused = await _staff_play(client, a, admin)
    assert refused.status_code == 409 and refused.json()["params"] == {"reason": "DELETED"}
