"""What a job or a course holds beside its resume entry (2026-12-28).

A resume goes to employers and to a model, so a salary, an industry or a course
type is never in that document. Each job and each course keeps them here
instead, on the student's own profile. The keys are `CareerDetails`' own: the
latest job and the highest study are what the profile's single answers say.

A record names its entry by company and starting month, or by college, starting
year and the qualification as the resume writes it. `fitted` puts them side by
side, and drops a record whose entry is gone. An internship and a project have
nothing private, so all of them is in the document: `experience` marked
"Internship", and `projects`.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from typing import Annotated, Any, Literal

from pydantic import Field

from app.core.schemas import ApiSchema
from app.modules.candidate.career import CareerDetails, NoticePeriod, Text
from app.modules.candidate.professional import is_internship, summary_index

Doc = dict[str, Any]
Other = Annotated[str, Field(max_length=160)]


class JobRecord(ApiSchema):
    company_name: Text = ""
    employment_start: Annotated[str, Field(max_length=10)] = ""
    annual_salary_currency: Literal["INR", "USD"] = "INR"
    annual_salary: Annotated[int | None, Field(ge=0, le=1_000_000_000)] = None
    notice_period: NoticePeriod = ""
    industry: Text = ""
    industry_id: uuid.UUID | None = None
    department: Text = ""
    department_id: uuid.UUID | None = None
    role_category: Text = ""
    role_category_id: uuid.UUID | None = None
    job_role: Text = ""
    job_role_id: uuid.UUID | None = None
    taxonomy_others: dict[Literal["industry", "department", "role_category", "job_role"], Other] = (
        Field(default_factory=dict)
    )


class EducationRecord(ApiSchema):
    #: As the resume says it. `course` is the choice from the list.
    qualification: Text = ""
    institution: Text = ""
    starting_year: Annotated[int | None, Field(ge=1950, le=2100)] = None
    highest_qualification: Text = ""
    highest_qualification_id: uuid.UUID | None = None
    course: Text = ""
    course_id: uuid.UUID | None = None
    specialization: Text = ""
    specialization_id: uuid.UUID | None = None
    education_others: dict[Literal["highest_qualification", "course", "specialization"], Other] = (
        Field(default_factory=dict)
    )
    course_type: Literal["", "FULL_TIME", "PART_TIME", "DISTANCE", "ONLINE"] = ""


class CareerRecords(ApiSchema):
    #: All their work, in their own words. Null: count it from the dates.
    experience_years: Annotated[int | None, Field(ge=0, le=60)] = None
    experience_months: Annotated[int | None, Field(ge=0, le=11)] = None
    #: One for each job in `experience` that is not an internship, in its order.
    jobs: Annotated[list[JobRecord], Field(max_length=40)] = Field(default_factory=list)
    #: One for each entry in `education`, in its order.
    education: Annotated[list[EducationRecord], Field(max_length=20)] = Field(default_factory=list)


SALARY = ("annual_salary_currency", "annual_salary")
TAXONOMY = (
    *(key + end for key in ("industry", "department", "role_category") for end in ("", "_id")),
    "job_role",
    "job_role_id",
    "taxonomy_others",
)
COURSE = (
    *(
        key + end
        for key in ("highest_qualification", "course", "specialization")
        for end in ("", "_id")
    ),
    "education_others",
)

#: Where, since when, and for a study which one: another course at the same
#: college is another study.
Name = tuple[str, str, str]
_SAME: tuple[Callable[[Name, Name], bool], ...] = (
    lambda a, b: a == b,
    lambda a, b: bool(a[0]) and (a[0], a[2]) == (b[0], b[2]),
    # A company or a college spelled better than before.
    lambda a, b: bool(a[1]) and a[1:] == b[1:],
)


def _name(value: str) -> str:
    return value.strip().casefold()


def _paired(entries: list[Name], left: list[tuple[Name, Any]]) -> list[Any]:
    """Each entry's record, the surest match first. One is never used twice."""
    found: list[Any] = [None] * len(entries)
    left = list(left)
    for same in _SAME:
        for i, entry in enumerate(entries):
            match = next((r for r in left if found[i] is None and same(entry, r[0])), None)
            if match:
                found[i] = match[1]
                left.remove(match)
    return found


def _jobs(doc: Doc) -> list[Doc]:
    return [job for job in doc["experience"] if not is_internship(job)]


def _starting_year(entry: Doc) -> int | None:
    year = entry["start_date"][:4]
    return int(year) if year.isdigit() and 1950 <= int(year) <= 2100 else None


def fitted(records: CareerRecords, doc: Doc) -> CareerRecords:
    """One record for each entry of this document, in its order."""
    jobs, education = _jobs(doc), doc["education"]
    kept_jobs = _paired(
        [(_name(job["company"]), job["start_date"][:7], "") for job in jobs],
        [((_name(r.company_name), r.employment_start[:7], ""), r) for r in records.jobs],
    )
    kept_education = _paired(
        [
            (_name(e["institution"]), e["start_date"][:4], _name(e["qualification"]))
            for e in education
        ],
        [
            ((_name(r.institution), str(r.starting_year or ""), _name(r.qualification)), r)
            for r in records.education
        ],
    )
    return records.model_copy(
        update={
            "jobs": [
                (kept or JobRecord()).model_copy(
                    update={"company_name": job["company"], "employment_start": job["start_date"]}
                )
                for job, kept in zip(jobs, kept_jobs, strict=True)
            ],
            "education": [
                (kept or EducationRecord()).model_copy(
                    update={
                        "qualification": entry["qualification"],
                        "institution": entry["institution"],
                        "starting_year": _starting_year(entry),
                    }
                )
                for entry, kept in zip(education, kept_education, strict=True)
            ],
        }
    )


def onto(details: CareerDetails, records: CareerRecords, doc: Doc) -> CareerDetails:
    """The profile's answers with those of the latest job and the highest study.
    What a record does not say leaves the profile's own answer."""
    said: Doc = {}
    beside = fitted(records, doc)
    jobs = doc["experience"]
    latest = jobs[summary_index(jobs)] if jobs else None
    if details.work_status == "EXPERIENCED":
        if records.experience_years is not None or records.experience_months is not None:
            said["experience_years"] = records.experience_years or 0
            said["experience_months"] = records.experience_months or 0
        if latest and not is_internship(latest):
            job = beside.jobs[next(i for i, each in enumerate(_jobs(doc)) if each is latest)]
            if job.annual_salary is not None:
                said |= _read(job, SALARY)
            if job.notice_period and latest["is_current"]:
                said["notice_period"] = job.notice_period
            if job.industry or job.taxonomy_others:
                said |= _read(job, TAXONOMY)
    if beside.education:
        study = beside.education[0]
        if study.highest_qualification or study.education_others:
            said |= _read(study, COURSE)
        if study.course_type:
            said["course_type"] = study.course_type
    return CareerDetails.model_validate(details.model_dump() | said) if said else details


def _read(source: Any, keys: tuple[str, ...]) -> Doc:
    return {key: getattr(source, key) for key in keys}


def stored(saved: Any, details: CareerDetails) -> CareerRecords:
    """What is kept, or for a profile from before this what its answers say.
    Its total experience may be a resume's, so that is counted again."""
    if saved:
        return CareerRecords.model_validate(saved)
    first = CareerRecords()
    if details.company_name:
        first.jobs = [JobRecord(**_read(details, tuple(JobRecord.model_fields)))]
    if details.highest_qualification or details.institution:
        answers = _read(details, ("institution", "starting_year", *COURSE, "course_type"))
        named = details.course or details.highest_qualification
        first.education = [EducationRecord(qualification=named, **answers)]
    return first


def with_studies(
    records: CareerRecords, doc: Doc, found: dict[int, CareerDetails]
) -> CareerRecords:
    """The courses of a resume just opened, as the lists name them. What an
    earlier resume left stays until they approve this one."""
    studies = fitted(records, doc).education
    for i, details in found.items():
        studies[i] = studies[i].model_copy(update=_read(details, COURSE))
    left = [study for study in records.education if study not in studies]
    return records.model_copy(update={"education": [*studies, *left][:20]})


def follow(records: CareerRecords, details: CareerDetails) -> CareerRecords:
    """A change on the profile is a change to the job or the study it is about,
    so the next resume they approve does not bring the older answer back."""
    after = records.model_copy(deep=True)
    if records.experience_years is not None and details.work_status == "EXPERIENCED":
        after.experience_years = details.experience_years
        after.experience_months = details.experience_months
    for i, job in enumerate(after.jobs):
        if details.company_name and _name(job.company_name) == _name(details.company_name):
            answers = _read(details, (*SALARY, "notice_period", *TAXONOMY))
            after.jobs[i] = job.model_copy(update=answers)
            break
    if after.education and details.highest_qualification:
        answers = _read(details, (*COURSE, "course_type"))
        after.education[0] = after.education[0].model_copy(update=answers)
    return after
