"""Pure insights rules: real counters, IST calendar days and profile completeness."""

from datetime import timedelta, timezone
from typing import Any

IST = timezone(timedelta(hours=5, minutes=30))
METRICS = (
    "PROFILE_VIEW",
    "SEARCH_APPEARANCE",
    "CV_DOWNLOAD",
    "SAVED",
    "SHORTLISTED",
    "INVITED",
    "MESSAGE_SENT",
    "EMAIL_OPENED",
    "CALL_OPENED",
    "APPLICATION_VIEW",
)
ACTIONS = (
    "CV_DOWNLOAD",
    "SAVED",
    "SHORTLISTED",
    "INVITED",
    "MESSAGE_SENT",
    "EMAIL_OPENED",
    "CALL_OPENED",
)
METRIC_FLAGS = {
    "PROFILE_VIEW": "views",
    "SEARCH_APPEARANCE": "search",
    "APPLICATION_VIEW": "applications",
    **dict.fromkeys(ACTIONS, "actions"),
}
RULES = [
    ("full_name", "Add your name", "Use the same full name as on your resume.", 10),
    (
        "current_city",
        "Add your current city",
        "Choose where you live now. Set preferred work locations separately.",
        10,
    ),
    (
        "headline",
        "Add a profile headline",
        "Pair your target role with a skill or project that shows your experience.",
        10,
    ),
    (
        "key_skills",
        "Add your skills",
        "List tools and skills you used in a project, internship or job.",
        15,
    ),
    (
        "highest_qualification",
        "Add your highest qualification",
        "Select the highest qualification you have earned or are pursuing.",
        10,
    ),
    (
        "institution",
        "Add your institute",
        "Use the official name of your college or university.",
        5,
    ),
    (
        "work_status",
        "Add your work status",
        "Choose fresher or experienced so your work history is clear.",
        10,
    ),
    (
        "company_name",
        "Add your employment details",
        "Enter the name of your current or most recent employer.",
        10,
    ),
    (
        "resume",
        "Create or upload your resume",
        "Include a recent project, your contribution and the result.",
        15,
    ),
    (
        "photo",
        "Add a profile photo",
        "Choose a clear, recent photo if you want one on your profile.",
        5,
    ),
]
RULE_KEYS = tuple(row[0] for row in RULES)
OPTIONAL_RULE_KEYS = frozenset({"headline", "photo", "key_skills", "resume"})


def default_config() -> dict[str, Any]:
    return {
        "metrics": dict.fromkeys(("views", "search", "actions", "applications", "strength"), True),
        "rollout_percent": 100,
        "rules": [
            {
                "key": key,
                "label": label,
                "benefit": benefit,
                "weight": weight,
                "enabled": True,
                "order": index,
            }
            for index, (key, label, benefit, weight) in enumerate(RULES)
        ],
    }


def comparison(current: int, previous: int) -> dict[str, Any]:
    return {
        "current": current,
        "previous": previous,
        "change": current - previous,
        "percent_change": round((current - previous) * 100 / previous, 1) if previous else None,
    }


def strength(
    facts: dict[str, Any],
    rules: list[dict[str, Any]],
    percent: int,
    missing: list[tuple[str, str]],
) -> dict[str, Any]:
    """Staff can customise wording and prioritise suggestions. The form owns completion."""
    enabled = {rule["key"]: rule for rule in rules if rule["enabled"]}
    steps = []
    for key, label in missing:
        rule = enabled.get(key, {})
        steps.append(
            {
                "key": key,
                "label": rule.get("label", label),
                "benefit": rule.get("benefit", ""),
                "optional": False,
                "gain": 0,
            }
        )

    present = {
        "key_skills": any(
            str(s).strip().casefold() not in {"", "general", "fresher"}
            for s in facts.get("key_skills") or []
        ),
        "headline": bool((facts.get("headline") or "").strip()),
        "photo": bool(facts.get("photo")),
        "resume": bool(facts.get("resume")),
    }
    for rule in sorted(enabled.values(), key=lambda r: (-r["weight"], r["order"])):
        key = rule["key"]
        if key in OPTIONAL_RULE_KEYS and not present[key]:
            steps.append(
                {
                    "key": key,
                    "label": rule["label"],
                    "benefit": rule["benefit"],
                    "optional": True,
                    "gain": 0,
                }
            )
    return {"score": percent, "earned_weight": percent, "total_weight": 100, "next_steps": steps}
