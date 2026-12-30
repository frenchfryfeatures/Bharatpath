"""The app's Profile details page counts what is left itself, from the answers it
shows (2026-12-29). These cases hold its count equal to the server's, which Home
shows; `mobile-app/tests/profile-overview.cjs` runs the same file."""

import json
from pathlib import Path

from app.modules.candidate.career import CareerDetails, form_fields, progress
from app.modules.candidate.onboarding import checklist

SHARED = json.loads(
    (Path(__file__).parent.parent / "fixtures/profile_progress.json").read_text(encoding="utf8")
)


def test_the_shared_cases_are_what_the_server_counts() -> None:
    assert SHARED["fields"] == json.loads(json.dumps(form_fields()))
    for case in SHARED["cases"]:
        details = CareerDetails.model_validate(case["details"])
        percent, missing = progress(details, case["name"])
        assert (percent, sorted(missing)) == (case["percent"], case["missing"]), case["why"]


def test_someone_who_left_their_job_is_asked_for_the_job_they_had() -> None:
    details = CareerDetails(work_status="EXPERIENCED", currently_employed="NO")
    labels = {field.key: field.label for field in checklist(details, "Meena")[1]}
    assert labels["company_name"] == "Previous Company"
    assert labels["job_title"] == "Previous Job Title"
    assert labels["experience_years"] == "Total work experience"
    working = CareerDetails(work_status="EXPERIENCED", currently_employed="YES")
    assert {f.key: f.label for f in checklist(working, "M")[1]}["company_name"] == "Current Company"
