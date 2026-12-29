"""What each job and course holds beside its resume entry (2026-12-28)."""

from typing import Any

import pytest

from app.modules.candidate import records
from app.modules.candidate.career import CareerDetails
from app.modules.candidate.professional import job_named, jobs_named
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


#: Promoted at one company: the resume dates the newer role only.
MANAGER = {
    "company": "Reliance",
    "job_title": "Manager",
    "start_date": "2023-02",
    "is_current": True,
}
CLERK = {"company": "Reliance", "job_title": "Clerk"}
#: Two older roles there that nothing sets apart but their titles.
CASHIER = {**CLERK, "job_title": "Cashier"}
TYPED = {"work_status": "EXPERIENCED", "company_name": "reliance ", "annual_salary": 420_000}


@pytest.mark.parametrize(
    ("said", "jobs", "named"),
    [
        # The month, and of two that began together the title.
        ({"employment_start": "2023-02"}, [CLERK, MANAGER], [1]),
        ({"employment_start": "2023-02", "job_title": "Lead"}, [{**MANAGER}, MANAGER], [0, 1]),
        (
            {"employment_start": "2023-02", "job_title": "Lead"},
            [MANAGER, {**MANAGER, "job_title": "lead"}],
            [1],
        ),
        # No month typed is not the month of a job without one.
        ({"job_title": "Manager"}, [CLERK, MANAGER], [1]),
        ({"currently_employed": "YES"}, [CLERK, MANAGER], [1]),
        # Another month than the resume's: the title says which.
        ({"employment_start": "2023-03", "job_title": "clerk"}, [MANAGER, CLERK], [1]),
        # The only one there is the one, whatever else differs.
        ({"employment_start": "2019-01", "job_title": "Lead"}, [BANK, MANAGER], [1]),
        # Nothing settles it: both, the latest first.
        ({"employment_start": "2019-01"}, [CLERK, MANAGER], [1, 0]),
        ({"job_title": "Lead"}, [CLERK, CASHIER], [0, 1]),
        ({"company_name": "Titan"}, [CLERK, MANAGER], []),
        ({"company_name": ""}, [{**CLERK, "company": ""}], []),
    ],
)
def test_which_job_the_profiles_answers_can_be_about(
    said: dict[str, Any], jobs: list[dict[str, Any]], named: list[int]
) -> None:
    details = CareerDetails(**(TYPED | said))
    doc = _doc(experience=jobs)["experience"]
    assert jobs_named(details, doc) == named
    assert job_named(details, doc) == (named[0] if named else None)


def test_a_salary_is_put_beside_a_job_for_staff_only_when_it_is_certain() -> None:
    doc = _doc(experience=[MANAGER, CLERK, CASHIER, PLACEMENT, BANK])
    clear = CareerDetails(**TYPED, job_title="Clerk", notice_period="30_DAYS", industry="Retail")
    beside, job, study = records.for_staff(None, clear, doc, [])
    assert (job, study) == (1, None)
    assert [each.annual_salary for each in beside.jobs] == [None, 420_000, None, None]
    assert beside.jobs[1].notice_period == "30_DAYS" and beside.jobs[1].industry == "Retail"
    unclear = CareerDetails(**TYPED, job_title="Lead", employment_start="2019-01")
    beside, job, _ = records.for_staff(None, unclear, doc, [])
    assert job is None and all(each.annual_salary is None for each in beside.jobs)


def test_staff_are_given_what_every_job_and_study_holds() -> None:
    mcom = {"institution": "Symbiosis", "qualification": "M.Com", "start_date": "2021"}
    bcom = {"institution": "COEP", "qualification": "B.Com", "start_date": "2018"}
    kept = CareerRecords(
        jobs=[
            JobRecord(company_name="Reliance", employment_start="2020-01", annual_salary=240_000),
            JobRecord(company_name="HDFC Bank", employment_start="2023-02", annual_salary=600_000),
        ],
        education=[
            EducationRecord(institution="COEP", qualification="B.Com", course_type="ONLINE")
        ],
    ).model_dump(mode="json")
    details = CareerDetails(
        work_status="EXPERIENCED",
        company_name="HDFC Bank",
        employment_start="2023-02",
        annual_salary=500_000,
        notice_period="15_DAYS",
        institution="Symbiosis",
        course="M.Com",
        course_type="PART_TIME",
    )
    doc = _doc(experience=[BANK, SHOP], education=[mcom, bcom])
    beside, job, study = records.for_staff(kept, details, doc, ["", ""])
    assert (job, study) == (0, 0)
    # A record that has its own answer keeps it: it may be the newer one.
    assert [(j.annual_salary, j.notice_period) for j in beside.jobs] == [
        (600_000, "15_DAYS"),
        (240_000, ""),
    ]
    assert [each.course_type for each in beside.education] == ["PART_TIME", "ONLINE"]


def test_a_freshers_old_answers_are_put_beside_no_job() -> None:
    details = CareerDetails(**(TYPED | {"work_status": "FRESHER"}), employment_start="2023-02")
    beside, job, _ = records.for_staff(None, details, _doc(experience=[MANAGER]), [])
    assert job is None and beside.jobs[0].annual_salary is None


def test_a_corrected_month_does_not_mix_up_two_jobs_at_one_company() -> None:
    kept = CareerRecords(
        jobs=[
            JobRecord(company_name="TCS", job_title="Lead", annual_salary=900_000),
            JobRecord(company_name="TCS", job_title="Trainee", annual_salary=200_000),
        ]
    )
    jobs = [
        {"company": "TCS", "job_title": "Trainee", "start_date": "2019-06"},
        {"company": "TCS", "job_title": "Lead", "start_date": "2021-06"},
    ]
    after = records.fitted(kept, _doc(experience=jobs))
    assert [job.annual_salary for job in after.jobs] == [200_000, 900_000]


def test_an_answer_about_the_job_they_hold_now_is_not_put_on_an_older_one() -> None:
    """Neither the month nor the title tells these two apart: only the resume
    says which is current, and the record has to be the one it edits."""
    now = {"company": "TCS", "job_title": "Engineer", "is_current": True}
    then = {"company": "TCS", "job_title": "Engineer", "start_date": "2018-06"}
    kept = CareerRecords(
        jobs=[
            JobRecord(company_name="TCS", job_title="Engineer", annual_salary=900_000),
            JobRecord(
                company_name="TCS",
                job_title="Engineer",
                employment_start="2018-06",
                annual_salary=300_000,
            ),
        ]
    )
    before = CareerDetails(
        work_status="EXPERIENCED",
        company_name="TCS",
        job_title="Engineer",
        currently_employed="YES",
        annual_salary=900_000,
    )
    # Before anything is approved there is no resume to ask.
    for doc in (_doc(experience=[now, then]), None):
        raised = before.model_copy(update={"annual_salary": 1_200_000})
        after = records.follow(kept, before, raised, doc)
        assert [job.annual_salary for job in after.jobs] == [1_200_000, 300_000]
        dated = before.model_copy(update={"employment_start": "2022-01"})
        after = records.follow(kept, before, dated, doc)
        assert [(job.employment_start, job.annual_salary) for job in after.jobs] == [
            ("2022-01", 900_000),
            ("2018-06", 300_000),
        ]


def test_a_company_alone_does_not_say_which_of_two_jobs_a_record_is_about() -> None:
    lead = JobRecord(
        company_name="Reliance",
        job_title="Lead",
        employment_start="2018-05",
        annual_salary=420_000,
    )
    # The month is another company's here, so it says nothing either.
    other = {"company": "Infosys", "job_title": "Tester", "start_date": "2018-05"}
    kept = CareerRecords(jobs=[lead])
    after = records.fitted(kept, _doc(experience=[CLERK, CASHIER, other]))
    assert [job.annual_salary for job in after.jobs] == [None, None, None]
    # One of them has its own, so the other is the only one left.
    clerk = JobRecord(company_name="Reliance", job_title="Clerk", annual_salary=150_000)
    after = records.fitted(CareerRecords(jobs=[lead, clerk]), _doc(experience=[CLERK, CASHIER]))
    assert [job.annual_salary for job in after.jobs] == [150_000, 420_000]


def test_approving_an_older_profile_puts_its_salary_beside_no_second_job() -> None:
    """What is saved at approval is read by staff ever after."""
    details = CareerDetails(
        **TYPED, job_title="Lead", employment_start="2023-03", currently_employed="YES"
    )
    clerk = {**CLERK, "start_date": "2019-01", "end_date": "2023-01"}
    doc = _doc(experience=[clerk, MANAGER])
    before = records.stored(None, details)
    saved = records.kept(before, before, doc).model_dump(mode="json")
    beside, job, _ = records.for_staff(saved, details, doc, [])
    assert (job, [each.annual_salary for each in beside.jobs]) == (1, [None, 420_000])
    unclear = details.model_copy(update={"currently_employed": "NO", "employment_start": "2018-05"})
    before = records.stored(None, unclear)
    saved = records.kept(before, before, doc).model_dump(mode="json")
    beside, job, _ = records.for_staff(saved, unclear, doc, [])
    assert (job, [each.annual_salary for each in beside.jobs]) == (None, [None, None])
