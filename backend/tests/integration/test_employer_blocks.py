"""A company block covers all recruiters and queued notifications."""

from typing import Any

import pytest

from tests.integration.test_application_messages import _send_message
from tests.integration.test_notifications import INBOX, _dispatch, _event_id
from tests.integration.test_pipeline import _applied

pytestmark = pytest.mark.integration


async def test_block_and_unblock_employer(client: Any, mint_token: Any) -> None:
    a = await _applied(client, mint_token)
    headers = a["candidate"]["headers"]
    base = "/api/v1/candidate/applications"
    blocks = f"{base}/employer-blocks"
    job = a["job"]["id"]
    url = f"{blocks}/{job}"
    messages = f"{base}/{a['id']}/messages"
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
    assert (await _send_message(client, a, kind="GENERAL", body="Welcome back.")).status_code == 201
