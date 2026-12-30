"""Rules published with form metadata; enforced again when saving."""

import re
from typing import Any

EDUCATION_MAX_YEARS = 7
PHD_MAX_YEARS = 10
_PHD = re.compile(r"\bph\.?\s*d\b|\bdoctora", re.IGNORECASE)


def longest_study(level: str) -> int:
    """In years, from the first to the last."""
    return PHD_MAX_YEARS if _PHD.search(level) else EDUCATION_MAX_YEARS


def field_rules(key: str, required: bool) -> dict[str, Any]:
    required_when = "ALWAYS" if required else "NEVER"
    visible_when = "ALWAYS"
    history = {
        "experience_years",
        "experience_months",
        "company_name",
        "job_title",
        "employment_start",
        "annual_salary",
        "annual_salary_currency",
        "industry",
        "department",
        "role_category",
        "job_role",
    }
    if key in history:
        visible_when = "EXPERIENCED"
    if key in {
        "currently_employed",
        "company_name",
        "job_title",
        "employment_start",
        "annual_salary",
    }:
        required_when = "EXPERIENCED"
    if key == "employment_end":
        visible_when = required_when = "PREVIOUS"
    if key == "notice_period":
        visible_when = "EMPLOYMENT_CHOSEN"
        required_when = "EMPLOYED"
    if key in {"preferred_salary", "key_skills"}:
        required_when = "NEVER"
    if key == "key_skills":
        visible_when = "NEVER"
    if key == "team_size_managed":
        # In the profile, whoever they are; sign-up does not ask it. An app that
        # has not heard of this rule leaves the field out (2026-12-26).
        visible_when = "PROFILE"
    if key == "gender":
        required_when = "ALWAYS"
    return {
        "required_when": required_when,
        "visible_when": visible_when,
        "education_max_years": EDUCATION_MAX_YEARS,
    }


def matches(condition: str, details: Any) -> bool:
    if condition == "ALWAYS":
        return True
    if condition == "EMPLOYMENT_CHOSEN":
        return bool(details.currently_employed in {"YES", "NO"})
    if condition == "EMPLOYED":
        return bool(details.currently_employed == "YES")
    if condition == "EXPERIENCED":
        return bool(details.work_status == "EXPERIENCED" or details.currently_employed == "YES")
    if condition == "PREVIOUS":
        return bool(details.work_status == "EXPERIENCED" and details.currently_employed == "NO")
    return False
