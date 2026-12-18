"""Pure job ranking. All component scores are 0..100 and stay on the server."""

from __future__ import annotations

import math
import re
import uuid
from dataclasses import dataclass
from datetime import datetime
from functools import lru_cache
from typing import Any

from .domain import JobFacts, MatchTerms, MatchWeights, score_job, skill_key, title_words

VERSION = "hybrid-2"
FAMILIES = (
    ("accountant", "accounts", "taxation", "bookkeeper", "accounting", "gst"),
    ("customer service", "customer care", "customer support", "bpo", "voice process"),
    ("sales", "business development", "relationship manager"),
    ("data analyst", "mis executive", "bi analyst", "reporting analyst", "data analytics"),
    ("hr", "human resources", "recruitment", "recruiter", "talent acquisition"),
    ("logistics", "delivery", "warehouse", "dispatch"),
    ("retail", "cashier", "store associate"),
    ("programmer", "software developer", "software engineer", "backend", "frontend", "full stack"),
    ("machine operator", "production associate", "quality inspector", "manufacturing"),
    ("nursing assistant", "nurse", "patient care", "lab technician"),
)
POLICIES = {
    "feed": {"profile": 65, "history": 15, "fresh": 10, "quality": 10},
    "search": {
        "intent": 45,
        "profile": 30,
        "history": 5,
        "conditions": 10,
        "fresh": 5,
        "quality": 5,
    },
    "profile": {"profile": 80, "history": 5, "fresh": 10, "quality": 5},
    "similar": {"profile": 25, "applied": 60, "fresh": 10, "quality": 5},
    "detail": {"profile": 30, "related": 70},
    "chat": {"intent": 50, "profile": 30, "history": 10, "fresh": 5, "quality": 5},
}


@lru_cache(maxsize=4096)
def families(title: str) -> set[int]:
    phrase = " " + " ".join(re.findall(r"[a-z0-9]+", title.lower())) + " "
    return {
        i for i, group in enumerate(FAMILIES) if any(" " + word + " " in phrase for word in group)
    }


@lru_cache(maxsize=8192)
def occupation(title: str, wanted: str) -> float:
    a, b = title_words(title), title_words(wanted)
    if not title or not wanted:
        return 0
    if title.strip().casefold() == wanted.strip().casefold():
        return 100
    overlap = 100 * len(a & b) / max(1, len(a | b))
    return max(overlap, 65 if families(title) & families(wanted) else 0)


def query_fit(query: str, job: JobFacts, company: str) -> float:
    q = query.casefold().strip()
    title = job.title.casefold()
    if q == title or q == company.casefold():
        return 100
    if q in title:
        return 95
    keys = {skill_key(s) for s in (*job.skills, *job.preferred_skills)}
    if skill_key(q) in keys:
        return 88 / math.sqrt(len(keys))
    tokens = q.split()
    hits = sum(word in title or skill_key(word) in keys for word in tokens)
    return max(occupation(title, q), 20 + 60 * hits / max(1, len(tokens)))


def similarity(a: JobFacts, b: JobFacts, cache: dict[int, set[str]] | None = None) -> float:
    def shared(x: set[str], y: set[str]) -> float:
        return 100 * len(x & y) / max(1, len(x | y))

    role = occupation(a.title, b.title)
    skills = shared({skill_key(s) for s in a.skills}, {skill_key(s) for s in b.skills})
    if not role and not skills:
        return 0
    parts = [(30, role)]
    if a.skills and b.skills:
        parts.append((25, skills))

    def content(j: JobFacts) -> set[str]:
        if cache is not None and id(j) in cache:
            return cache[id(j)]
        words = set(title_words(" ".join([j.description, *j.responsibilities])))
        if cache is not None:
            cache[id(j)] = words
        return words

    if a.description and b.description:
        parts.append((15, shared(content(a), content(b))))
    if a.experience_min_months is not None and b.experience_min_months is not None:
        parts.append((10, max(0, 100 - abs(a.experience_min_months - b.experience_min_months) * 2)))
    if a.location and b.location:
        parts.append(
            (
                10,
                100
                if a.location.casefold() == b.location.casefold()
                or a.work_mode == b.work_mode == "REMOTE"
                else 0,
            )
        )
    if a.salary_max_minor and b.salary_max_minor:
        from .domain import PERIODS_PER_YEAR

        x = a.salary_max_minor * PERIODS_PER_YEAR.get(a.salary_period, 12)
        y = b.salary_max_minor * PERIODS_PER_YEAR.get(b.salary_period, 12)
        parts.append((5, 100 * min(x, y) / max(x, y)))
    if a.industry and b.industry:
        parts.append((3, 100 if a.industry.lower() == b.industry.lower() else 0))
    if a.job_type and b.job_type:
        parts.append((2, 100 if a.job_type == b.job_type else 0))
    return sum(w * v for w, v in parts) / sum(w for w, _ in parts)


@dataclass
class Listing:
    id: uuid.UUID
    company: str
    company_key: str
    posted: datetime
    facts: JobFacts
    row: Any
    group: int
    external: bool = False


@dataclass
class Ranked:
    job: Listing
    score: float
    features: dict[str, float]
    reasons: list[str]
    missing: list[str]
    matched: list[str]


def profile_fit(
    f: JobFacts, profile: MatchTerms | None, preferred: list[str], weights: MatchWeights
) -> tuple[float, list[str], list[str]]:
    fit = score_job(profile, f, weights=weights) if profile else None
    reasons: list[str] = list(fit.reasons) if fit else []
    value = float(fit.relevance if fit else 0)
    if profile and fit and f.skills and weights.skills and len(fit.matched_skills) == len(f.skills):
        # A full skill match can clear the floor even with sparse role history.
        value = max(value, 55.0)
    if profile and preferred:
        target = max(occupation(f.title, r) for r in preferred)
        value = 0.72 * value + 0.28 * target
        if target >= 65:
            reasons = list(dict.fromkeys(["ROLE_MATCH", *reasons]))
    return value, reasons, list(fit.matched_skills) if fit else []


def band(value: float) -> str | None:
    return ("High" if value >= 75 else "Medium" if value >= 50 else "Low") if value else None


def rank(
    job: Listing,
    *,
    profile: MatchTerms | None,
    preferred: list[str],
    weights: MatchWeights,
    signals: list[tuple[JobFacts, float, bool]],
    now: datetime,
    mode: str,
    query: str = "",
    reference: JobFacts | None = None,
    semantic: float | None = None,
    content_cache: dict[int, set[str]] | None = None,
) -> Ranked:
    f = job.facts
    profile_fit_value, reasons, matched = profile_fit(f, profile, preferred, weights)
    parts: dict[str, float] = {}
    if profile:
        parts["profile"] = profile_fit_value
        conditions = [
            r
            for r in reasons
            if r in {"PREFERRED_LOCATION", "WORK_MODE_MATCH", "SALARY_FITS", "REMOTE"}
        ]
        if profile.locations or profile.work_modes:
            parts["conditions"] = 100 if conditions else 0
    if signals:
        # Each application stays independent. Frequency matters without mixing unrelated roles.
        matches = [(similarity(base, f, content_cache), w, applied) for base, w, applied in signals]
        if content_cache is not None:
            content_cache.pop(id(f), None)
        if mode == "similar":
            applied_skills = {
                skill_key(skill) for base, _, a in signals if a for skill in base.skills
            }
            matched = [s for s in f.skills if skill_key(s) in applied_skills]
        for key in ("history", "applied"):
            subset = [(s, w) for s, w, a in matches if key == "history" or a]
            if subset:
                parts[key] = 0.6 * max(s * w for s, w in subset) + 0.4 * sum(
                    s * w for s, w in subset
                ) / sum(w for _, w in subset)
    if reference:
        parts["related"] = similarity(reference, f, content_cache)
        if content_cache is not None:
            content_cache.pop(id(f), None)
    if query:
        parts["intent"] = query_fit(query, f, job.company)
    if semantic is not None:
        key = {"search": "intent", "chat": "intent", "detail": "related"}.get(mode, "profile")
        parts[key] = max(parts.get(key, 0), 0.7 * parts.get(key, 0) + 0.3 * semantic)
    parts["fresh"] = 100 * max(0, 1 - max(0, (now - job.posted).total_seconds()) / 2592000)
    parts["quality"] = 20 * sum(
        bool(x)
        for x in (
            f.skills,
            f.location or f.work_mode,
            f.salary_max_minor,
            f.description,
            f.experience_min_months is not None,
        )
    )
    policy = POLICIES[mode]
    used = {k: w for k, w in policy.items() if k in parts}
    value = sum(parts[k] * w for k, w in used.items()) / max(1, sum(used.values()))
    if mode == "feed" and not profile and not signals:
        value = parts["fresh"]
    missing = [s for s in f.skills if skill_key(s) not in profile.skills][:4] if profile else []
    if profile:
        parts["badge_fit"] = profile_fit_value
    if semantic is not None:
        parts["semantic"] = semantic
    return Ranked(
        job,
        value,
        {k: round(v, 2) for k, v in parts.items()},
        reasons,
        missing,
        matched,
    )


def order(results: list[Ranked]) -> list[Ranked]:
    results.sort(key=lambda r: (r.job.group, -r.score, -r.job.posted.timestamp(), r.job.id))
    # Only rotate near ties, never promote across an eligibility group.
    for i in range(2, min(50, len(results))):
        first = results[i]
        if (
            results[i - 2].job.company_key
            == results[i - 1].job.company_key
            == first.job.company_key
        ):
            for j in range(i + 1, min(i + 15, len(results))):
                other = results[j]
                if other.job.group != first.job.group or first.score - other.score > 6:
                    break
                if other.job.company_key != first.job.company_key:
                    results.insert(i, results.pop(j))
                    break
    return results
