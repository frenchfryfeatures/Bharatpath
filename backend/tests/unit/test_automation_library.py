"""All translations, controls, delivery windows and cooldowns."""

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.modules.notifications import library, marketing

SEED = Path(__file__).resolve().parents[2] / "alembic" / "assets" / "push_v1.json"
CATALOG = json.loads(SEED.read_text("utf8"))
TEMPLATES = [library.Template(k, 1, v) for k, v in CATALOG.items()]
NOW = datetime(2026, 12, 21, 11, tzinfo=UTC)


def test_catalogue_contract():
    assert len(TEMPLATES) == 240
    assert len({t.code.rsplit("-", 1)[0] for t in TEMPLATES}) == 12
    assert {t.config["trigger"] for t in TEMPLATES} == set(library.DESTINATIONS)
    for t in TEMPLATES:
        rule = library.Rule.model_validate(t.config)
        assert rule.model_dump() == t.config
        for locale in rule.copies:
            title, body = t.render(locale, marketing.Suggestion("fresh", "JOB", 1))
            assert title and body and "{" not in title + body and not body.startswith("·")
    for lang in CATALOG["new-jobs-01"]["copies"]:
        assert len({t.config["copies"][lang]["body"] for t in TEMPLATES}) == 240


@pytest.mark.parametrize(
    "invalid",
    [
        {"days": []},
        {"days": [7]},
        {"days": [0, 0]},
        {"windows": [6]},
        {"windows": [3, 3]},
        {"ttl": 56},
        {"priority": 0},
        {"cooldown": 0},
        {"trigger": "service"},
        {"copies": {}},
        {"trigger": "streak", "windows": [0]},
    ],
)
def test_reject_bad_controls(invalid):
    with pytest.raises(ValidationError):
        library.Rule.model_validate({**CATALOG["discover-01"], **invalid})


@pytest.mark.parametrize(
    "body",
    ["{company} {role}", "Call 1234567890", "Visit www.link.com", "{recipient.phone}", "  " * 8],
)
def test_reject_unsafe_non_english_copy(body):
    cfg = json.loads(json.dumps(CATALOG["discover-01"]))
    cfg["copies"]["te"]["body"] = body
    with pytest.raises(ValidationError):
        library.Rule.model_validate(cfg)


def test_selection_rotation_and_disable():
    def chosen(now, past, templates=TEMPLATES):
        return library.choose(templates, [], past, "student", now, 0, True, False)

    first = chosen(NOW, [])
    assert first and first == chosen(NOW, [])
    t, item = first
    assert item.kind in library.GENERIC
    past = [SimpleNamespace(policy=t.metadata(), accepted=NOW)]
    assert not chosen(NOW, past, [t])
    assert chosen(NOW + timedelta(days=14), past, [t])
    assert not chosen(NOW, [], [])
    assert not chosen(NOW, [], [library.Template(t.code, 1, {**t.config, "windows": [1]})])
    assert not chosen(NOW, [], [library.Template(t.code, 1, {**t.config, "days": [1]})])


def test_two_daily_opportunities_survive_four_weeks_of_rotation():
    for expanded in [True, False]:
        past = []
        for day in range(28):
            for slot, hour in (
                [(0, 11), (1, 17), (3, 19), (4, 21)] if expanded else [(0, 11), (1, 17)]
            ):
                local = NOW.replace(hour=hour) + timedelta(days=day)
                choice = library.choose(TEMPLATES, [], past, str(local), local, slot, True, False)
                assert choice
                t, item = choice
                assert item.kind in library.GENERIC
                if item.kind == "weekly":
                    assert all(
                        local - r.accepted >= timedelta(days=7)
                        for r in past
                        if r.policy["variant"] == "weekly"
                    )
                assert all(
                    local - r.accepted >= timedelta(days=t.config["cooldown"])
                    for r in past
                    if r.policy["automation"] == t.code
                )
                past.insert(0, SimpleNamespace(policy=t.metadata(), accepted=local))


def test_two_a_day_draws_on_every_kind_of_message():
    """Until 2026-12-23 two a day meant five of the sixteen kinds: new and
    closing jobs, and three general tips. The rest were written and never sent."""
    signals = [
        marketing.Suggestion(kind, library.DESTINATIONS[kind], 50)
        for kind in library.DESTINATIONS
        if kind not in library.GENERIC and kind not in ("streak", "buildProfile")
    ]
    assert signals
    evening = NOW.replace(hour=17)
    for signal in signals:
        choice = library.choose(TEMPLATES, [signal], [], "student", evening, 1, False, False)
        assert choice and choice[1].kind == signal.kind, signal.kind
    past, seen = [], set()
    for half_day in range(56):
        local = NOW.replace(hour=11 if half_day % 2 == 0 else 17) + timedelta(days=half_day // 2)
        t, item = library.choose(TEMPLATES, [], past, str(local), local, half_day % 2, True, False)
        seen.add(item.kind)
        past.insert(0, SimpleNamespace(policy=t.metadata(), accepted=local))
    assert seen == set(library.GENERIC)


def test_local_startup_scope():
    from scripts.upgrade_local import local_pair

    local = "postgresql+asyncpg://app@localhost:5432/library"
    assert local_pair(local, "postgresql+asyncpg://owner@127.0.0.1/library")
    for wrong in [
        "",
        "postgresql://owner@remote/library",
        local + "/wrong",
        local + "?host=remote",
        local.replace("5432", "5555"),
    ]:
        assert not local_pair(local, wrong)
        assert not local_pair(wrong, local)
