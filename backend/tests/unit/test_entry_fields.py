"""One list of boxes for a job, an internship, a project and a qualification.

`fixtures/entry_fields.json` is what the app and the website are tested
against as well, so a box cannot be renamed or dropped in one place only.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from app.modules.candidate import onboarding_policy, professional
from app.modules.candidate.records import EducationRecord, JobRecord
from app.modules.resume import structuring

LIST: dict[str, Any] = json.loads(
    (Path(__file__).parents[1] / "fixtures" / "entry_fields.json").read_text(encoding="utf-8")
)

#: What a list holds that has no box of its own, and which box says it.
SAID_BY_ANOTHER = {
    "job": {"highlights"},  # the lines of the description
    "internship": {"highlights", "employment_type"},  # being an internship
    "project": set(),
    "study": {"qualification", "field_of_study"},  # the course and the specialization
}
NAMES_THE_ENTRY = {
    "company_name",
    "employment_start",
    "starting_year",
    "taxonomy_others",
    "education_others",
}


@pytest.mark.parametrize(
    ("kind", "entry", "record"),
    [
        ("job", structuring.ResumeExperience, JobRecord),
        ("internship", structuring.ResumeExperience, None),
        ("project", structuring.ResumeProject, None),
        ("study", structuring.ResumeEducation, EducationRecord),
    ],
)
def test_the_boxes_are_what_the_server_keeps(kind: str, entry: Any, record: Any) -> None:
    boxes = LIST["fields"][kind]
    on_the_resume = {field["key"] for field in boxes if not field.get("private")}
    ours = set(record.model_fields) if record else set()
    ours = {key for key in ours - NAMES_THE_ENTRY if not key.endswith("_id")}
    if kind == "study":
        # Chosen from the lists; the resume keeps their names in words of its own.
        on_the_resume -= {"highest_qualification", "course", "specialization"}
        ours -= {"qualification", "institution"}
    assert on_the_resume == set(entry.model_fields) - SAID_BY_ANOTHER[kind]
    assert {field["key"] for field in boxes} == on_the_resume | ours


def test_the_limits_are_the_servers() -> None:
    limits = LIST["limits"]
    most = {
        key: next(rule.max_length for rule in field.metadata if hasattr(rule, "max_length"))
        for key, field in structuring.StructuredResume.model_fields.items()
        if key in {"experience", "projects", "education"}
    }
    assert most == {
        "experience": limits["work"],
        "projects": limits["projects"],
        "education": limits["studies"],
    }
    assert limits["years"] == onboarding_policy.EDUCATION_MAX_YEARS
    assert limits["phdYears"] == onboarding_policy.PHD_MAX_YEARS


@pytest.mark.parametrize("example", LIST["work_order"], ids=lambda each: each["why"][:30])
def test_jobs_are_put_in_the_order_the_app_uses(example: dict[str, Any]) -> None:
    rows = [
        {"job_title": title, "employment_type": "", "start_date": start, "is_current": current}
        for title, start, current in example["rows"]
    ]
    assert professional.work_order(rows) == example["order"]
