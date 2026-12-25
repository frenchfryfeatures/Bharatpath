"""Buying an AI Interview package, the employer's questions, and the seats.

The money rule is the one that matters: **nothing is given before a verified
payment**, and never more interviews than were paid for.
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy.exc import DBAPIError

from tests.conftest import config_row
from tests.integration.ai_interview_helpers import (
    BASE,
    age_invitation,
    as_app,
    as_migrator,
    bought_job,
    buy,
    invite,
    new_id,
    on_sale,
    overview,
    passed_applicant,
    rows,
    save_questions,
    scalar,
    when,
)
from tests.integration.test_candidate_marketplace import _apply, _candidate, _employer, _job
from tests.integration.test_payments import _settle
from tests.integration.test_pipeline import _member, _move, _stage

pytestmark = pytest.mark.integration

Q1 = "Walk me through how you would close the books for a small shop."
Q2 = "Tell me about a mistake you found in someone else's accounts."


# --- buying -------------------------------------------------------------------------
async def test_what_is_bought_is_shown_before_paying(client: Any, mint_token: Any) -> None:
    async with on_sale():
        employer = await _employer(client, mint_token)
        job = await _job(client, employer, publish=False)
        view = await overview(client, employer, job)

    assert view["can_buy"] is True and view["cannot_buy_reason"] is None
    assert view["seats"] is None and view["kind"] is None
    assert {offer["kind"] for offer in view["offers"]} == {"AUDIO", "VIDEO"}
    for offer in view["offers"]:
        assert offer["seats"] == 25 and offer["price_minor"] > 0
        assert offer["tax_inclusive"] is False
        said = " ".join(offer["terms"])
        for promise in ("6 questions", "2 minutes", "25 interview seats", "Priority questions"):
            assert promise in said, promise
        assert "refund" in said and "GST" in said


async def test_the_prices_can_be_read_before_there_is_a_job(client: Any, mint_token: Any) -> None:
    """The job form offers interviews on a job nobody has saved yet."""
    employer = await _employer(client, mint_token)
    async with on_sale():
        shown = await client.get(f"{BASE}/offers", headers=employer["headers"])
        job = await _job(client, employer, publish=False)
        view = await overview(client, employer, job)
    assert shown.status_code == 200, shown.text
    assert shown.json()["offers"] == view["offers"] and len(view["offers"]) == 2

    async with config_row("ai_interviews.sale", {"enabled": False}):
        off = await client.get(f"{BASE}/offers", headers=employer["headers"])
    assert off.json() == {"offers": []}, "switched off, the form says nothing about them"


async def test_a_package_arrives_only_with_its_verified_payment(
    client: Any, mint_token: Any
) -> None:
    async with on_sale():
        employer = await _employer(client, mint_token)
        job = await _job(client, employer, publish=False)
        checkout = await client.post(
            f"{BASE}/jobs/{job['id']}/checkout",
            json={"kind": "VIDEO"},
            headers=employer["headers"],
        )
        assert checkout.status_code == 201, checkout.text
        payment = checkout.json()["payment_id"]

        waiting = await overview(client, employer, job)
        assert waiting["seats"] is None
        refused = await save_questions(client, employer, job, (Q1, True))
        assert refused.status_code == 409
        assert refused.json()["code"] == "ai_interview_not_bought"

        assert await _settle(client, payment) == "APPLIED"
        bought = await overview(client, employer, job)

    assert bought["kind"] == "VIDEO" and bought["language"] == "en"
    assert bought["seats"] == {"total": 25, "used": 0, "reserved": 0, "remaining": 25}
    # What was on the screen is kept, and it is what was granted.
    [shown] = await rows("SELECT * FROM ai_interview_checkouts WHERE job_id = :j", j=job["id"])
    assert shown["seats"] == 25 and shown["kind"] == "VIDEO"
    assert any("Priority questions" in line for line in shown["shown"])
    assert shown["price_minor"] == checkout.json()["amount_minor"]


async def test_a_failed_payment_gives_nothing_and_the_draft_is_untouched(
    client: Any, mint_token: Any
) -> None:
    async with on_sale():
        employer = await _employer(client, mint_token)
        job = await _job(client, employer, publish=False)
        checkout = await client.post(
            f"{BASE}/jobs/{job['id']}/checkout",
            json={"kind": "AUDIO"},
            headers=employer["headers"],
        )
        await _settle(
            client,
            checkout.json()["payment_id"],
            event="payment.failed",
            failure_code="declined",
        )
        view = await overview(client, employer, job)
    assert view["seats"] is None and view["can_buy"] is True
    assert await scalar("SELECT status FROM jobs WHERE id = :j", j=job["id"]) == "DRAFT"


async def test_a_double_press_is_one_payment_and_a_repeated_message_one_package(
    client: Any, mint_token: Any
) -> None:
    async with on_sale():
        employer = await _employer(client, mint_token)
        first, second = await _job(client, employer), await _job(client, employer)

        async def press(job: dict[str, Any]) -> str:
            answer = await client.post(
                f"{BASE}/jobs/{job['id']}/checkout",
                json={"kind": "AUDIO"},
                headers=employer["headers"],
            )
            assert answer.status_code == 201, answer.text
            return str(answer.json()["payment_id"])

        payment = await press(first)
        assert await press(first) == payment
        # The same package for another job is another payment, never this one.
        assert await press(second) != payment

        await _settle(client, payment)
        await _settle(client, payment)
        view = await overview(client, employer, first)
        other = await overview(client, employer, second)
    assert view["seats"]["total"] == 25 and other["seats"] is None


async def test_a_second_package_adds_seats_and_keeps_the_kind(client: Any, mint_token: Any) -> None:
    async with on_sale():
        employer, job = await bought_job(client, mint_token, kind="AUDIO")
        await buy(client, employer, job, "AUDIO")
        view = await overview(client, employer, job)
        assert view["seats"]["total"] == 50
        # Audio or video is fixed for the job, so only that one is offered.
        assert [offer["kind"] for offer in view["offers"]] == ["AUDIO"]
        changed = await client.post(
            f"{BASE}/jobs/{job['id']}/checkout",
            json={"kind": "VIDEO"},
            headers=employer["headers"],
        )
    assert changed.status_code == 409
    assert changed.json()["code"] == "ai_interview_kind_fixed"


async def test_who_and_what_can_buy(client: Any, mint_token: Any) -> None:
    from tests.integration.test_jobs import _set_kyb

    async with on_sale():
        employer = await _employer(client, mint_token)
        job = await _job(client, employer, publish=False)
        url, body = f"{BASE}/jobs/{job['id']}/checkout", {"kind": "AUDIO"}

        viewer = await _member(client, mint_token, employer, "EMPLOYER_VIEWER")
        assert (await client.post(url, json=body, headers=viewer["headers"])).status_code == 403
        stranger = await _employer(client, mint_token)
        assert (await client.post(url, json=body, headers=stranger["headers"])).status_code == 404
        assert (
            await client.get(f"{BASE}/jobs/{job['id']}", headers=stranger["headers"])
        ).status_code == 404

        await _set_kyb(employer["tenant_id"], "DRAFT")
        refused = await client.post(url, json=body, headers=employer["headers"])
        assert refused.json()["code"] == "kyb_required", refused.text
        assert (await overview(client, employer, job))["cannot_buy_reason"] == "NOT_VERIFIED"
        await _set_kyb(employer["tenant_id"], "APPROVED")

        elsewhere = await _job(
            client,
            employer,
            publish=False,
            details={
                "application": {"method": "EXTERNAL", "external_url": "https://example.com/apply"}
            },
        )
        away = await client.post(
            f"{BASE}/jobs/{elsewhere['id']}/checkout", json=body, headers=employer["headers"]
        )
        assert away.status_code == 409 and away.json()["code"] == "ai_interview_not_for_this_job"
        assert (await overview(client, employer, elsewhere))[
            "cannot_buy_reason"
        ] == "APPLIES_ELSEWHERE"

        live = await _job(client, employer)
        await client.post(f"/api/v1/employer/jobs/{live['id']}/close", headers=employer["headers"])
        closed = await client.post(
            f"{BASE}/jobs/{live['id']}/checkout", json=body, headers=employer["headers"]
        )
        assert closed.status_code == 409


async def test_off_the_shelf_it_cannot_be_bought_and_what_was_sold_still_works(
    client: Any, mint_token: Any
) -> None:
    async with on_sale():
        employer, job = await bought_job(client, mint_token)
    async with config_row("ai_interviews.sale", {"enabled": False}):
        refused = await client.post(
            f"{BASE}/jobs/{job['id']}/checkout",
            json={"kind": "AUDIO"},
            headers=employer["headers"],
        )
        assert refused.status_code == 404
        assert refused.json()["code"] == "ai_interview_not_offered"
        view = await overview(client, employer, job)
        assert view["can_buy"] is False and view["offers"] == []
        assert view["seats"]["total"] == 25
        assert (await save_questions(client, employer, job, (Q1, True))).status_code == 200


async def test_the_database_refuses_a_package_nobody_paid_for(client: Any, mint_token: Any) -> None:
    async with on_sale():
        employer = await _employer(client, mint_token)
        job = await _job(client, employer)
        checkout = await client.post(
            f"{BASE}/jobs/{job['id']}/checkout",
            json={"kind": "AUDIO"},
            headers=employer["headers"],
        )
    sql = (
        "INSERT INTO ai_interview_packages (id, tenant_id, job_id, checkout_id, payment_id, "
        "kind, seats) SELECT :id, c.tenant_id, c.job_id, c.id, :p, c.kind, c.seats "
        "FROM ai_interview_checkouts c WHERE c.job_id = :j"
    )
    params = {"id": new_id(), "p": checkout.json()["payment_id"], "j": job["id"]}
    with pytest.raises(DBAPIError, match="AI_INTERVIEW_GUARD"):
        await as_migrator(sql, **params)
    with pytest.raises(DBAPIError, match="AI_INTERVIEW_GUARD"):
        await as_app(sql, tenant=employer["tenant_id"], **params)


# --- the employer's questions -------------------------------------------------------
async def test_questions_are_saved_in_order_and_replaced_as_a_list(
    client: Any, mint_token: Any
) -> None:
    async with on_sale():
        employer, job = await bought_job(client, mint_token)
        saved = await save_questions(client, employer, job, (Q1, True), (Q2, False))
        assert saved.status_code == 200, saved.text
        assert [(q["text"], q["priority"]) for q in saved.json()["questions"]] == [
            (Q1, True),
            (Q2, False),
        ]
        await save_questions(client, employer, job, (Q2, True))
        view = await overview(client, employer, job)
    assert [(q["text"], q["priority"]) for q in view["questions"]] == [(Q2, True)]


@pytest.mark.parametrize(
    ("questions", "problem"),
    [
        ([("Are you married or planning to be?", True)], "question_too_personal"),
        ([("Why?", True)], "question_too_short"),
        ([(Q1, True), (Q1.upper(), False)], "question_repeated"),
    ],
)
async def test_a_question_that_cannot_be_asked_is_named(
    client: Any, mint_token: Any, questions: list[tuple[str, bool]], problem: str
) -> None:
    async with on_sale():
        employer, job = await bought_job(client, mint_token)
        refused = await save_questions(client, employer, job, *questions)
        assert refused.status_code == 422, refused.text
        assert refused.json()["code"] == "ai_interview_questions_invalid"
        assert refused.json()["params"]["problems"] == [
            {"index": len(questions) - 1, "problem": problem}
        ]
        assert (await overview(client, employer, job))["questions"] == []


async def test_six_priority_questions_at_most(client: Any, mint_token: Any) -> None:
    asked = [
        "Describe a ledger you built from nothing.",
        "How would you train a new cashier here?",
        "Which spreadsheet formulas do you rely on daily?",
        "Tell me about a supplier dispute you settled.",
        "What would you check before paying an invoice?",
        "When did you last disagree with a manager?",
        "How do you keep passwords and cash safe?",
    ]
    async with on_sale():
        employer, job = await bought_job(client, mint_token)
        full = await save_questions(client, employer, job, *[(q, True) for q in asked[:6]])
        assert full.status_code == 200, full.text
        over = await save_questions(client, employer, job, *[(q, True) for q in asked])
    assert over.status_code == 422
    assert over.json()["code"] == "ai_interview_too_many_priority"


# --- inviting, and the seats ----------------------------------------------------------
async def test_an_invitation_reserves_a_seat_and_moves_the_applicant_on(
    client: Any, mint_token: Any
) -> None:
    async with on_sale():
        employer, job = await bought_job(client, mint_token)
        a = await passed_applicant(client, mint_token, employer, job)
        invited = await invite(client, a)
        assert invited.status_code == 201, invited.text
        view = await overview(client, employer, job)

    body = invited.json()
    assert body["state"] == "INVITED" and body["offered_kind"] == "AUDIO"
    assert when(body["expires_at"]) - when(body["invited_at"]) == timedelta(days=7)
    assert body["seats"] == view["seats"]
    assert view["seats"] == {"total": 25, "used": 0, "reserved": 1, "remaining": 24}
    assert await _stage(a["id"]) == "INTERVIEW"


async def test_only_an_applicant_who_was_passed_can_be_invited(
    client: Any, mint_token: Any
) -> None:
    async with on_sale():
        employer, job = await bought_job(client, mint_token)
        candidate = await _candidate(mint_token)
        applied = await _apply(client, candidate, job)
        a = {"employer": employer, "candidate": candidate, "job": job, "id": applied.json()["id"]}
        early = await invite(client, a)
        assert early.status_code == 409 and early.json()["code"] == "ai_interview_not_passed"

        await _move(client, a, "SHORTLISTED")
        viewer = await _member(client, mint_token, employer, "EMPLOYER_VIEWER")
        assert (await invite(client, a, viewer)).status_code == 403
        assert (await invite(client, a, await _employer(client, mint_token))).status_code == 404
        assert (await invite(client, a)).status_code == 201
        again = await invite(client, a)
        assert again.status_code == 409 and again.json()["code"] == "ai_interview_already_invited"

        await _move(client, a, "REJECTED")
        gone = await invite(client, a)
    assert gone.status_code == 409 and gone.json()["code"] == "ai_interview_not_passed"


async def test_a_job_without_a_package_invites_nobody(client: Any, mint_token: Any) -> None:
    async with on_sale():
        employer = await _employer(client, mint_token)
        job = await _job(client, employer)
        a = await passed_applicant(client, mint_token, employer, job)
        refused = await invite(client, a)
    assert refused.status_code == 409 and refused.json()["code"] == "ai_interview_not_bought"


async def test_the_last_seat_is_sold_once_when_two_recruiters_press_together(
    client: Any, mint_token: Any
) -> None:
    async with on_sale():
        employer, job = await bought_job(client, mint_token, seats=1)
        one = await passed_applicant(client, mint_token, employer, job)
        two = await passed_applicant(client, mint_token, employer, job)
        answers = await asyncio.gather(invite(client, one), invite(client, two))
        view = await overview(client, employer, job)
    assert sorted(a.status_code for a in answers) == [201, 409]
    [refused] = [a for a in answers if a.status_code == 409]
    assert refused.json()["code"] == "ai_interview_no_seats"
    assert view["seats"] == {"total": 1, "used": 0, "reserved": 1, "remaining": 0}


async def test_an_expired_or_cancelled_invitation_gives_the_seat_back(
    client: Any, mint_token: Any
) -> None:
    async with on_sale():
        employer, job = await bought_job(client, mint_token, seats=1)
        one = await passed_applicant(client, mint_token, employer, job)
        two = await passed_applicant(client, mint_token, employer, job)
        first = (await invite(client, one)).json()
        assert (await invite(client, two)).status_code == 409

        # Nothing has to run for a lapsed invitation to stop holding a seat.
        await age_invitation(first["id"], days=8)
        second = await invite(client, two)
        assert second.status_code == 201, second.text

        cancelled = await client.delete(
            f"{BASE}/applications/{two['id']}/invitation", headers=employer["headers"]
        )
        assert cancelled.status_code == 200 and cancelled.json()["state"] == "CANCELLED"
        # The lapsed one can be invited again, though no task has marked it yet.
        assert (await invite(client, one)).status_code == 201
        view = await overview(client, employer, job)
    assert view["seats"] == {"total": 1, "used": 0, "reserved": 1, "remaining": 0}


async def test_the_database_refuses_a_seat_that_was_not_bought(
    client: Any, mint_token: Any
) -> None:
    async with on_sale():
        employer, job = await bought_job(client, mint_token, seats=1)
        one = await passed_applicant(client, mint_token, employer, job)
        two = await passed_applicant(client, mint_token, employer, job)
        assert (await invite(client, one)).status_code == 201
    now = datetime.now(UTC)
    owner = await scalar(
        "SELECT invited_by FROM ai_interviews WHERE application_id = :a", a=one["id"]
    )
    with pytest.raises(DBAPIError, match="AI_INTERVIEW_NO_SEATS"):
        await as_app(
            "INSERT INTO ai_interviews (id, tenant_id, job_id, application_id, candidate_id, "
            "offered_kind, state, invited_by, invited_at, expires_at) VALUES "
            "(:id, :t, :j, :a, :c, 'AUDIO', 'INVITED', :by, :now, :exp)",
            tenant=employer["tenant_id"],
            id=new_id(),
            t=employer["tenant_id"],
            j=job["id"],
            a=two["id"],
            c=two["candidate"]["id"],
            by=owner,
            now=now,
            exp=now + timedelta(days=7),
        )


async def test_closing_the_job_or_rejecting_cancels_an_unopened_invitation(
    client: Any, mint_token: Any
) -> None:
    async with on_sale():
        employer, job = await bought_job(client, mint_token)
        rejected = await passed_applicant(client, mint_token, employer, job)
        waiting = await passed_applicant(client, mint_token, employer, job)
        await invite(client, rejected)
        await invite(client, waiting)

        await _move(client, rejected, "REJECTED")
        [row] = await rows(
            "SELECT state, end_reason FROM ai_interviews WHERE application_id = :a",
            a=rejected["id"],
        )
        assert row == {"state": "CANCELLED", "end_reason": "APPLICATION_CLOSED"}

        closed = await client.post(
            f"/api/v1/employer/jobs/{job['id']}/close", headers=employer["headers"]
        )
        assert closed.status_code == 200, closed.text
        [row] = await rows(
            "SELECT state, end_reason FROM ai_interviews WHERE application_id = :a",
            a=waiting["id"],
        )
        view = await overview(client, employer, job)
    assert row == {"state": "CANCELLED", "end_reason": "JOB_CLOSED"}
    assert view["seats"]["remaining"] == 25 and view["can_buy"] is False


def test_a_students_application_cannot_run_out_while_their_interview_is_open() -> None:
    """Inviting restarts the employer's clock, so the silence that releases a
    student has to outlast the whole invitation."""
    from app.modules.ai_interviews.domain import FINISH_HOURS, INVITATION_DAYS
    from app.modules.applications.domain import DEFAULT_EXPIRY_RULES

    whole = timedelta(days=INVITATION_DAYS, hours=FINISH_HOURS)
    assert timedelta(days=DEFAULT_EXPIRY_RULES.inactive_days) > whole
