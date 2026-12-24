"""Personalized candidate pushes. Stable per-student choices survive worker retries."""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.notifications import copy
from app.modules.notifications.domain import IST

# Keep the existing 0 and 1 identifiers during rolling upgrades.
WINDOWS = (
    (23, 5, "Late night"),
    (21, 4, "Night"),
    (19, 3, "Evening"),
    (17, 1, "Afternoon"),
    (14, 2, "Lunch"),
    (11, 0, "Morning"),
)
ACTIVE_WINDOW = timedelta(minutes=15)
SPACING = timedelta(minutes=90)
TARGET = 2


def window(hour: int, expanded: bool) -> tuple[int, str] | None:
    for start, slot, label in WINDOWS:
        if hour >= start and (expanded or (hour == start and slot in (0, 1))):
            return slot, label
    return None


def expires(now: datetime, local: datetime, opts: dict[str, Any]) -> datetime:
    end = local.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(
        hours=int(opts.get("quiet_start", 21))
    )
    return min(now + timedelta(minutes=55), end.astimezone(now.tzinfo))


def tie(seed: str, key: str) -> int:
    return int.from_bytes(hashlib.blake2s((seed + key).encode(), digest_size=4).digest(), "big")


def safe_label(value: str | None) -> str:
    # Never interpolate free-form descriptions, URLs, contact info or control characters.
    if not value or re.search(
        r"@|://|www\.|\w+\.[a-z]{2,}\b|[{}]|[\u202a-\u202e\u2066-\u2069]|(?:\d[\s()+-]*){7}",
        value,
        re.I,
    ):
        return ""
    return " ".join(value.split())[:36].strip()


@dataclass(frozen=True)
class Suggestion:
    kind: str
    destination: str
    priority: int
    target: UUID | None = None
    title: str = ""
    company: str = ""

    def render(self, locale: str) -> tuple[str, str]:
        if self.kind.startswith("tip"):
            return copy.marketing(locale, int(self.kind[3:]), False)[:2]
        if self.destination == "JOB":
            heading = copy.words(locale, "notice.role")
            if self.title:
                heading = self.title
            body = copy.words(locale, "notice." + self.kind)
            if self.company:
                body = f"{self.company} · {body}"
            return heading, body
        key = {
            "COURSES": "courses",
            "INTERVIEWS": "interviews",
            "PROFILE": "profile",
            "JOBS": "jobs",
        }[self.destination]
        return copy.words(locale, "notice." + key), copy.words(locale, "notice." + self.kind)


JOB_FILTER = """j.status='PUBLISHED' AND t.status='ACTIVE' AND
    coalesce(j.details#>>'{settings,visibility}','PUBLIC')='PUBLIC'
    AND NOT EXISTS(SELECT 1 FROM applications a WHERE a.candidate_id=:uid AND a.job_id=j.id)
    AND NOT EXISTS(SELECT 1 FROM job_exposures e WHERE e.candidate_id=:uid AND
    e.listing_id=j.id AND e.feedback IS NOT NULL)
    AND coalesce(NULLIF(j.details#>>'{application,deadline}','')::date,:today)>=:today"""


async def opportunities(
    session: AsyncSession, uid: UUID, now: datetime, local: datetime
) -> list[Suggestion]:
    values = {
        "uid": uid,
        "today": local.date(),
        "tomorrow": local.date() + timedelta(days=1),
        "recent": now - timedelta(hours=72),
        "now": now,
        "idle": now - timedelta(hours=2),
        "week": now - timedelta(days=7),
    }
    jobs = await session.execute(
        text(f"""
        WITH available AS (
        SELECT j.id,j.title,coalesce(nullif(e.trade_name,''),e.legal_name) AS company,
            s.id IS NOT NULL AS saved,
            s.id IS NOT NULL AND NULLIF(j.details#>>'{{application,deadline}}','')::date
                BETWEEN :today AND :tomorrow AS closing,
            j.published_at BETWEEN :recent AND :now AND EXISTS(
                SELECT 1 FROM jsonb_array_elements_text(
                  CASE WHEN jsonb_typeof(cp.career#>'{{preferences,preferred_roles}}')='array'
                  THEN cp.career#>'{{preferences,preferred_roles}}' ELSE '[]'::jsonb END) r
                WHERE length(trim(r))>1 AND strpos(lower(j.title),lower(trim(r)))>0) AS fresh,
            j.published_at
        FROM jobs j JOIN tenants t ON t.id=j.tenant_id
        LEFT JOIN employers e ON e.tenant_id=j.tenant_id
        LEFT JOIN saved_jobs s ON s.job_id=j.id AND s.candidate_id=:uid
        LEFT JOIN candidate_profiles cp ON cp.user_id=:uid
        WHERE {JOB_FILTER} AND (s.id IS NOT NULL OR j.published_at>=:recent)
        )
        SELECT * FROM available WHERE saved OR fresh
        ORDER BY closing DESC NULLS LAST,fresh DESC NULLS LAST,published_at DESC,id LIMIT 30
    """),  # noqa: S608
        values,
    )
    result = []
    missed = False
    for_jobs = jobs.all()
    if any(j.fresh for j in for_jobs):
        missed = bool(
            await session.scalar(
                text("""
          SELECT EXISTS (SELECT 1 FROM saved_jobs sj JOIN jobs j ON j.id=sj.job_id
          WHERE sj.candidate_id=:uid AND
            NULLIF(j.details#>>'{application,deadline}','')::date BETWEEN :start AND :yesterday
            AND NOT EXISTS(SELECT 1 FROM applications a
                WHERE a.candidate_id=:uid AND a.job_id=j.id))
        """),
                {
                    "uid": uid,
                    "start": local.date() - timedelta(days=3),
                    "yesterday": local.date() - timedelta(days=1),
                },
            )
        )
    for job in for_jobs:
        kind, score = (
            ("closing", 100) if job.closing else ("fresh", 82) if job.fresh else ("saved", 68)
        )
        if missed and kind == "fresh":
            kind = "alternative"
            missed = False
        result.append(
            Suggestion(kind, "JOB", score, job.id, safe_label(job.title), safe_label(job.company))
        )

    courses = await session.execute(
        text("""
        SELECT c.id,count(*)-count(p.completed_at) AS remaining
        FROM course_purchases b JOIN courses c ON c.id=b.course_id
        JOIN course_modules m ON m.course_code=c.code AND m.active
        JOIN course_lessons l ON l.module_id=m.id AND l.active AND l.media_ready_at IS NOT NULL
        LEFT JOIN course_lesson_progress p ON p.lesson_id=l.id AND p.user_id=b.user_id
        WHERE b.user_id=:uid AND NOT EXISTS(
            SELECT 1 FROM course_completions cc JOIN courses done ON done.id=cc.course_id
            WHERE cc.user_id=b.user_id AND done.code=c.code)
          -- It had its own weekly reminder (`course_nudge_page`).
          AND NOT EXISTS(SELECT 1 FROM course_nudges r WHERE r.user_id=b.user_id
            AND r.course_code=c.code AND r.created_at>:week)
        GROUP BY c.id HAVING count(p.lesson_id)>0 AND count(p.completed_at)<count(*)
            AND max(greatest(p.first_opened_at,p.completed_at))<=:idle
    """),
        values,
    )
    for course in courses:
        result.append(
            Suggestion(
                "lastLesson" if course.remaining == 1 else "continueCourse",
                "COURSES",
                86 if course.remaining == 1 else 74,
                course.id,
            )
        )
    state = (
        await session.execute(
            text("""
        SELECT (SELECT id FROM interview_sessions WHERE user_id=:uid AND state='IN_PROGRESS'
            AND started_at<=:idle ORDER BY started_at DESC LIMIT 1) AS interview,
        NOT EXISTS(SELECT 1 FROM interview_sessions WHERE user_id=:uid
         AND (state IN ('CREATED','IN_PROGRESS') OR created_at>=:week)) AS practice,
        NOT EXISTS(SELECT 1 FROM resume_versions WHERE user_id=:uid UNION ALL
                   SELECT 1 FROM resume_files WHERE user_id=:uid) AS missing,
        (SELECT last_active_on FROM user_streaks WHERE user_id=:uid) AS last_visit
    """),
            values,
        )
    ).one()
    if state.interview:
        result.append(Suggestion("resumeMock", "INTERVIEWS", 88, state.interview))
    elif state.practice:
        result.append(Suggestion("tryMock", "INTERVIEWS", 55))
    if state.missing:
        result.append(Suggestion("buildProfile", "PROFILE", 52))
    if state.last_visit and (now.astimezone(IST).date() - state.last_visit).days in (3, 7, 14, 30):
        result.append(Suggestion("returnJobs", "JOBS", 70))
    return result


def select(
    suggestions: list[Suggestion],
    history: list[dict[str, Any]],
    seed: str,
    slot: int,
    allow_tip: bool,
    profile: bool,
) -> Suggestion | None:
    last = history[0].get("destination") if history else None
    choices = []
    for item in suggestions:
        if item.kind == "tryMock" and slot in (0, 2) and tie(seed, "mock") % 4:
            continue
        if item.kind == "alternative" and any(h.get("variant") == "alternative" for h in history):
            continue
        if item.kind == "buildProfile" and not profile:
            continue
        if any(
            h.get("variant") == item.kind
            and (item.target is None or str(item.target) == (h.get("job") or h.get("target_id")))
            for h in history
        ):
            continue
        if (
            item.destination == "JOB"
            and item.kind != "closing"
            and any(h.get("job") == str(item.target) for h in history)
        ):
            continue
        boost = 8 if (slot in (0, 2)) == (item.destination == "JOB") else 0
        penalty = 18 if last == item.destination and item.kind != "closing" else 0
        rank = item.priority + boost - penalty
        choices.append((rank, tie(seed, item.kind + str(item.target)), item))
    if choices:
        return max(choices, key=lambda x: (x[0], x[1]))[2]
    if not allow_tip:
        return None

    # Prefer unseen copy, then least recently used. Vary the destination too.
    def rank_tip(i: int) -> tuple[bool, int, int]:
        age = next((j for j, h in enumerate(history) if h.get("variant") == f"tip{i}"), 1000)
        return (age >= 4 and copy.TIPS[i] != last, age, tie(seed, str(i)))

    i = max(range(len(copy.TIPS)), key=rank_tip)
    return Suggestion(f"tip{i}", copy.TIPS[i], 0)


async def valid(
    session: AsyncSession,
    uid: UUID,
    info: dict[str, Any],
    now: datetime,
    local: datetime,
    locale: str,
    subject: str,
    body: str,
) -> bool:
    kind = info.get("variant")
    if not kind or kind.startswith("tip"):
        if not info.get("job"):
            return True
        return bool(
            await session.scalar(
                text(f"""
            SELECT EXISTS (SELECT 1 FROM jobs j JOIN tenants t ON t.id=j.tenant_id
                WHERE j.id=:jid AND {JOB_FILTER})
        """),  # noqa: S608
                {"jid": UUID(info["job"]), "uid": uid, "today": local.date()},
            )
        )
    for item in await opportunities(session, uid, now, local):
        if item.kind == kind and (
            not item.target or str(item.target) == (info.get("job") or info.get("target_id"))
        ):
            return item.render(locale) == (subject, body)
    return False
