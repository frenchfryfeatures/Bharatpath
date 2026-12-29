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
from collections import Counter
from collections.abc import Callable
from typing import Annotated, Any, Literal

from pydantic import Field

from app.core.schemas import ApiSchema
from app.modules.candidate.career import CareerDetails, NoticePeriod, Text
from app.modules.candidate.professional import (
    Name,
    folded,
    is_internship,
    job_named,
    jobs_named,
    paired,
    study_named,
    study_order,
    summary_index,
)

Doc = dict[str, Any]
Other = Annotated[str, Field(max_length=160)]


class JobRecord(ApiSchema):
    company_name: Text = ""
    #: Tells two jobs apart that began together at one company. A record from
    #: before 2026-12-29 and an app send none, and the order says it then.
    job_title: Text = ""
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

_SAME: tuple[Callable[[Name, Name], bool], ...] = (
    lambda a, b: a == b,
    lambda a, b: bool(a[0]) and (a[0], a[2]) == (b[0], b[2]),
    # A company or a college spelled better than before.
    lambda a, b: bool(a[1]) and a[1:] == b[1:],
)
#: A job's title may be corrected, so it only settles which of two is meant.
_SAME_JOB: tuple[Callable[[Name, Name], bool], ...] = (
    lambda a, b: a == b,
    lambda a, b: a[:2] == b[:2],
    lambda a, b: bool(a[0]) and bool(a[2]) and (a[0], a[2]) == (b[0], b[2]),
    lambda a, b: bool(a[0]) and a[0] == b[0],
    lambda a, b: bool(a[1]) and a[1] == b[1],
)
#: Those that say which of two jobs at one company is meant.
_SURE_JOB = _SAME_JOB[:3]


def _job_name(job: Doc) -> Name:
    return folded(job["company"]), job["start_date"][:7], folded(job["job_title"])


def _study_name(entry: Doc) -> Name:
    return folded(entry["institution"]), entry["start_date"][:4], folded(entry["qualification"])


def _jobs(doc: Doc) -> list[Doc]:
    return [job for job in doc["experience"] if not is_internship(job)]


def _starting_year(entry: Doc) -> int | None:
    year = entry["start_date"][:4]
    return int(year) if year.isdigit() and 1950 <= int(year) <= 2100 else None


def as_job(record: JobRecord) -> Doc:
    return {
        "company": record.company_name,
        "job_title": record.job_title,
        "start_date": record.employment_start,
        # A record is never an internship's, and does not say that it ended.
        "employment_type": "",
        "is_current": False,
    }


def as_study(record: EducationRecord) -> Doc:
    return {
        "institution": record.institution,
        "start_date": str(record.starting_year or ""),
        "qualification": record.qualification,
    }


def _jobs_fitted(names: list[Name], said: list[tuple[Name, JobRecord]]) -> list[JobRecord | None]:
    """The record of each job. A company alone names a job only when one job
    and one record there are left: a salary is never put beside a guess."""
    found = paired(names, said, _SURE_JOB)
    used = {id(record) for record in found if record}
    left = [each for each in said if id(each[1]) not in used]
    open_at = Counter(name[0] for name, record in zip(names, found, strict=True) if not record)
    waiting = Counter(name[0] for name, _ in left)
    here = {name[0] for name in names}

    def only_one(a: Name, b: Name) -> bool:
        return bool(a[0]) and a[0] == b[0] and open_at[a[0]] == waiting[a[0]] == 1

    def renamed(a: Name, b: Name) -> bool:
        return b[0] not in here and _SAME_JOB[-1](a, b)

    rest = [i for i, record in enumerate(found) if not record]
    matched = paired([names[i] for i in rest], left, (only_one, renamed))
    for i, record in zip(rest, matched, strict=True):
        found[i] = record
    return found


def fitted(records: CareerRecords, doc: Doc) -> CareerRecords:
    """One record for each entry of this document, in its order."""
    jobs, education = _jobs(doc), doc["education"]
    kept_jobs = _jobs_fitted(
        [_job_name(job) for job in jobs], [(_job_name(as_job(r)), r) for r in records.jobs]
    )
    kept_education = paired(
        [_study_name(entry) for entry in education],
        [(_study_name(as_study(r)), r) for r in records.education],
        _SAME,
    )
    return records.model_copy(
        update={
            "jobs": [
                (kept or JobRecord()).model_copy(
                    update={
                        "company_name": job["company"],
                        "job_title": job["job_title"],
                        "employment_start": job["start_date"],
                    }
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


def kept(said: CareerRecords, stored: CareerRecords, *docs: Doc) -> CareerRecords:
    """What was just said about the entries of the first document. An entry
    only the others hold keeps what is stored about it, so a job taken out of
    a draft has its salary for as long as the profile still has the job."""
    first, *others = docs
    result = fitted(said, first)
    jobs, education = list(result.jobs), list(result.education)
    seen = [_job_name(job) for job in _jobs(first)]
    studied = [_study_name(entry) for entry in first["education"]]
    for doc in others:
        beside = fitted(stored, doc)
        left = _unseen([_job_name(job) for job in _jobs(doc)], seen, _SAME_JOB[:-1])
        jobs += [beside.jobs[i] for i in left]
        left = _unseen([_study_name(entry) for entry in doc["education"]], studied, _SAME[:2])
        education += [beside.education[i] for i in left]
    return result.model_copy(update={"jobs": jobs[:40], "education": education[:20]})


def _unseen(
    names: list[Name], seen: list[Name], rules: tuple[Callable[[Name, Name], bool], ...]
) -> list[int]:
    """Which of these entries `seen` does not have, and now has. One that
    only shares a month may be another job, so it counts as another."""
    found = paired(names, [(name, True) for name in seen], rules)
    left = [i for i, match in enumerate(found) if match is None and any(names[i])]
    seen += [names[i] for i in left]
    return left


def job_added(before: list[Doc], after: list[Doc]) -> bool:
    """Whether `after` has a job that `before` had under no name or month."""
    names = [(_job_name(job), True) for job in before if not is_internship(job)]
    jobs = [_job_name(job) for job in after if not is_internship(job)]
    return None in paired(jobs, names, _SAME_JOB)


def onto(
    details: CareerDetails, records: CareerRecords, doc: Doc, *, whole: bool = False
) -> CareerDetails:
    """The profile's answers with those of the latest job and the highest study,
    which stand first in this document. What a record does not say leaves the
    profile's own answer, unless it is `whole`: then it was emptied."""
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
            if whole or job.annual_salary is not None:
                said |= _read(job, SALARY)
            if latest["is_current"] and (whole or job.notice_period):
                said["notice_period"] = job.notice_period
            if whole or job.industry or job.taxonomy_others:
                said |= _read(job, TAXONOMY)
    if beside.education:
        study = beside.education[0]
        if study.highest_qualification or study.education_others:
            said |= _read(study, COURSE)
        if whole or study.course_type:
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


def with_answers(
    records: CareerRecords, details: CareerDetails, doc: Doc, levels: list[str]
) -> CareerRecords:
    """One record for each entry, and in the one the profile's answers are
    about, those answers where it has none: an older profile kept them there
    and nowhere else."""
    study = study_named(details, doc["education"], levels)
    return _filled(fitted(records, doc), details, job_named(details, _jobs(doc)), study)


def for_staff(
    saved: Any, details: CareerDetails, doc: Doc, levels: list[str]
) -> tuple[CareerRecords, int | None, int | None]:
    """What each job and study of this resume holds, for our own team, and the
    job and the study the profile's single answers are about. Staff cannot put
    a wrong one right, so where nothing says which job, it is none of them."""
    kept = CareerRecords.model_validate(saved) if saved else CareerRecords()
    named = jobs_named(details, _jobs(doc))
    job = named[0] if len(named) == 1 else None
    study = study_named(details, doc["education"], levels)
    return _filled(fitted(kept, doc), details, job, study), job, study


def _filled(
    beside: CareerRecords, details: CareerDetails, job: int | None, study: int | None
) -> CareerRecords:
    result = beside.model_copy(deep=True)
    if job is not None:
        for keys in (SALARY, ("notice_period",), TAXONOMY):
            _fill(result.jobs, job, details, keys)
    if study is not None:
        for keys in (COURSE, ("course_type",)):
            _fill(result.education, study, details, keys)
    return result


def _changed(before: CareerDetails, details: CareerDetails, *groups: tuple[str, ...]) -> Doc:
    """The answers of each group that has a change in it: a salary goes with its
    currency, and a course with its level."""
    said: Doc = {}
    for keys in groups:
        if (answers := _read(details, keys)) != _read(before, keys):
            said |= answers
    return said


def _fill(rows: list[Any], at: int, details: CareerDetails, keys: tuple[str, ...]) -> None:
    empty = type(rows[at])()
    if all(getattr(rows[at], key) == getattr(empty, key) for key in keys):
        rows[at] = rows[at].model_copy(update=_read(details, keys))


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


def _job_followed(before: CareerDetails, jobs: list[JobRecord], doc: Doc | None) -> int | None:
    """The record of the job `professional.apply_profile` edits. Only the
    resume says which they hold now; with none yet, no month typed is the
    record without one."""
    held = [as_job(job) for job in jobs]
    if doc:
        now = [(_job_name(job), (job["is_current"],)) for job in _jobs(doc)]
        for job, found in zip(
            held, paired([_job_name(j) for j in held], now, _SURE_JOB), strict=True
        ):
            job["is_current"] = found is not None and found[0]
    named = jobs_named(before, held)
    if not doc and not before.employment_start:
        named = [i for i in named if not held[i]["start_date"]] or named
    return next(iter(named), None)


def follow(
    records: CareerRecords, before: CareerDetails, details: CareerDetails, doc: Doc | None = None
) -> CareerRecords:
    """A change on the profile is a change to the job or the study it is about,
    so the next resume they approve does not bring the older answer back. An
    answer they did not change leaves the record alone: it may hold a newer one,
    given in the resume builder. A record is renamed with its entry
    (`professional.apply_profile`). `doc`: the resume the profile holds."""
    after = records.model_copy(deep=True)
    if records.experience_years is not None and details.work_status == "EXPERIENCED":
        total = _changed(before, details, ("experience_years", "experience_months"))
        after = after.model_copy(update=total)
    at = _job_followed(before, after.jobs, doc)
    if at is not None and details.company_name:
        answers = _changed(
            before,
            details,
            ("company_name",),
            ("job_title",),
            ("employment_start",),
            SALARY,
            ("notice_period",),
            TAXONOMY,
        )
        after.jobs[at] = after.jobs[at].model_copy(update=answers)
    elif details.company_name and len(after.jobs) < 40:
        after.jobs.append(JobRecord(**_read(details, tuple(JobRecord.model_fields))))
    if after.education and details.highest_qualification:
        studies = [as_study(study) for study in after.education]
        levels = [study.highest_qualification for study in after.education]
        at = study_named(before, studies, levels)
        if at is None:
            at = study_order([{**study, "end_date": ""} for study in studies], levels)[0]
        answers = _changed(
            before, details, ("institution",), ("starting_year",), COURSE, ("course_type",)
        )
        if (before.course, before.highest_qualification) != (
            details.course,
            details.highest_qualification,
        ):
            answers["qualification"] = details.course or details.highest_qualification
        after.education[at] = after.education[at].model_copy(update=answers)
    return after
