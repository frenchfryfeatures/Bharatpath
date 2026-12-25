"""An AI Interview's messages, from the event to the inbox."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

import pytest

from app.modules.notifications.domain import format_moment
from tests.integration.ai_interview_helpers import MINE as STUDENT
from tests.integration.ai_interview_helpers import (
    as_migrator,
    bought_job,
    invite,
    on_sale,
    passed_applicant,
    when,
)
from tests.integration.test_notifications import _dispatch, _event_id, _give_email, _rows
from tests.integration.test_pipeline import _member

pytestmark = pytest.mark.integration


@pytest.fixture(autouse=True)
async def _on_sale() -> AsyncIterator[None]:
    async with on_sale():
        yield


async def _told(interview_id: str, event: str) -> list[dict[str, Any]]:
    event_id = await _event_id(f"ai_interviews.{event}", interview_id)
    await _dispatch(event_id)
    return await _rows(source_event_id=event_id)


async def test_the_student_reads_who_invited_them_and_until_when(
    client: Any, mint_token: Any
) -> None:
    employer, job = await bought_job(client, mint_token)
    a = await passed_applicant(client, mint_token, employer, job)
    await _give_email(a["candidate"]["id"])
    sent = (await invite(client, a)).json()

    told = {r["template_code"]: r for r in await _told(sent["id"], "invited")}
    assert set(told) == {"EMAIL_AI_INTERVIEW_INVITED", "IN_APP_AI_INTERVIEW_INVITED"}
    row = told["IN_APP_AI_INTERVIEW_INVITED"]
    assert str(row["user_id"]) == str(a["candidate"]["id"])
    assert format_moment(when(sent["expires_at"])) in row["body"]

    inbox = await client.get("/api/v1/notifications", headers=a["candidate"]["headers"])
    (item,) = [
        i for i in inbox.json()["items"] if i["template_code"] == "IN_APP_AI_INTERVIEW_INVITED"
    ]
    assert item["destination"] == {"kind": "AI_INTERVIEW", "id": sent["id"]}
    assert format_moment(when(sent["expires_at"])) in item["body"] and "{" not in item["body"]


async def test_the_recruiter_who_invited_hears_it_was_declined(
    client: Any, mint_token: Any
) -> None:
    employer, job = await bought_job(client, mint_token)
    recruiter = await _member(client, mint_token, employer, "EMPLOYER_RECRUITER")
    a = await passed_applicant(client, mint_token, employer, job)
    sent = (await invite(client, a, recruiter)).json()
    declined = await client.post(
        f"{STUDENT}/{sent['id']}/decline", headers=a["candidate"]["headers"]
    )
    assert declined.status_code == 200, declined.text
    (row,) = await _told(sent["id"], "declined")
    assert str(row["user_id"]) == str(recruiter["user_id"])


async def test_somebody_who_left_the_company_hears_nothing_more(
    client: Any, mint_token: Any
) -> None:
    """The owners do instead."""
    employer, job = await bought_job(client, mint_token)
    recruiter = await _member(client, mint_token, employer, "EMPLOYER_RECRUITER")
    a = await passed_applicant(client, mint_token, employer, job)
    sent = (await invite(client, a, recruiter)).json()
    await as_migrator(
        "UPDATE memberships SET status = 'REVOKED' WHERE tenant_id = :t AND user_id = "
        "(SELECT invited_by FROM ai_interviews WHERE id = :i)",
        t=employer["tenant_id"],
        i=sent["id"],
    )
    await client.post(f"{STUDENT}/{sent['id']}/decline", headers=a["candidate"]["headers"])
    (row,) = await _told(sent["id"], "declined")
    owner = (await client.get("/api/v1/auth/me", headers=employer["headers"])).json()
    assert str(row["user_id"]) == str(owner["user_id"])
