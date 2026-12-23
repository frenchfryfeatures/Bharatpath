"""Student push rules shared by the scheduler, reviewer and last-mile worker."""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from typing import Annotated, Any

from pydantic import Field, model_validator
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.i18n import LOCALE_CODES
from app.core.schemas import ApiSchema
from app.modules.notifications import copy, marketing
from app.modules.notifications.domain import IST
from app.modules.notifications.schemas import LocaleCode

GENERIC = {
    "applications": "JOBS",
    "weekly": "JOBS",
    "discover": "JOBS",
    "skills": "COURSES",
    "prepare": "INTERVIEWS",
    "career": "PROFILE",
}
DESTINATIONS = {
    **GENERIC,
    "fresh": "JOB",
    "alternative": "JOB",
    "saved": "JOB",
    "closing": "JOB",
    "lastLesson": "COURSES",
    "continueCourse": "COURSES",
    "tryMock": "INTERVIEWS",
    "resumeMock": "INTERVIEWS",
    "buildProfile": "PROFILE",
    "returnJobs": "JOBS",
    "streak": "STREAK",
}


class Message(ApiSchema):
    title: str = Field(min_length=3, max_length=60)
    body: str = Field(min_length=5, max_length=160)


class Rule(ApiSchema):
    trigger: str
    copies: dict[LocaleCode, Message]
    days: list[Annotated[int, Field(strict=True, ge=0, le=6)]] = Field(min_length=1, max_length=7)
    windows: list[Annotated[int, Field(strict=True, ge=0, le=5)]] = Field(
        min_length=1, max_length=6
    )
    priority: int = Field(strict=True, ge=1, le=100)
    cooldown: int = Field(strict=True, ge=1, le=30)
    ttl: int = Field(strict=True, ge=5, le=55)

    @model_validator(mode="after")
    def validate_rule(self) -> Rule:
        if self.trigger not in DESTINATIONS or set(self.copies) != LOCALE_CODES:
            raise ValueError("Choose a supported trigger and supply all nine translations")
        if len(set(self.days)) != len(self.days) or len(set(self.windows)) != len(self.windows):
            raise ValueError("Duplicate days or windows")
        if self.trigger == "streak" and self.windows != [3]:
            raise ValueError("Streak reminders run in the evening only")
        for lang, msg in self.copies.items():
            for value, minimum, limit in ((msg.title, 3, 60), (msg.body, 5, 160)):
                sample = value.strip()
                if DESTINATIONS[self.trigger] == "JOB":
                    sample = sample.replace("{company}", "C" * 36).replace("{role}", "R" * 36)
                if (
                    not minimum <= len(sample) <= limit
                    or re.search(
                        r"https?:|://|www\.|@|[{}\r\n]|\b(?:password|otp|upi|pay now|pin)\b|"
                        r"(?:\d[\s()+-]*){7}|\w+\.[a-z]{2,}\b|[\u202a-\u202e\u2066-\u2069]",
                        sample,
                        re.I,
                    )
                    or not value.replace("{company}", "").strip(" ·")
                ):
                    raise ValueError(f"Check {lang} length, links, private details or placeholders")
        return self


@dataclass(frozen=True)
class Template:
    code: str
    revision: int
    config: dict[str, Any]

    def active(self, local: datetime, slot: int) -> bool:
        return local.weekday() in self.config["days"] and slot in self.config["windows"]

    def render(self, locale: str, item: marketing.Suggestion) -> tuple[str, str]:
        copies = self.config["copies"]
        message = copies.get(locale, copies["en"])

        def fill(value: str) -> str:
            if not item.company:
                value = value.replace("{company} · ", "")
            return (
                value.replace("{company}", item.company)
                .replace("{role}", item.title or copy.words(locale, "notice.role"))
                .strip(" ·")
            )

        return fill(message["title"]), fill(message["body"])

    def metadata(self) -> dict[str, Any]:
        kind = self.config["trigger"]
        return {
            "automation": self.code,
            "revision": self.revision,
            "variant": kind,
            "destination": DESTINATIONS[kind],
        }


async def current(session: AsyncSession, *, streak: bool = False) -> list[Template]:
    rows = await session.execute(
        text("""
        SELECT code,revision,live FROM notification_automations
        WHERE NOT paused AND (live->>'trigger'='streak')=:streak
    """),
        {"streak": streak},
    )
    return [Template(*r) for r in rows]


def eligible(
    templates: list[Template], local: datetime, slot: int, past: Sequence[Any], seed: str
) -> dict[str, Template]:
    # One deterministically shuffled winner per trigger, stable across retries.
    used = {r.policy.get("automation"): r.accepted for r in reversed(past)}
    winners: dict[str, Template] = {}

    def rank(t: Template) -> tuple[int, int, str]:
        return t.config["priority"], marketing.tie(seed, t.code), t.code

    for t in templates:
        cfg = t.config
        if not t.active(local, slot) or (
            t.code in used and local - used[t.code] < timedelta(days=cfg["cooldown"])
        ):
            continue
        trigger = cfg["trigger"]
        if trigger not in winners or rank(t) > rank(winners[trigger]):
            winners[trigger] = t
    return winners


def choose(
    templates: list[Template],
    items: list[marketing.Suggestion],
    past: Sequence[Any],
    key: str,
    local: datetime,
    slot: int,
    allow_tip: bool,
    profile: bool,
) -> tuple[Template, marketing.Suggestion] | None:
    rules = eligible(templates, local, slot, past, key)
    history = [r.policy for r in past if local - r.accepted < timedelta(days=7)]
    ranked = [
        replace(i, priority=rules[i.kind].config["priority"]) for i in items if i.kind in rules
    ]
    choice = marketing.select(ranked, history, key, slot, False, profile)
    if not choice and allow_tip:
        last = history[0].get("destination") if history else None
        options = [
            k
            for k in GENERIC
            if k in rules
            and (k != "weekly" or not any(h.get("variant") == "weekly" for h in history))
        ]
        if not options:
            return None

        def score(k: str) -> tuple[int, int]:
            penalty = 18 if GENERIC[k] == last else 0
            if any(h.get("variant") == k for h in history[:3]):
                penalty += 35
            return rules[k].config["priority"] - penalty, marketing.tie(key, k)

        kind = max(options, key=score)
        choice = marketing.Suggestion(kind, GENERIC[kind], rules[kind].config["priority"])
    return (rules[choice.kind], choice) if choice else None


async def valid(session: AsyncSession, row: Any, now: datetime, local: datetime) -> bool:
    info = row.policy
    config = await session.scalar(
        text("""
        SELECT live FROM notification_automations
        WHERE code=:code AND revision=:revision AND NOT paused FOR SHARE
    """),
        {"code": info["automation"], "revision": info["revision"]},
    )
    if not config:
        return False
    template = Template(info["automation"], info["revision"], config)
    kind = config["trigger"]
    if kind == "streak":
        local = now.astimezone(IST)
    window = marketing.window(local.hour, True)
    if not window or window[0] != info["slot"] or not template.active(local, window[0]):
        return False
    if kind in GENERIC or kind == "streak":
        return True
    for item in await marketing.opportunities(session, row.user_id, now, local):
        if item.kind == kind and (
            not item.target or str(item.target) == (info.get("job") or info.get("target_id"))
        ):
            return template.render(row.locale, item) == (row.subject, row.body)
    return False
