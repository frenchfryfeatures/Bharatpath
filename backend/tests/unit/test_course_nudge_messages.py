"""What a course reminder says and what tapping it opens (2026-12-22).

Three short in-app messages, in six languages. None says anything about the
score or what finishing is worth (R11: the score is never explained), and the
push, which shows on a locked phone, does not name the course.
"""

from __future__ import annotations

import json
import re
import uuid
from datetime import UTC, datetime
from pathlib import Path

import pytest

from app.core import i18n
from app.modules.notifications import copy, policy, push
from app.modules.notifications.domain import (
    NOTIFYING_EVENTS,
    Destination,
    destination_for,
    plan_for,
)
from app.modules.notifications.templates import template_by_code

CODES = {
    "IN_APP_COURSE_CONTINUE": "in_app.course_continue",
    "IN_APP_COURSE_FINISH_CHECKOUT": "in_app.course_finish_checkout",
    "IN_APP_COURSE_VIEWED": "in_app.course_viewed",
}
PRIORITY = ("en", "hi", "bn", "kn", "mr", "pa")
#: Anything that would explain the score, or promise something for finishing.
FORBIDDEN = re.compile(r"score|point|rank|credit|boost|700|990|स्कोर|अंक|স্কোর|ಸ್ಕೋರ್|गुण|ਸਕੋਰ|ਅੰਕ", re.I)
LOCALES = Path(str(i18n.__file__)).parent / "locales"


def _bundle(locale: str) -> dict[str, str]:
    return dict(json.loads((LOCALES / f"{locale}.json").read_text(encoding="utf-8")))


def _push(code: str) -> dict[str, object]:
    return push.push_payload(token="t", notification_id="n", template_code=code)


@pytest.mark.parametrize(("code", "key"), CODES.items())
def test_the_three_templates_exist_and_are_in_app_only(code: str, key: str) -> None:
    template = template_by_code(code)
    assert template is not None
    assert (template.channel, template.key) == ("IN_APP", key)
    for channel in ("SMS", "EMAIL"):
        assert template_by_code(code.replace("IN_APP", channel)) is None


@pytest.mark.parametrize("code", CODES)
def test_the_only_variable_is_course(code: str) -> None:
    template = template_by_code(code)
    assert template is not None
    assert template.variables == ("course",)
    assert "{course}" in template.body


@pytest.mark.parametrize("locale", PRIORITY)
def test_all_six_priority_locales_have_the_three_keys_and_the_course_placeholder(
    locale: str,
) -> None:
    bundle = _bundle(locale)
    for code, key in CODES.items():
        assert bundle[key].count("{course}") == 1, (locale, key)
        assert re.findall(r"{(\w+)}", bundle[key]) == ["course"]
        if locale == "en":
            template = template_by_code(code)
            assert template is not None and bundle[key] == template.body
        else:
            assert bundle[key] != _bundle("en")[key], f"{locale} {key} is still English"


def test_nothing_mentions_the_score_or_a_reward() -> None:
    for code, key in CODES.items():
        payload = _push(code)
        for words in (*(_bundle(loc)[key] for loc in PRIORITY), payload["title"], payload["body"]):
            assert not FORBIDDEN.search(str(words)), words


def test_the_push_says_which_reminder_without_naming_the_course() -> None:
    """A locked phone shows it to whoever is holding it."""
    assert {code: (_push(code)["title"], _push(code)["body"]) for code in CODES} == {
        "IN_APP_COURSE_CONTINUE": ("Your course", "Pick up where you left off."),
        "IN_APP_COURSE_FINISH_CHECKOUT": ("Your course", "Your course is waiting for you."),
        "IN_APP_COURSE_VIEWED": ("Your course", "A course you looked at is still waiting."),
    }


@pytest.mark.parametrize("locale", sorted(i18n.LOCALE_CODES - {"en"}))
def test_the_phone_says_it_in_their_language_too(locale: str) -> None:
    """Each kind has its own line, as in English, and none names the course."""
    said = {code: copy.phone(code.removeprefix("IN_APP_"), locale) for code in CODES}
    english = {code: copy.phone(code.removeprefix("IN_APP_"), "en") for code in CODES}
    assert len({body for _, body in said.values()}) == len(CODES)
    for code, (title, body) in said.items():
        assert title == _bundle(locale)["notice.course"]
        assert title != english[code][0] and body != english[code][1], f"{code} is still English"
        assert body != _bundle(locale)["notice.alert"] and "{" not in body
        assert not any(FORBIDDEN.search(words) for words in (title, body))


@pytest.mark.parametrize("code", CODES)
def test_a_phone_is_only_for_someone_who_agreed_to_promotions(code: str) -> None:
    """The same yes as a job suggestion."""
    kind = code.removeprefix("IN_APP_")
    now = datetime(2026, 12, 23, 6, 30, tzinfo=UTC)
    yes = {"marketing": True, "consent_version": "jobs-v3"}

    def due(**opts: object) -> datetime | None:
        found: datetime | None = policy.timing(kind, now, {}, opts, True)["push_after"]
        return found

    assert due(**yes) == now
    assert due(**{**yes, "consent_version": "jobs-v2"}) == now
    for no in ({}, {"marketing": True}, {**yes, "marketing": False}):
        assert due(**no) is None, no
    assert policy.topic(kind) != "marketing", "or it is counted as a promotion's result"


@pytest.mark.parametrize("code", CODES)
def test_destination_is_course_with_the_id_and_inbox_without_one(code: str) -> None:
    def opens(target_id: object) -> Destination:
        return destination_for(
            code, aggregate_type=None, aggregate_id=None, payload=None, target_id=target_id
        )

    course_id = uuid.uuid4()
    assert opens(course_id) == Destination("COURSE", str(course_id))
    assert opens(str(course_id)) == Destination("COURSE", str(course_id))
    assert opens(None) == Destination("INBOX")
    assert opens("not-an-id") == Destination("INBOX")


def test_a_target_never_changes_where_another_message_leads() -> None:
    assert destination_for(
        "IN_APP_DAILY_REMINDER",
        aggregate_type=None,
        aggregate_id=None,
        payload=None,
        target_id=uuid.uuid4(),
    ) == Destination("STREAK")


def test_no_event_sends_a_course_reminder() -> None:
    """They come from the sweep, which holds the caps. An event would not."""
    for event in NOTIFYING_EVENTS:
        for planned in plan_for(event, {}):
            assert not set(planned.templates) & set(CODES), event
