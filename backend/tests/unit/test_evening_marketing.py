"""Month-long variation, local windows, midnight expiry and ranking."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest

from app.core.i18n import LOCALE_CODES, load_bundle
from app.modules.notifications import marketing, policy


def test_thirty_day_rotation_is_stable_diverse_and_personalized():
    def simulate(user):
        history = []
        for day in range(30):
            for slot in (0, 1, 3):
                key = f"{user}:{day}:{slot}"
                suggestion = marketing.select([], history, key, slot, True, False)
                assert suggestion == marketing.select([], history, key, slot, True, False)
                assert suggestion and suggestion.kind not in [h["variant"] for h in history[:4]]
                history.insert(
                    0, {"variant": suggestion.kind, "destination": suggestion.destination}
                )
        return [r["variant"] for r in history]

    first = simulate("one")
    assert len(set(first)) == 16 and first != simulate("two")


@pytest.mark.parametrize("zone", ["Asia/Kolkata", "Asia/Kathmandu", "America/New_York", "UTC"])
def test_overnight_window_and_midnight_expiry(zone):
    opts = {"timezone": zone, "quiet_start": 24}
    local = policy.local_time(datetime(2030, 1, 1, tzinfo=UTC), opts).replace(hour=23, minute=50)
    now = local.astimezone(UTC)
    assert not policy.quiet(now, opts)
    assert policy.quiet(now, {"timezone": zone})
    assert marketing.expires(now, local, opts) == now + timedelta(minutes=10)
    assert policy.quiet(now + timedelta(minutes=10), opts)
    assert marketing.window(23, True) == (5, "Late night")
    assert marketing.window(23, False) is None
    assert marketing.window(0, True) is None
    assert marketing.window(13, True) == (0, "Morning")
    assert marketing.window(13, False) is None


def test_deadlines_repeat_rules_and_safe_copy():
    job = uuid4()
    closing = marketing.Suggestion("closing", "JOB", 100, job)
    mock = marketing.Suggestion("resumeMock", "INTERVIEWS", 88, uuid4())
    history = [{"variant": "fresh", "job": str(job), "destination": "JOB"}]
    assert marketing.select([mock, closing], history, "a", 3, False, False) == closing
    history[0]["variant"] = "closing"
    assert marketing.select([mock, closing], history, "a", 3, False, False) == mock
    assert marketing.select([closing], history, "a", 3, False, False) is None
    for value in ["hello@example.com", "visit https://example.org", "call 9876543210"]:
        assert not marketing.safe_label(value)


@pytest.mark.parametrize("locale", sorted(LOCALE_CODES))
def test_behavioral_messages_localized(locale):
    for variant in (
        "closing",
        "fresh",
        "saved",
        "alternative",
        "lastLesson",
        "continueCourse",
        "resumeMock",
        "tryMock",
        "buildProfile",
        "returnJobs",
    ):
        assert load_bundle(locale)["notice." + variant].strip()
