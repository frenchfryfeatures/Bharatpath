"""Mixed histories use jobs for the summary and keep placements in the document."""

import pytest

from app.modules.candidate import professional
from app.modules.candidate.career import CareerDetails
from app.modules.resume_builder import domain
from tests.unit.test_professional_projection import EMPTY, INTERNSHIP, JOB, _with_jobs


@pytest.mark.parametrize("current", [True, False])
def test_a_placement_does_not_add_months_or_replace_a_job(current: bool) -> None:
    placement = {**INTERNSHIP, "is_current": current}
    doc = _with_jobs(placement, JOB)
    result = professional.project(CareerDetails(), EMPTY, doc)
    assert (result.experience_years, result.experience_months) == (2, 0)
    assert (result.company_name, result.job_title) == (JOB["company"], JOB["job_title"])
    assert result.currently_employed == "NO"
    assert professional.summary_index(doc["experience"]) == 1
    assert professional.duration(doc["experience"]) == 24
    edited = professional.apply_profile(
        doc, result, result.model_copy(update={"job_title": "Lead"})
    )
    assert edited["experience"][0] == doc["experience"][0]
    assert edited["experience"][1]["job_title"] == "Lead"


def test_placement_titles_are_marked_once_only_in_new_version_fields() -> None:
    doc = _with_jobs({**INTERNSHIP, "job_title": "Web Developer"}, INTERNSHIP, JOB)
    fields = domain.scoring_fields(doc)
    assert [job["title"] for job in fields["experience"]] == [
        "Web Developer (Internship)",
        "Accounts Intern",
        "Accountant",
    ]
    assert doc["experience"][0]["job_title"] == "Web Developer"
    assert domain.PARSER_VERSION == "2"
