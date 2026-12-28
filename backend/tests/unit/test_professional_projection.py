"""What a resume's work history does to the profile's fresher/experienced answer.

The answer decides which jobs a candidate may apply to ("freshers only" asks
for zero months) and whether the profile demands a salary. So one college
internship on a CV must not turn a fresh graduate into an experienced hire.
"""

from __future__ import annotations

from typing import Any

import pytest

from app.modules.candidate import professional
from app.modules.candidate.career import CareerDetails, match_terms, missing_required
from app.modules.jobs.domain import meets_experience

EMPTY = professional.checked({})


def _with_jobs(*jobs: dict[str, Any]) -> dict[str, Any]:
    return professional.checked({**EMPTY, "experience": list(jobs)})


INTERNSHIP = {
    "job_title": "Accounts Intern",
    "company": "Joshi & Co",
    "employment_type": "Internship",
    "start_date": "2026-01",
    "end_date": "2026-03",
}
JOB = {
    "job_title": "Accountant",
    "company": "Kulkarni Traders",
    "employment_type": "Full-time",
    "start_date": "2024-01",
    "end_date": "2025-12",
}


@pytest.mark.parametrize("stated", ["FRESHER", ""])
def test_internships_alone_leave_a_candidate_a_fresher(stated: str) -> None:
    details = professional.project(CareerDetails(work_status=stated), EMPTY, _with_jobs(INTERNSHIP))

    assert details.work_status == "FRESHER"
    assert (details.experience_years, details.experience_months) == (0, 0)
    assert details.company_name == ""
    assert "annual_salary" not in missing_required(details)


def test_a_fresher_with_an_internship_may_still_apply_to_a_freshers_only_job() -> None:
    details = professional.project(
        CareerDetails(work_status="FRESHER"), EMPTY, _with_jobs(INTERNSHIP)
    )

    assert meets_experience(
        have_months=match_terms(details).experience_months, minimum_months=0, freshers_only=True
    )


@pytest.mark.parametrize(
    ("job_title", "employment_type"),
    [
        ("Software Engineering Intern", ""),
        ("Marketing", "Internship"),
        ("Summer Internship - Finance", ""),
        ("Apprentice Electrician", ""),
        ("Audit Assistant", "Articleship"),
    ],
)
def test_an_internship_is_recognised_from_its_title_or_its_type(
    job_title: str, employment_type: str
) -> None:
    row = {**INTERNSHIP, "job_title": job_title, "employment_type": employment_type}

    details = professional.project(CareerDetails(work_status="FRESHER"), EMPTY, _with_jobs(row))

    assert details.work_status == "FRESHER"


@pytest.mark.parametrize(
    "job_title",
    [
        "Internal Auditor",
        "International Sales Executive",
        # Full-time first jobs in India, whatever the word looks like.
        "Management Trainee",
        "Graduate Engineer Trainee",
    ],
)
def test_a_real_job_is_never_taken_for_an_internship(job_title: str) -> None:
    row = {**JOB, "job_title": job_title}

    details = professional.project(CareerDetails(work_status="FRESHER"), EMPTY, _with_jobs(row))

    assert details.work_status == "EXPERIENCED"
    assert details.experience_years == 2


def test_a_job_beside_an_internship_still_makes_a_candidate_experienced() -> None:
    details = professional.project(CareerDetails(), EMPTY, _with_jobs(JOB, INTERNSHIP))

    assert details.work_status == "EXPERIENCED"
    assert details.company_name == "Kulkarni Traders"


def test_a_candidate_who_says_they_are_experienced_is_believed() -> None:
    """Their own statement wins; the internship then fills in what they did."""
    details = professional.project(
        CareerDetails(work_status="EXPERIENCED"), EMPTY, _with_jobs(INTERNSHIP)
    )

    assert details.work_status == "EXPERIENCED"
    assert details.company_name == "Joshi & Co"


def test_a_first_job_beside_internships_is_added_whole_and_the_internship_stays() -> None:
    before = CareerDetails(work_status="FRESHER")
    after = CareerDetails(
        work_status="EXPERIENCED",
        currently_employed="YES",
        company_name="Titan",
        job_title="Sales executive",
        employment_start="2025-02",
    )
    doc = _with_jobs(INTERNSHIP)
    edited = professional.apply_profile(doc, before, after)["experience"]
    assert edited[0] == doc["experience"][0]
    job = {key: edited[1][key] for key in ("company", "job_title", "start_date", "is_current")}
    assert job == {
        "company": "Titan",
        "job_title": "Sales executive",
        "start_date": "2025-02",
        "is_current": True,
    }
    # Nothing that names a job: nothing to add.
    status = CareerDetails(work_status="EXPERIENCED", currently_employed="YES")
    assert professional.apply_profile(doc, before, status)["experience"] == doc["experience"]


def test_a_changed_month_on_a_placement_still_edits_the_placement() -> None:
    before = CareerDetails(
        work_status="EXPERIENCED",
        company_name="Joshi & Co",
        job_title="Accounts Intern",
        employment_start="2026-01",
        employment_end="2026-03",
    )
    doc = _with_jobs(INTERNSHIP)
    after = before.model_copy(update={"employment_start": "2026-02"})
    edited = professional.apply_profile(doc, before, after)["experience"]
    assert len(edited) == 1 and edited[0]["start_date"] == "2026-02"


def test_the_old_form_edits_the_job_and_the_study_it_was_showing() -> None:
    old = {**JOB, "company": "TCS", "start_date": "2018-01", "end_date": "2020-01"}
    new = {**JOB, "company": "TCS", "start_date": "2021-01", "is_current": True, "end_date": ""}
    doc = professional.checked(
        {
            "experience": [new, old],
            "education": [
                {"qualification": "M.Com", "institution": "Symbiosis"},
                {"qualification": "B.Com", "institution": "Fergusson"},
            ],
        }
    )
    before = CareerDetails(
        work_status="EXPERIENCED",
        company_name="TCS",
        employment_start="2018-01",
        institution="Fergusson",
        course="B.Com",
    )
    after = before.model_copy(update={"job_title": "Lead", "passing_year": 2018})
    edited = professional.apply_profile(doc, before, after)
    assert [job["job_title"] for job in edited["experience"]] == [JOB["job_title"], "Lead"]
    assert [study["end_date"] for study in edited["education"]] == ["", "2018"]


SHOP = {"company": "Reliance", "job_title": "Cashier", "start_date": "2020-01"}
BANK = {"company": "HDFC Bank", "job_title": "Teller", "start_date": "2023-02"}
TITAN = {"company": "Titan", "job_title": "Lead", "start_date": "2024-01"}


def test_a_reorder_or_a_replaced_job_never_moves_draft_text_to_another_company() -> None:
    old = _with_jobs(SHOP, BANK)
    draft = _with_jobs({**SHOP, "description": "Ran the till."}, BANK)
    moved, conflicts = professional.rebase(old, _with_jobs(BANK, SHOP), draft)
    assert conflicts == []
    assert [(j["company"], j["description"]) for j in moved["experience"]] == [
        ("HDFC Bank", ""),
        ("Reliance", "Ran the till."),
    ]
    # Taken out by the save and edited in the draft: theirs to choose.
    replaced = _with_jobs({**TITAN, "start_date": "2020-01"}, BANK)
    kept, conflicts = professional.rebase(old, replaced, draft)
    assert conflicts == ["experience"] and kept == draft


def test_a_job_added_or_removed_beside_an_edit_is_no_conflict() -> None:
    old = _with_jobs(SHOP, BANK)
    draft = _with_jobs({**SHOP, "description": "Ran the till."}, BANK, INTERNSHIP)
    merged, conflicts = professional.rebase(old, _with_jobs(TITAN, SHOP), draft)
    assert conflicts == []
    assert [j["company"] for j in merged["experience"]] == ["Titan", "Reliance", "Joshi & Co"]
    assert merged["experience"][1]["description"] == "Ran the till."
    # What the draft took out stays out, unless the save changed it.
    fewer = _with_jobs(BANK)
    merged, conflicts = professional.rebase(old, _with_jobs(TITAN, SHOP, BANK), fewer)
    assert conflicts == [] and len(merged["experience"]) == 2
    changed = _with_jobs({**SHOP, "location": "Pune"}, BANK)
    assert professional.rebase(old, changed, fewer)[1] == ["experience"]
