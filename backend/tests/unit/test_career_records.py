"""What each job and course holds beside its resume entry (2026-12-28)."""

from typing import Any

from app.modules.candidate import records
from app.modules.candidate.career import CareerDetails
from app.modules.candidate.records import CareerRecords, EducationRecord, JobRecord
from app.modules.resume.structuring import StructuredResume


def _doc(**fields: Any) -> dict[str, Any]:
    return StructuredResume.model_validate(fields).model_dump(mode="json")


SHOP = {"company": "Reliance", "job_title": "Cashier", "start_date": "2020-01"}
BANK = {"company": "HDFC Bank", "job_title": "Teller", "start_date": "2023-02", "is_current": True}
PLACEMENT = {"company": "Zoho", "job_title": "Trainee", "employment_type": "Internship"}


def test_a_record_follows_its_job_wherever_it_moves_and_goes_with_it() -> None:
    kept = CareerRecords(
        jobs=[
            JobRecord(company_name="HDFC Bank", employment_start="2023-02", annual_salary=600_000),
            JobRecord(company_name="Reliance", employment_start="2020-01", annual_salary=240_000),
        ]
    )
    # An internship has no salary to keep, so it takes no record.
    moved = records.fitted(kept, _doc(experience=[SHOP, PLACEMENT, BANK]))
    assert [(job.company_name, job.annual_salary) for job in moved.jobs] == [
        ("Reliance", 240_000),
        ("HDFC Bank", 600_000),
    ]
    # Spelled better on "Check your details", and a new job beside it.
    renamed = {**SHOP, "company": "Reliance Retail"}
    new = {"company": "Titan", "job_title": "Lead", "start_date": "2024-01"}
    after = records.fitted(kept, _doc(experience=[new, renamed]))
    assert [(job.company_name, job.annual_salary) for job in after.jobs] == [
        ("Titan", None),
        ("Reliance Retail", 240_000),
    ]


def test_two_jobs_at_one_company_keep_their_own_salaries() -> None:
    kept = CareerRecords(
        jobs=[
            JobRecord(company_name="TCS", employment_start="2018-01", annual_salary=300_000),
            JobRecord(company_name="TCS", employment_start="2021-01", annual_salary=900_000),
        ]
    )
    jobs = [{"company": "TCS", "start_date": start} for start in ("2021-01", "2018-01")]
    assert [job.annual_salary for job in records.fitted(kept, _doc(experience=jobs)).jobs] == [
        900_000,
        300_000,
    ]


def test_the_profile_takes_the_latest_job_and_the_highest_study() -> None:
    kept = CareerRecords(
        experience_years=6,
        experience_months=2,
        jobs=[
            JobRecord(company_name="Reliance", annual_salary=240_000, industry="Retail"),
            JobRecord(
                company_name="HDFC Bank",
                annual_salary=600_000,
                notice_period="30_DAYS",
                industry="Banking",
                job_role="Teller",
            ),
        ],
        education=[
            EducationRecord(
                institution="IIT Bombay",
                qualification="M.Tech",
                highest_qualification="Post Graduation (Masters)",
                course="M.Tech",
                course_type="FULL_TIME",
            ),
            EducationRecord(
                institution="COEP", qualification="B.Tech", course="B.Tech", course_type="PART_TIME"
            ),
        ],
    )
    doc = _doc(
        experience=[SHOP, BANK],
        education=[
            {"institution": "IIT Bombay", "qualification": "M.Tech"},
            {"institution": "COEP", "qualification": "B.Tech"},
        ],
    )
    before = CareerDetails(work_status="EXPERIENCED", currently_employed="YES")
    after = records.onto(before, kept, doc)
    assert (after.annual_salary, after.notice_period) == (600_000, "30_DAYS")
    assert (after.industry, after.job_role) == ("Banking", "Teller")
    assert (after.experience_years, after.experience_months) == (6, 2)
    assert (after.course, after.course_type) == ("M.Tech", "FULL_TIME")


def test_a_fresher_takes_nothing_from_a_job() -> None:
    kept = CareerRecords(experience_years=2, jobs=[JobRecord(annual_salary=1, industry="Retail")])
    after = records.onto(CareerDetails(work_status="FRESHER"), kept, _doc(experience=[SHOP]))
    assert after.annual_salary is None and after.experience_years == 0 and not after.industry


def test_what_was_never_typed_leaves_the_profile_as_it_is() -> None:
    before = CareerDetails(
        work_status="EXPERIENCED", annual_salary=5, industry="Retail", course="B.Com"
    )
    doc = _doc(experience=[SHOP], education=[{"institution": "COEP"}])
    assert records.onto(before, CareerRecords(), doc) == before


def test_an_old_profile_opens_with_what_it_already_holds() -> None:
    details = CareerDetails(
        work_status="EXPERIENCED",
        company_name="Reliance",
        employment_start="2020-01",
        experience_years=3,
        annual_salary=240_000,
        industry="Retail",
        highest_qualification="Graduation (Bachelors)",
        course="B.Com",
        institution="COEP",
        starting_year=2016,
    )
    first = records.stored(None, details)
    assert first.jobs[0].annual_salary == 240_000 and first.jobs[0].industry == "Retail"
    assert first.education[0].course == "B.Com" and first.education[0].qualification == "B.Com"
    # It may be the total of an earlier resume, so the dates are counted again.
    assert first.experience_years is None
    assert records.stored(None, CareerDetails()) == CareerRecords()


def test_another_course_at_the_same_college_is_another_study() -> None:
    kept = CareerRecords(
        education=[
            EducationRecord(
                institution="COEP", qualification="B.Tech", course="B.Tech", course_type="FULL_TIME"
            )
        ]
    )
    same = {"institution": "COEP Pune", "qualification": "B.Tech"}
    doc = _doc(education=[{"institution": "COEP", "qualification": "M.Tech"}, same])
    assert [study.course for study in records.fitted(kept, doc).education] == ["", ""]
    doc = _doc(education=[{"institution": "COEP", "qualification": "B.Tech", "start_date": "2016"}])
    assert records.fitted(kept, doc).education[0].course_type == "FULL_TIME"


def test_a_later_change_on_the_profile_reaches_the_same_job_only() -> None:
    kept = CareerRecords(
        jobs=[
            JobRecord(company_name="Reliance", annual_salary=240_000),
            JobRecord(company_name="HDFC Bank", annual_salary=600_000),
        ]
    )
    raised = CareerDetails(
        work_status="EXPERIENCED", company_name="hdfc bank", annual_salary=700_000
    )
    before = raised.model_copy(update={"annual_salary": 600_000})
    after = records.follow(kept, before, raised)
    assert [job.annual_salary for job in after.jobs] == [240_000, 700_000]


def test_an_answer_nobody_changed_on_the_profile_leaves_the_newer_one_alone() -> None:
    """Raised in the resume builder and not saved yet, then a new phone number."""
    kept = CareerRecords(
        jobs=[JobRecord(company_name="TCS", annual_salary=700_000, industry="IT")],
        education=[EducationRecord(institution="COEP", course="MBA", course_type="ONLINE")],
        experience_years=6,
    )
    before = CareerDetails(
        work_status="EXPERIENCED",
        company_name="TCS",
        annual_salary=500_000,
        institution="COEP",
        highest_qualification="Graduation (Bachelors)",
        course="B.Com",
        course_type="FULL_TIME",
        experience_years=5,
    )
    after = records.follow(kept, before, before.model_copy(update={"phone": "+919820011223"}))
    assert after == kept


def test_two_jobs_that_began_together_at_one_company_keep_their_own_salaries() -> None:
    trainee = {"company": "TCS", "job_title": "Trainee", "start_date": "2022", "end_date": "2022"}
    engineer = {"company": "TCS", "job_title": "Engineer", "start_date": "2022", "is_current": True}
    said = CareerRecords(
        jobs=[
            JobRecord(company_name="TCS", employment_start="2022", annual_salary=200_000),
            JobRecord(company_name="TCS", employment_start="2022", annual_salary=900_000),
        ]
    )
    stored = records.fitted(said, _doc(experience=[trainee, engineer]))
    printed = records.fitted(stored, _doc(experience=[engineer, trainee]))
    assert [job.annual_salary for job in printed.jobs] == [900_000, 200_000]
    # A better title on one of them does not mix them up either.
    lead = {**engineer, "job_title": "Lead engineer"}
    again = records.fitted(printed, _doc(experience=[trainee, lead]))
    assert [job.annual_salary for job in again.jobs] == [200_000, 900_000]


def test_answers_of_an_entry_only_the_profile_still_holds_are_kept() -> None:
    before = CareerRecords(
        jobs=[
            JobRecord(company_name="Reliance", employment_start="2020-01", annual_salary=240_000),
            JobRecord(company_name="HDFC Bank", employment_start="2023-02", annual_salary=600_000),
        ],
        education=[EducationRecord(institution="COEP", qualification="B.Tech", course="B.Tech")],
    )
    said = CareerRecords(
        experience_years=4,
        jobs=[JobRecord(company_name="HDFC Bank", employment_start="2023-02", annual_salary=700)],
    )
    draft, published = _doc(experience=[BANK]), _doc(experience=[SHOP, BANK])
    after = records.kept(said, before, draft, published)
    assert [(job.company_name, job.annual_salary) for job in after.jobs] == [
        ("HDFC Bank", 700),
        ("Reliance", 240_000),
    ]
    assert after.experience_years == 4 and after.education == []
    # Published without it, it goes.
    assert [job.company_name for job in records.kept(after, after, draft).jobs] == ["HDFC Bank"]


def test_a_later_change_on_the_old_form_renames_the_record_it_is_about() -> None:
    kept = CareerRecords(
        jobs=[
            JobRecord(company_name="TCS", employment_start="2018-01", annual_salary=1),
            JobRecord(company_name="TCS", employment_start="2021-01", annual_salary=2),
        ],
        education=[
            EducationRecord(institution="Symbiosis", qualification="M.Com", course_type="ONLINE"),
            EducationRecord(
                institution="COEP", qualification="B.Com", course="B.Com", course_type="FULL_TIME"
            ),
        ],
    )
    before = CareerDetails(
        work_status="EXPERIENCED",
        company_name="TCS",
        employment_start="2021-01",
        annual_salary=2,
        institution="COEP",
        course="B.Com",
        highest_qualification="Graduation (Bachelors)",
        course_type="FULL_TIME",
    )
    after = records.follow(
        kept,
        before,
        before.model_copy(update={"company_name": "Infosys", "annual_salary": 3, "course": "BBA"}),
    )
    assert [(j.company_name, j.employment_start, j.annual_salary) for j in after.jobs] == [
        ("TCS", "2018-01", 1),
        ("Infosys", "2021-01", 3),
    ]
    assert [(s.qualification, s.course_type) for s in after.education] == [
        ("M.Com", "ONLINE"),
        ("BBA", "FULL_TIME"),
    ]
