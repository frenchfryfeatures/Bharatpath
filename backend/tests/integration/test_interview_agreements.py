"""A box a student ticked once is remembered, with the time (2026-12-24).

The apps read `agreements` from the offer and skip a screen that is already
agreed to. The time kept is when the student first went ahead, whatever is
sent again later, and nothing here is told to them.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from app.modules.interview.service import AGREEMENT_VERSIONS
from app.modules.interview.visual_copy import VIDEO_CONSENT_VERSION
from app.modules.privacy import repository as privacy_repository
from tests.conftest import _seed_url, sessions
from tests.integration.test_interview import BASE, _catalogue, _paying
from tests.integration.test_payments import _scalar
from tests.integration.test_resume_intake import FakeS3
from tests.integration.test_video_interview import Looking, _start_video, fake_s3, video_on

pytestmark = pytest.mark.integration

__all__ = ["_catalogue", "fake_s3", "video_on"]  # fixtures shared with the interview tests


async def _agree(client: Any, me: dict[str, Any], kind: str, version: str | None = None) -> Any:
    return await client.post(
        f"{BASE}/agreements",
        json={"kind": kind, "version": version or AGREEMENT_VERSIONS[kind], "accepted": True},
        headers=me["headers"],
    )


async def _agreed(client: Any, me: dict[str, Any]) -> Any:
    offer = await client.get(f"{BASE}/offer", headers=me["headers"])
    assert offer.status_code == 200, offer.text
    return offer.json()["agreements"]


async def _when(me: dict[str, Any], kind: str) -> Any:
    return await _scalar(
        "SELECT agreed_at FROM interview_agreements "
        "WHERE user_id = :u AND kind = :k AND withdrawn_at IS NULL",
        u=me["id"],
        k=kind,
    )


async def test_a_tick_is_kept_with_the_time_it_was_first_sent(client: Any, mint_token: Any) -> None:
    me = await _paying(client, mint_token)
    assert await _agreed(client, me) == {}

    assert (await _agree(client, me, "AUDIO_PRIVACY")).status_code == 204
    assert await _agreed(client, me) == {"AUDIO_PRIVACY": AGREEMENT_VERSIONS["AUDIO_PRIVACY"]}
    first = await _when(me, "AUDIO_PRIVACY")
    assert abs(datetime.now(UTC) - first) < timedelta(minutes=5)

    assert (await _agree(client, me, "AUDIO_PRIVACY")).status_code == 204
    assert await _when(me, "AUDIO_PRIVACY") == first
    rows = "SELECT count(*) FROM interview_agreements WHERE user_id = :u"
    assert await _scalar(rows, u=me["id"]) == 1


async def test_agreeing_to_audio_says_nothing_about_video_or_anyone_else(
    client: Any, mint_token: Any
) -> None:
    me = await _paying(client, mint_token)
    await _agree(client, me, "AUDIO_PRIVACY")
    assert "VIDEO_PRIVACY" not in await _agreed(client, me)
    assert await _agreed(client, await _paying(client, mint_token)) == {}


async def test_new_words_are_asked_for_again(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    me = await _paying(client, mint_token)
    await _agree(client, me, "VIDEO_PRIVACY")
    monkeypatch.setitem(AGREEMENT_VERSIONS, "VIDEO_PRIVACY", "privacy-next")
    assert await _agreed(client, me) == {}

    old = await _agree(client, me, "VIDEO_PRIVACY", "privacy-2")
    assert old.status_code == 409 and old.json()["code"] == "interview_agreement_changed"
    assert (await _agree(client, me, "VIDEO_PRIVACY")).status_code == 204
    assert await _agreed(client, me) == {"VIDEO_PRIVACY": "privacy-next"}


async def test_an_empty_box_is_never_an_agreement(client: Any, mint_token: Any) -> None:
    me = await _paying(client, mint_token)
    for accepted in (False, None, "true"):
        body = {"kind": "AUDIO_PRIVACY", "version": "privacy-1", "accepted": accepted}
        said = await client.post(f"{BASE}/agreements", json=body, headers=me["headers"])
        assert said.status_code == 422
    assert await _agreed(client, me) == {}


async def test_being_recorded_is_agreed_to_only_while_video_is_offered(
    client: Any, mint_token: Any
) -> None:
    me = await _paying(client, mint_token)
    said = await _agree(client, me, "VIDEO_RECORDING")
    assert said.status_code == 404 and said.json()["code"] == "interview_video_not_offered"


async def test_a_camera_given_up_is_asked_about_again(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]
    for kind in ("VIDEO_PRIVACY", "VIDEO_RECORDING"):
        assert (await _agree(client, me, kind)).status_code == 204
    before = await _when(me, "VIDEO_RECORDING")

    await client.delete(f"{BASE}/sessions/{sid}/camera", headers=me["headers"])
    assert await _agreed(client, me) == {"VIDEO_PRIVACY": AGREEMENT_VERSIONS["VIDEO_PRIVACY"]}

    assert (await _agree(client, me, "VIDEO_RECORDING")).status_code == 204
    assert (await _agreed(client, me))["VIDEO_RECORDING"] == VIDEO_CONSENT_VERSION
    assert await _when(me, "VIDEO_RECORDING") > before


async def test_the_export_has_the_times_and_erasure_removes_them(
    client: Any, mint_token: Any
) -> None:
    me = await _paying(client, mint_token)
    await _agree(client, me, "SCORE_NOTICE")
    user_id = uuid.UUID(str(me["id"]))
    async with sessions(_seed_url())() as session, session.begin():
        kept = await privacy_repository.export_section(
            session, section="interview_agreements", user_id=user_id
        )
        assert [row["kind"] for row in kept] == ["SCORE_NOTICE"] and kept[0]["agreed_at"]
        counts = await privacy_repository.erase_candidate(
            session, user_id=user_id, policy_version="test"
        )
    assert counts["interview_agreements"] == 1
