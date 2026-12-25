"""Through HTTP and the database: an interview with the camera on (2026-12-23).

What it costs and who may start one, the photos going up, their review and
deletion, turning the camera off, and the camera section of the report. The
rules themselves are in `tests/unit/test_interview_visual_domain.py`.

The model is a stub or a fake passed in; S3 is `FakeS3`.
"""

from __future__ import annotations

import io
import uuid
from collections.abc import AsyncIterator, Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from PIL import Image
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.modules.interview import visual_service
from app.modules.interview.bank import QUESTIONS_PER_SESSION
from app.modules.interview.vision import (
    MAX_EDGE_PX,
    Photo,
    StubVisionProvider,
    VisionReply,
    VisionUnavailableError,
    prepare_photo,
)
from app.modules.interview.visual_copy import LIVE_TIPS, VIDEO_CONSENT_VERSION
from app.modules.interview.visual_domain import photo_key
from app.modules.privacy import repository as privacy_repository
from app.modules.subscriptions.catalogue import INTERVIEW_SESSION_PRODUCT, VIDEO_INTERVIEW_PRODUCT
from tests.conftest import _seed_url, config_row, sessions
from tests.integration.test_admin_console import _staff
from tests.integration.test_interview import (
    APP_URL,
    BASE,
    _answer,
    _buy,
    _catalogue,
    _checked,
    _paying,
)
from tests.integration.test_payments import _scalar, _settle
from tests.integration.test_resume_intake import FakeS3

pytestmark = pytest.mark.integration

__all__ = ["_catalogue"]  # an autouse fixture, shared with the audio tests

AGREED = {"mode": "VIDEO", "consent_version": VIDEO_CONSENT_VERSION}


def _jpeg(*, exif: bool = False) -> bytes:
    out = io.BytesIO()
    image = Image.effect_noise((480, 640), 40).convert("RGB")
    extra: dict[str, Any] = {}
    if exif:
        tags = Image.Exif()
        tags[0x010E] = "taken at home"
        extra["exif"] = tags
    image.save(out, format="JPEG", quality=50, **extra)
    return out.getvalue()


JPEG = _jpeg()


class Looking(StubVisionProvider):
    """The stub, keeping what it was shown; `change` alters every photo."""

    def __init__(self, **change: Any) -> None:
        self.change = change
        self.shown: list[Photo] = []

    async def describe(self, *, photos: Sequence[Photo]) -> VisionReply:
        self.shown.extend(photos)
        reply = await super().describe(photos=photos)
        for photo in reply.raw["photos"]:
            photo.update(self.change)
        return VisionReply(reply.raw, 1000, 200)


class Broken(StubVisionProvider):
    calls = 0

    async def describe(self, *, photos: Sequence[Photo]) -> VisionReply:
        self.calls += 1
        return VisionReply({"photos": []})


class Unreachable(StubVisionProvider):
    async def describe(self, *, photos: Sequence[Photo]) -> VisionReply:
        raise VisionUnavailableError("timeout")


@pytest.fixture
def fake_s3(monkeypatch: pytest.MonkeyPatch) -> FakeS3:
    from app.core import storage

    fake = FakeS3()
    for name in (
        "head_object",
        "read_head_bytes",
        "read_whole_object",
        "delete_object",
        "delete_prefix",
        "presign_put",
    ):
        monkeypatch.setattr(storage, name, getattr(fake, name))
    return fake


@pytest.fixture
async def video_on(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[Looking]:
    provider = Looking()
    monkeypatch.setattr(visual_service, "get_vision_provider", lambda: provider)
    async with config_row("interview.video", {"enabled": True}):
        yield provider


async def _start_video(client: Any, fake: FakeS3, me: dict[str, Any]) -> dict[str, Any]:
    await _checked(client, me, fake)
    checkout = await client.post(
        f"{BASE}/checkout",
        json={**AGREED, "acknowledge_no_score_increase": True},
        headers=me["headers"],
    )
    assert checkout.status_code == 201, checkout.text
    assert checkout.json()["amount_minor"] == VIDEO_INTERVIEW_PRODUCT.price_minor
    assert await _settle(client, checkout.json()["payment_id"]) == "APPLIED"
    started = await client.post(f"{BASE}/sessions", json=AGREED, headers=me["headers"])
    assert started.status_code == 201, started.text
    return dict(started.json())


async def _ask(client: Any, me: dict[str, Any], sid: str, index: int, sizes: list[int]) -> Any:
    return await client.post(
        f"{BASE}/sessions/{sid}/answers/{index}/photos/upload",
        json={"sizes": sizes},
        headers=me["headers"],
    )


async def _done(client: Any, me: dict[str, Any], sid: str, index: int, off: int = 0) -> Any:
    return await client.post(
        f"{BASE}/sessions/{sid}/answers/{index}/photos/complete",
        json={"camera_off_seconds": off},
        headers=me["headers"],
    )


def _key(url: str) -> str:
    return url.split("bharatpath-interview-audio/", 1)[1].split("?", 1)[0]


async def _photos(
    client: Any, fake: FakeS3, me: dict[str, Any], sid: str, index: int, *, count: int = 4
) -> uuid.UUID:
    ticket = await _ask(client, me, sid, index, [len(JPEG)] * count)
    assert ticket.status_code == 201, ticket.text
    assert len(ticket.json()["urls"]) == count
    for url in ticket.json()["urls"]:
        fake.objects[_key(url)] = JPEG
    assert (await _done(client, me, sid, index)).status_code == 204
    return uuid.UUID(
        str(
            await _scalar(
                "SELECT id FROM interview_photo_sets "
                "WHERE session_id = :s AND question_index::text = :q",
                s=sid,
                q=index,
            )
        )
    )


def _left(fake: FakeS3) -> list[str]:
    return [key for key in fake.objects if key.startswith("interview-photos/")]


async def _review(photo_set_id: uuid.UUID, provider: Any) -> str:
    return await visual_service.review_photos(
        sessions(APP_URL), photo_set_id=photo_set_id, provider=provider
    )


async def _set(photo_set_id: uuid.UUID, column: str) -> Any:
    return await _scalar(f"SELECT {column} FROM interview_photo_sets WHERE id = :i", i=photo_set_id)


async def _sweep(now: datetime | None = None) -> None:
    async with sessions(APP_URL)() as session, session.begin():
        after = None
        while True:
            page = await visual_service.sweep_page(session, now=now, after_id=after)
            after = page.next_after
            if after is None:
                return


async def _finish(client: Any, me: dict[str, Any], sid: str) -> None:
    done = await client.post(f"{BASE}/sessions/{sid}/complete", headers=me["headers"])
    assert done.status_code == 200, done.text


async def _on_camera(client: Any, me: dict[str, Any], sid: str) -> Any:
    report = await client.get(f"{BASE}/sessions/{sid}/report", headers=me["headers"])
    assert report.status_code == 200, report.text
    return report.json()["on_camera"]


# ===========================================================================
# What is offered, and to whom
# ===========================================================================
async def test_video_costs_more_and_is_offered_only_when_switched_on(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert VIDEO_INTERVIEW_PRODUCT.price_minor > INTERVIEW_SESSION_PRODUCT.price_minor
    me = await _paying(client, mint_token)

    async def offered() -> Any:
        return (await client.get(f"{BASE}/offer", headers=me["headers"])).json()

    monkeypatch.setattr(visual_service, "get_vision_provider", lambda: Looking())
    assert (await offered())["video"] is None, "seeded off"
    async with config_row("interview.video", {"enabled": True}):
        offer = await offered()
        assert offer["video"] == {"price_minor": VIDEO_INTERVIEW_PRODUCT.price_minor}
        assert offer["price_minor"] == INTERVIEW_SESSION_PRODUCT.price_minor
        monkeypatch.undo()
        assert (await offered())["video"] is None, "nobody to review the photos"


async def test_finish_early_checks_saved_progress_and_never_scores(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]
    await _answer(client, fake_s3, me, sid, 0)
    offer = (await client.get(f"{BASE}/offer", headers=me["headers"])).json()
    assert offer["answers_saved"] == 1 and offer["questions_total"] == 6
    assert offer["open_session_mode"] == "VIDEO"
    url = f"{BASE}/sessions/{sid}/finish-early"
    stale = await client.post(url, headers=me["headers"], json={"expected_saved": 0})
    assert stale.status_code == 409
    for _ in range(2):
        end = await client.post(url, headers=me["headers"], json={"expected_saved": 1})
        assert end.status_code == 204
    offer = (await client.get(f"{BASE}/offer", headers=me["headers"])).json()
    assert offer["open_session_id"] is None and offer["video_sessions_available"] == 0
    assert (
        await _scalar(
            "SELECT state FROM interview_sessions WHERE id = :s AND completed_at IS NULL", s=sid
        )
        == "ABANDONED"
    )


async def test_video_is_refused_while_it_is_off(
    client: Any, mint_token: Any, fake_s3: FakeS3
) -> None:
    me = await _paying(client, mint_token)
    await _checked(client, me, fake_s3)
    refused = await client.post(f"{BASE}/checkout", json=AGREED, headers=me["headers"])
    assert refused.status_code == 404
    assert refused.json()["code"] == "interview_video_not_offered"
    assert await _scalar("SELECT count(*) FROM payments WHERE user_id = :u", u=me["id"]) == 0


async def test_nothing_is_paid_or_started_without_the_current_consent(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    await _checked(client, me, fake_s3)
    wording = (await client.get(f"{BASE}/video-consent", headers=me["headers"])).json()
    assert wording["version"] == VIDEO_CONSENT_VERSION
    assert wording["confirmations"][0] == "I am 18 or older"

    for path in ("checkout", "sessions"):
        for version in ({}, {"consent_version": "an older one"}):
            refused = await client.post(
                f"{BASE}/{path}", json={"mode": "VIDEO", **version}, headers=me["headers"]
            )
            assert refused.status_code == 409, refused.text
            assert refused.json()["code"] == "interview_video_consent_required"
    assert await _scalar("SELECT count(*) FROM payments WHERE user_id = :u", u=me["id"]) == 0


async def test_each_kind_is_started_from_its_own_purchase(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    await _checked(client, me, fake_s3)
    await _buy(client, me)
    refused = await client.post(f"{BASE}/sessions", json=AGREED, headers=me["headers"])
    assert refused.json()["code"] == "interview_purchase_required"

    # The database says so too, whoever is writing.
    purchase = await _scalar("SELECT id FROM interview_purchases WHERE user_id = :u", u=me["id"])
    check = await _scalar(
        "SELECT id FROM device_checks WHERE user_id = :u ORDER BY checked_at DESC LIMIT 1",
        u=me["id"],
    )
    async with sessions(_seed_url())() as session, session.begin():
        with pytest.raises(DBAPIError, match="a video session starts from a video purchase"):
            await session.execute(
                text(
                    "INSERT INTO interview_sessions (id, user_id, purchase_id, device_check_id, "
                    "session_number, state, question_set_code, question_set_version, mode) VALUES "
                    "(gen_random_uuid(), :u, :p, :d, 1, 'CREATED', 'ADAPTIVE', 'x', 'VIDEO')"
                ),
                {"u": str(me["id"]), "p": str(purchase), "d": str(check)},
            )


async def test_a_video_purchase_can_be_held_as_audio_when_asked(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    await _checked(client, me, fake_s3)
    checkout = await client.post(
        f"{BASE}/checkout",
        json={**AGREED, "acknowledge_no_score_increase": True},
        headers=me["headers"],
    )
    await _settle(client, checkout.json()["payment_id"])
    offer = (await client.get(f"{BASE}/offer", headers=me["headers"])).json()
    assert offer["sessions_available"] == 0 and offer["video_sessions_available"] == 1

    unasked = await client.post(f"{BASE}/sessions", headers=me["headers"])
    assert unasked.json()["code"] == "interview_purchase_required"
    asked = await client.post(
        f"{BASE}/sessions", json={"use_video_purchase": True}, headers=me["headers"]
    )
    assert asked.status_code == 201
    assert asked.json()["mode"] == "AUDIO" and asked.json()["camera"] is None


async def test_starting_records_the_consent_and_tells_the_app_how_often(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    session = await _start_video(client, fake_s3, me)
    assert session["mode"] == "VIDEO"
    assert session["camera"] == {
        "photo_interval_seconds": 5,
        "max_photos": 24,
        "max_photo_bytes": 400 * 1024,
    }
    assert session["questions"][0]["answer_seconds"] == 120
    row = await _scalar(
        "SELECT wording_version FROM interview_video_consents WHERE session_id = :s",
        s=session["id"],
    )
    assert row == VIDEO_CONSENT_VERSION
    async with sessions(APP_URL)() as db, db.begin():
        with pytest.raises(DBAPIError):
            await db.execute(text("UPDATE interview_video_consents SET wording_version = 'x'"))


# ===========================================================================
# Photos: up, looked at, gone
# ===========================================================================
async def test_photos_are_reviewed_then_deleted(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]

    early = await _ask(client, me, sid, 0, [len(JPEG)])
    assert early.json()["code"] == "interview_answer_not_uploaded", "the take that was kept only"

    await _answer(client, fake_s3, me, sid, 0)
    photo_set = await _photos(client, fake_s3, me, sid, 0)
    assert len(_left(fake_s3)) == 4
    event = await _scalar(
        "SELECT count(*) FROM outbox WHERE event_type = 'interview.photos_stored' "
        "AND aggregate_id = :i",
        i=photo_set,
    )
    assert event == 1

    assert await _review(photo_set, video_on) == "REVIEWED"
    assert [p.photo_id for p in video_on.shown] == ["Q1-1", "Q1-2", "Q1-3", "Q1-4"]
    assert _left(fake_s3) == []
    assert await _set(photo_set, "input_tokens") == 1000

    # Delivered twice, asked twice, sent twice: nothing more happens.
    assert await _review(photo_set, video_on) == "REVIEWED"
    assert len(video_on.shown) == 4
    again = await _ask(client, me, sid, 0, [len(JPEG)])
    assert again.status_code == 201 and again.json()["urls"] == []
    assert (await _done(client, me, sid, 0)).status_code == 204


async def test_a_late_photo_is_deleted_once_its_link_has_expired(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]
    await _answer(client, fake_s3, me, sid, 0)
    photo_set = await _photos(client, fake_s3, me, sid, 0)
    await _review(photo_set, video_on)
    assert await _set(photo_set, "photos_deleted_at") is None

    late = photo_key(user_id=me["id"], session_id=sid, question_index=0, slot=2)
    fake_s3.objects[late] = JPEG
    await _sweep(datetime.now(UTC) + timedelta(minutes=20))
    assert _left(fake_s3) == []
    assert await _set(photo_set, "photos_deleted_at") is not None


async def test_an_unusable_answer_is_asked_for_twice_then_given_up(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]
    await _answer(client, fake_s3, me, sid, 0)
    photo_set = await _photos(client, fake_s3, me, sid, 0)
    broken = Broken()
    assert await _review(photo_set, broken) == "FAILED"
    assert broken.calls == 2
    assert await _set(photo_set, "failure_reason") == "review_invalid"
    assert _left(fake_s3) == []


async def test_photos_nobody_could_review_are_gone_within_a_day(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]
    await _answer(client, fake_s3, me, sid, 0)
    photo_set = await _photos(client, fake_s3, me, sid, 0)
    with pytest.raises(VisionUnavailableError):
        await _review(photo_set, Unreachable())
    assert await _set(photo_set, "state") == "STORED"

    async def events() -> Any:
        return await _scalar("SELECT count(*) FROM outbox WHERE aggregate_id = :i", i=photo_set)

    now = datetime.now(UTC)
    await _sweep(now + timedelta(minutes=20))
    assert await events() == 1, "its own retries are still running"
    await _sweep(now + timedelta(minutes=40))
    await _sweep(now + timedelta(minutes=45))
    assert await events() == 2

    await _sweep(now + timedelta(hours=23, minutes=10))
    assert await _set(photo_set, "state") == "FAILED"
    assert _left(fake_s3) == []


async def test_a_photo_is_stripped_and_shrunk_before_it_is_sent() -> None:
    prepared = prepare_photo(_jpeg(exif=True))
    assert prepared is not None
    with Image.open(io.BytesIO(prepared)) as image:
        assert max(image.size) == MAX_EDGE_PX
        assert not image.getexif()
    assert prepare_photo(b"not a picture") is None
    png = io.BytesIO()
    Image.new("RGB", (10, 10)).save(png, format="PNG")
    assert prepare_photo(png.getvalue()) is None


async def test_photo_requests_are_bounded_and_private(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]
    await _answer(client, fake_s3, me, sid, 0)
    for sizes in ([], [10], [500_000], [30_000] * 37):
        assert (await _ask(client, me, sid, 0, sizes)).status_code == 422
    other = await _paying(client, mint_token)
    assert (await _ask(client, other, sid, 0, [30_000])).status_code == 404
    assert (await _done(client, other, sid, 0)).status_code == 404
    off = await client.delete(f"{BASE}/sessions/{sid}/camera", headers=other["headers"])
    assert off.status_code == 404


async def test_an_audio_interview_never_uses_the_camera(
    client: Any, mint_token: Any, fake_s3: FakeS3
) -> None:
    me = await _paying(client, mint_token)
    await _checked(client, me, fake_s3)
    await _buy(client, me)
    started = (await client.post(f"{BASE}/sessions", headers=me["headers"])).json()
    assert started["mode"] == "AUDIO" and started["camera"] is None
    for index in range(QUESTIONS_PER_SESSION):
        await _answer(client, fake_s3, me, started["id"], index)
    refused = await _ask(client, me, started["id"], 0, [30_000])
    assert refused.json()["code"] == "interview_camera_not_in_use"
    await _finish(client, me, started["id"])
    assert await _on_camera(client, me, started["id"]) is None


# ===========================================================================
# Turning the camera off
# ===========================================================================
async def test_turning_the_camera_off_deletes_everything_and_the_interview_goes_on(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]
    await _answer(client, fake_s3, me, sid, 0)
    first = await _photos(client, fake_s3, me, sid, 0)
    await _review(first, video_on)
    await _answer(client, fake_s3, me, sid, 1)
    second = await _photos(client, fake_s3, me, sid, 1)

    for _ in range(2):
        off = await client.delete(f"{BASE}/sessions/{sid}/camera", headers=me["headers"])
        assert off.status_code == 204
    assert _left(fake_s3) == []
    for photo_set in (first, second):
        assert await _set(photo_set, "state") == "REMOVED"
        assert await _set(photo_set, "observations") is None
    # A review already under way changes nothing.
    assert await _review(second, video_on) == "REMOVED"
    assert (await _ask(client, me, sid, 1, [30_000])).status_code == 409

    session = (await client.get(f"{BASE}/sessions/{sid}", headers=me["headers"])).json()
    assert session["mode"] == "VIDEO" and session["camera"] is None
    for index in range(2, QUESTIONS_PER_SESSION):
        await _answer(client, fake_s3, me, sid, index)
    await _finish(client, me, sid)
    assert (await _on_camera(client, me, sid))["status"] == "REMOVED"


async def test_the_camera_goes_off_even_when_storage_refuses(
    client: Any,
    mint_token: Any,
    fake_s3: FakeS3,
    video_on: Looking,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.core import storage

    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]
    await _answer(client, fake_s3, me, sid, 0)
    await _photos(client, fake_s3, me, sid, 0)

    async def refuse(**_: Any) -> None:
        raise RuntimeError("no")

    monkeypatch.setattr(storage, "delete_prefix", refuse)
    off = await client.delete(f"{BASE}/sessions/{sid}/camera", headers=me["headers"])
    assert off.status_code == 204
    monkeypatch.setattr(storage, "delete_prefix", fake_s3.delete_prefix)
    await _sweep(datetime.now(UTC) + timedelta(minutes=20))
    assert _left(fake_s3) == []


# ===========================================================================
# Tips from the review, while the interview goes on
# ===========================================================================
async def _tips(client: Any, me: dict[str, Any], sid: str) -> Any:
    response = await client.get(f"{BASE}/sessions/{sid}/camera/tips", headers=me["headers"])
    assert response.status_code == 200, response.text
    return response.json()["tips"]


async def test_what_the_review_saw_in_the_last_answer_is_a_tip_in_the_next(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]
    assert await _tips(client, me, sid) == []

    video_on.change = {"posture": "slouching"}
    await _answer(client, fake_s3, me, sid, 0)
    photo_set = await _photos(client, fake_s3, me, sid, 0)
    assert await _tips(client, me, sid) == [], "not reviewed yet"
    await _review(photo_set, video_on)
    assert await _tips(client, me, sid) == [
        {"code": "SLOUCHING", "text": LIVE_TIPS["SLOUCHING"]},
    ]

    # The next answer is better, and what was put right is not said again.
    video_on.change = {}
    await _answer(client, fake_s3, me, sid, 1)
    await _review(await _photos(client, fake_s3, me, sid, 1), video_on)
    assert await _tips(client, me, sid) == []

    other = await _paying(client, mint_token)
    theirs = await client.get(f"{BASE}/sessions/{sid}/camera/tips", headers=other["headers"])
    assert theirs.status_code == 404
    await client.delete(f"{BASE}/sessions/{sid}/camera", headers=me["headers"])
    assert await _tips(client, me, sid) == [], "nothing seen is left to speak of"


# ===========================================================================
# The report
# ===========================================================================
async def test_the_report_has_a_camera_section_in_words(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]
    for index in range(QUESTIONS_PER_SESSION):
        await _answer(client, fake_s3, me, sid, index)
        if index < QUESTIONS_PER_SESSION - 1:
            await _review(await _photos(client, fake_s3, me, sid, index), video_on)
    await _finish(client, me, sid)
    assert (await _on_camera(client, me, sid))["status"] == "PENDING", "the last are on their way"

    last = QUESTIONS_PER_SESSION - 1
    assert (await _done(client, me, sid, last, off=60)).status_code == 204
    seen = await _on_camera(client, me, sid)
    assert seen["status"] == "READY" and seen["photos_reviewed"] == 20
    levels = {area["code"]: area["level"] for area in seen["areas"]}
    assert levels["SETTING"] == "FOCUS_AREA" and levels["POSTURE"] == "STRONG"
    [issue] = next(a for a in seen["areas"] if a["code"] == "SETTING")["issues"]
    assert issue["seen"] == (
        "There was a bright light or window behind you in Q1, Q2, Q3, Q4 and Q5."
    )
    assert issue["why"] and issue["fix"] == seen["top_fix"]
    assert issue["example"] == "Bright window behind the chair"
    assert "20 of 20" in issue["frequency"]
    assert all(area["practice"] and area["evidence"] for area in seen["areas"])
    assert seen["noticed"] == [
        {
            "code": "CAMERA_OFF",
            "text": "The camera was off or covered for a while in Q6.",
            "question_indexes": [5],
        }
    ]


async def test_a_phone_that_never_sent_its_photos_does_not_hold_the_report(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]
    for index in range(QUESTIONS_PER_SESSION):
        await _answer(client, fake_s3, me, sid, index)
    await _finish(client, me, sid)
    async with sessions(APP_URL)() as session, session.begin():
        waiting = await visual_service.on_camera(
            session, user_id=me["id"], session_id=uuid.UUID(sid)
        )
        later = await visual_service.on_camera(
            session,
            user_id=me["id"],
            session_id=uuid.UUID(sid),
            now=datetime.now(UTC) + timedelta(minutes=16),
        )
    assert waiting is not None and waiting.status == "PENDING"
    assert later is not None and later.status == "NOT_ENOUGH"


async def test_what_the_camera_saw_never_reaches_scoring_integrity_or_anyone_else(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    from app.modules.interview.events import PHOTOS_STORED
    from app.tasks.routing import EVENT_SUBSCRIPTIONS

    assert EVENT_SUBSCRIPTIONS[PHOTOS_STORED] == ("interview.review_photos",)
    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]
    await _answer(client, fake_s3, me, sid, 0)
    photo_set = await _photos(client, fake_s3, me, sid, 0)
    before = await _scalar("SELECT count(*) FROM outbox WHERE aggregate_id = :i", i=sid)
    await _review(photo_set, Looking(real_people="two_or_more", posture="lying_down"))
    assert before == await _scalar("SELECT count(*) FROM outbox WHERE aggregate_id = :i", i=sid)
    assert await _scalar("SELECT count(*) FROM scores WHERE user_id = :u", u=me["id"]) == 0


# ===========================================================================
# Erasure and export
# ===========================================================================
async def test_erasure_finds_every_photo_and_the_export_says_what_was_seen(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    """No row holds a photo's key, so the erasure rebuilds it in SQL. This
    holds that SQL to `photo_key`, the one the upload used."""
    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]
    await _answer(client, fake_s3, me, sid, 0)
    photo_set = await _photos(client, fake_s3, me, sid, 0)
    user_id = uuid.UUID(str(me["id"]))
    async with sessions(_seed_url())() as session, session.begin():
        keys = await privacy_repository.erasable_object_keys(session, user_id=user_id)
    assert set(_left(fake_s3)) <= {key for kind, key in keys if kind == "interview_audio"}

    await _review(photo_set, video_on)
    async with sessions(_seed_url())() as session, session.begin():
        export = await privacy_repository.export_section(
            session, section="interview_camera", user_id=user_id
        )
        assert export[0]["observations"][0]["lighting"] == "bright_behind"
        counts = await privacy_repository.erase_candidate(
            session, user_id=user_id, policy_version="test"
        )
    assert counts["interview_photo_sets"] == 1 and counts["interview_video_consents"] == 1


# ===========================================================================
# What staff see of it: how many, never what the camera saw
# ===========================================================================
async def _figures(client: Any, admin: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    base = "/api/v1/admin/analytics"
    addons = await client.get(f"{base}/addons", headers=admin["headers"])
    revenue = await client.get(f"{base}/revenue", headers=admin["headers"])
    assert (addons.status_code, revenue.status_code) == (200, 200), addons.text + revenue.text
    practice = addons.json()["interviews"]
    kinds = {row["kind"]: row for row in practice["by_kind"]}
    assert list(kinds) == ["AUDIO", "VIDEO"], "both, sold or not"
    for name in practice.keys() - {"by_kind"}:
        assert practice[name] == sum(row[name] for row in kinds.values()), name
    paid = {row["key"]: row["amount_minor"] for row in revenue.json()["by_purpose"]}
    return kinds, paid


async def test_staff_see_audio_and_video_interviews_apart(
    client: Any, mint_token: Any, fake_s3: FakeS3, video_on: Looking
) -> None:
    """The client, 2026-12-25. Until then the two were one figure."""
    admin = await _staff(mint_token)
    before, paid_before = await _figures(client, admin)

    me = await _paying(client, mint_token)
    sid = (await _start_video(client, fake_s3, me))["id"]
    for index in range(QUESTIONS_PER_SESSION):
        await _answer(client, fake_s3, me, sid, index)
    await _finish(client, me, sid)
    other = await _paying(client, mint_token)
    await _checked(client, other, fake_s3)
    await _buy(client, other)

    after, paid_after = await _figures(client, admin)

    def more(kind: str) -> dict[str, int]:
        return {k: after[kind][k] - before[kind][k] for k in after[kind] if k != "kind"}

    nothing = {"started": 0, "completed": 0, "evaluated": 0, "evaluation_failed": 0}
    assert more("VIDEO") == {
        **nothing,
        "purchased": 1,
        "started": 1,
        "completed": 1,
        "revenue_minor": VIDEO_INTERVIEW_PRODUCT.price_minor,
    }
    assert more("AUDIO") == {
        **nothing,
        "purchased": 1,
        "revenue_minor": INTERVIEW_SESSION_PRODUCT.price_minor,
    }
    for product in (INTERVIEW_SESSION_PRODUCT, VIDEO_INTERVIEW_PRODUCT):
        assert paid_after[product.code] - paid_before.get(product.code, 0) == product.price_minor, (
            product.code
        )
