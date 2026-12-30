"""A company block covers all recruiters and queued notifications."""

from typing import Any

import pytest

from tests.integration.test_application_messages import _send_message
from tests.integration.test_candidate_marketplace import _job, _subscribe
from tests.integration.test_notifications import INBOX, _dispatch, _event_id
from tests.integration.test_pipeline import _applied
from tests.integration.test_shortlist import INVITATIONS, _opened, _shortlist

pytestmark = pytest.mark.integration


async def test_block_and_unblock_employer(client: Any, mint_token: Any) -> None:
    a = await _applied(client, mint_token)
    headers = a["candidate"]["headers"]
    base = "/api/v1/candidate/applications"
    blocks = f"{base}/employer-blocks"
    job = a["job"]["id"]
    url = f"{blocks}/{job}"
    messages = f"{base}/{a['id']}/messages"
    board = f"{base}/board"
    detail = f"{base}/{a['id']}"
    assert (await client.get(detail, headers=headers)).status_code == 200
    assert a["id"] in {
        item["id"] for item in (await client.get(board, headers=headers)).json()["items"]
    }
    refused = await _send_message(client, a, kind="GENERAL", body="Please share your OTP")
    assert refused.status_code == 422, refused.text
    assert refused.json()["code"] == "message_content_refused"
    visible = await _send_message(client, a, kind="GENERAL", body="Check your email.")
    await _dispatch(await _event_id("applications.message_sent", visible.json()["id"]))
    before = await client.get(INBOX, headers=headers)
    assert any(r["template_code"] == "IN_APP_EMPLOYER_MESSAGE" for r in before.json()["items"])
    sent = await _send_message(client, a, kind="GENERAL", body="Please call us.")
    assert sent.status_code == 201, sent.text
    event = await _event_id("applications.message_sent", sent.json()["id"])
    assert (await client.get(blocks, headers=headers)).json() == []
    assert (await client.put(url, headers=a["employer"]["headers"])).status_code == 403
    for _ in range(2):
        response = await client.put(url, headers=headers)
        assert response.status_code == 204, response.text
    mine = await client.get(blocks, params={"job_id": job}, headers=headers)
    assert mine.json() == [{"job_id": job, "name": a["employer"]["name"]}]
    assert (await client.get(messages, headers=headers)).json() == []
    assert (await client.get(detail, headers=headers)).status_code == 404
    page = (await client.get(board, headers=headers)).json()
    assert a["id"] not in {item["id"] for item in page["items"]}
    assert a["employer"]["name"] not in page["companies"]
    assert await _dispatch(event) == []
    after = await client.get(INBOX, headers=headers)
    assert not any(r["template_code"] == "IN_APP_EMPLOYER_MESSAGE" for r in after.json()["items"])
    assert after.json()["unread"] < before.json()["unread"]
    refused = await _send_message(client, a, kind="GENERAL", body="Can you call again?")
    assert refused.status_code == 409, refused.text
    other = await _applied(client, mint_token, employer=a["employer"])
    assert (await client.get(blocks, headers=other["candidate"]["headers"])).json() == []
    assert (await client.delete(url, headers=other["candidate"]["headers"])).status_code == 204
    assert len((await client.get(blocks, headers=headers)).json()) == 1
    assert (await client.delete(url, headers=headers)).status_code == 204
    assert (await client.get(blocks, headers=headers)).json() == []
    assert (await client.get(messages, headers=headers)).json()[-1]["id"] == sent.json()["id"]
    assert (await client.get(detail, headers=headers)).status_code == 200
    assert a["id"] in {
        item["id"] for item in (await client.get(board, headers=headers)).json()["items"]
    }
    assert (await _send_message(client, a, kind="GENERAL", body="Welcome back.")).status_code == 201


async def test_block_hides_company_jobs_and_existing_invites(client: Any, mint_token: Any) -> None:
    employer, candidate = await _opened(client, mint_token)
    headers = candidate["headers"]
    await _subscribe(candidate["id"])
    job = await _job(client, employer)
    other_job = await _job(client, employer)
    invitation = await _shortlist(client, employer, candidate, other_job)
    assert invitation.status_code == 201, invitation.text
    job_url = "/api/v1/candidate/jobs/" + job["id"]
    other_url = "/api/v1/candidate/jobs/" + other_job["id"]
    url = "/api/v1/candidate/applications/employer-blocks/" + job["id"]
    before = await client.get(job_url, headers=headers)
    assert before.status_code == 200, before.text
    assert (await client.put(job_url + "/saved", headers=headers)).status_code in (200, 204)
    assert (await client.put(url, headers=headers)).status_code == 204
    assert (await client.get(job_url, headers=headers)).status_code == 404
    assert (await client.get(other_url, headers=headers)).status_code == 404
    assert (await client.get(INVITATIONS, headers=headers)).json()["items"] == []
    feed = (await client.get("/api/v1/candidate/jobs", headers=headers)).json()["items"]
    assert not {job["id"], other_job["id"]}.intersection(item["id"] for item in feed)
    assert (await client.delete(url, headers=headers)).status_code == 204
    assert (await client.get(job_url, headers=headers)).status_code == 200
    assert (await client.get(other_url, headers=headers)).status_code == 200
    restored = (await client.get(INVITATIONS, headers=headers)).json()["items"]
    assert [r["id"] for r in restored] == [invitation.json()["id"]]
