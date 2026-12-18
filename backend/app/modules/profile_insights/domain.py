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
#: Rules for things the profile form does not require (2026-11-23). They
#: stay as suggestions in `next_steps` but never count toward the score, so a
#: candidate who filled every required field reaches 100% -- before, an
#: unwritten headline or a missing photo held a complete profile at 85%.
OPTIONAL_RULE_KEYS = frozenset({"headline", "photo"})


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


def strength(facts: dict[str, Any], rules: list[dict[str, Any]]) -> dict[str, Any]:
    applicable = [
        rule
        for rule in rules
        if rule["enabled"]
        and not (rule["key"] == "company_name" and facts.get("work_status") == "FRESHER")
    ]

    def present(value: Any) -> bool:
        if isinstance(value, str):
            return bool(value.strip())
        if isinstance(value, list):
            return any(str(item).strip() for item in value)
        return value is not None and value is not False

    facts = dict(facts)
    if isinstance(facts.get("key_skills"), list):
        facts["key_skills"] = [
            skill
            for skill in facts["key_skills"]
            if str(skill).strip().casefold() not in {"general", "fresher"}
        ]

    # If staff enabled only optional rules, those are what they asked to
    # measure, so they count.
    counted = [rule for rule in applicable if rule["key"] not in OPTIONAL_RULE_KEYS] or applicable
    total = sum(rule["weight"] for rule in counted)
    earned = sum(rule["weight"] for rule in counted if present(facts.get(rule["key"])))
    # Required steps first, then optional suggestions, each in form order.
    missing = sorted(
        [rule for rule in applicable if not present(facts.get(rule["key"]))],
        key=lambda rule: (rule["key"] in OPTIONAL_RULE_KEYS, rule["order"], -rule["weight"]),
    )
    return {
        "score": round(100 * earned / total) if total else 0,
        "earned_weight": earned,
        "total_weight": total,
        "next_steps": [
            {
                "key": rule["key"],
                "label": rule["label"],
                "benefit": rule["benefit"],
                "optional": rule not in counted,
                "gain": (
                    round(100 * (earned + rule["weight"]) / total) - round(100 * earned / total)
                    if rule in counted and total
                    else 0
                ),
            }
            for rule in missing
        ],
    }
