"""Shared career facts and the projections used by the profile and builder."""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable
from contextlib import suppress
from copy import deepcopy
from datetime import date, datetime
from typing import Any

from pydantic import ValidationError as InvalidDetails

from app.core.errors import ValidationError
from app.core.pagination import IST
from app.modules.candidate.career import CareerDetails, without_refused_dates
from app.modules.candidate.domain import internship_label, normalise_city
from app.modules.education_taxonomy.domain import level_rank
from app.modules.resume.structuring import StructuredResume

Doc = dict[str, Any]
IDENTITY = {
    "experience": ("company", "start_date"),
    "education": ("institution", "qualification"),
    "projects": ("name",),
    "certifications": ("name", "issuer"),
    "languages": ("name",),
    "other_sections": ("heading",),
    "others": ("label",),
}


def checked(data: Doc) -> Doc:
    try:
        return StructuredResume.model_validate(data).model_dump(mode="json")
    except ValueError as exc:
        raise ValidationError(
            code="profile_merge_limit",
            title="There are too many entries to merge. Review your resume and try again.",
        ) from exc


def identity(section: str, item: Any) -> tuple[str, ...]:
    if isinstance(item, str):
        return (item.strip().casefold(),)
    return tuple(str(item.get(k, "")).strip().casefold() for k in IDENTITY[section])


def combine(section: str, incoming: list[Any], prior: list[Any]) -> list[Any]:
    """New entries first, retaining absent entries and missing fields."""
    result: list[Any] = []
    positions: dict[tuple[str, ...], int] = {}
    for item in [*incoming, *prior]:
        key = identity(section, item)
        if not any(key) and item in result:
            continue
        if not any(key) or key not in positions:
            positions[key] = len(result)
            result.append(deepcopy(item))
        elif isinstance(item, dict):
            current = result[positions[key]]
            for field, value in item.items():
                if isinstance(value, list):
                    current[field] = combine(field, current.get(field, []), value)
                elif field != "is_current" and not current.get(field):
                    current[field] = value
            if current.get("is_current"):
                current["end_date"] = ""
    return result


def import_document(base: Doc, incoming: Doc) -> Doc:
    result = deepcopy(base)
    for field, value in incoming.items():
        if field == "full_name" or not value:
            continue
        if field == "contacts":
            for key, contact in value.items():
                if key not in ("phone", "email") and contact:
                    result[field][key] = (
                        combine(key, contact, base[field][key])
                        if isinstance(contact, list)
                        else contact
                    )
        elif isinstance(value, list):
            result[field] = combine(field, value, base[field])
        else:
            result[field] = value
    return checked(result)


def changes(old: Doc, new: Doc) -> dict[str, Any]:
    return {
        key: {"before": old[key], "after": value} for key, value in new.items() if old[key] != value
    }


def merge_entry(old: Doc, new: Doc, draft: Doc) -> Doc | None:
    merged = deepcopy(draft)
    for key in changes(old, new):
        if draft[key] != old[key] and draft[key] != new[key]:
            return None
        merged[key] = new[key]
    return merged


def rebase(old: Doc, new: Doc, draft: Doc) -> tuple[Doc, list[str]]:
    """Carry unrelated private edits across a published profile change."""
    result = deepcopy(draft)
    conflicts = []
    for key in changes(old, new):
        if draft[key] == old[key] or draft[key] == new[key]:
            result[key] = new[key]
        elif isinstance(new[key], dict):
            merged = merge_entry(old[key], new[key], draft[key])
            if merged is None:
                conflicts.append(key)
            else:
                result[key] = merged
        elif key in IDENTITY and len(new[key]) == len(old[key]) == len(draft[key]):
            entries = [
                merge_entry(a, b, c) for a, b, c in zip(old[key], new[key], draft[key], strict=True)
            ]
            if None in entries:
                conflicts.append(key)
            else:
                result[key] = entries
        elif key == "skills":
            base, mine, theirs = map(set, (old[key], draft[key], new[key]))
            result[key] = list(
                dict.fromkeys(
                    [x for x in draft[key] if x not in base - theirs]
                    + [x for x in new[key] if x not in base - mine]
                )
            )
        elif isinstance(new[key], list) and draft[key][: len(old[key])] == old[key]:
            result[key] = combine(key, new[key], draft[key][len(old[key]) :])
        elif isinstance(new[key], list) and new[key][: len(old[key])] == old[key]:
            result[key] = combine(key, draft[key], new[key][len(old[key]) :])
        else:
            conflicts.append(key)
    return checked(result), conflicts


def is_internship(job: Doc) -> bool:
    return internship_label(job["job_title"]) or internship_label(job["employment_type"])


def _work_indices(jobs: list[Doc]) -> list[int]:
    """Keep original positions for edits, falling back to placements when there are no jobs."""
    return [i for i, job in enumerate(jobs) if not is_internship(job)] or list(range(len(jobs)))


def work_order(jobs: list[Doc]) -> list[int]:
    """Jobs, then internships. In each the current one, then the latest to
    start. One with no start follows, where the student put it."""
    latest = sorted(range(len(jobs)), key=lambda i: jobs[i]["start_date"], reverse=True)
    return sorted(
        sorted(latest, key=lambda i: 0 if jobs[i]["start_date"] else i + 1),
        key=lambda i: (is_internship(jobs[i]), not jobs[i]["is_current"]),
    )


def study_order(education: list[Doc], levels: list[str]) -> list[int]:
    """The highest study first, and of two at one level the later. While one
    level is unknown (`study_levels`) the student's own order stays."""
    given = list(range(len(education)))
    ranks = [level_rank(level) for level in levels]
    if len(ranks) != len(given) or None in ranks:
        return given
    return sorted(
        given,
        key=lambda i: (ranks[i], year(education[i]["end_date"]) or 0),
        reverse=True,
    )


def in_order(doc: Doc, levels: list[str]) -> Doc:
    """The document as it is read and printed. The one stored keeps the order
    it was typed in, so a point keeps its job and a draft equals its resume."""
    jobs, education = doc["experience"], doc["education"]
    return {
        **doc,
        "experience": [jobs[i] for i in work_order(jobs)],
        "education": [education[i] for i in study_order(education, levels)],
    }


def summary_index(jobs: list[Doc]) -> int:
    """The job the profile's single answers are about."""
    return next(iter(work_order(jobs)), 0)


def apply_profile(doc: Doc, before: CareerDetails, after: CareerDetails) -> Doc:
    """Patch only changed summary fields. Do not replace the rest of a role."""
    result = deepcopy(doc)
    for field, key in [
        ("current_city", "location"),
        ("headline", "headline"),
        ("key_skills", "skills"),
    ]:
        if getattr(before, field) != getattr(after, field):
            result[key] = getattr(after, field)
    if before.phone != after.phone:
        from app.modules.resume_builder.domain import indian_mobile

        result["contacts"]["phone"] = indian_mobile(after.phone)
    for section, fields in {
        "experience": {
            "company_name": "company",
            "job_title": "job_title",
            "employment_start": "start_date",
            "employment_end": "end_date",
            "currently_employed": "is_current",
        },
        "education": {
            "institution": "institution",
            "course": "qualification",
            "specialization": "field_of_study",
            "starting_year": "start_date",
            "passing_year": "end_date",
        },
    }.items():
        rows = result[section]
        index = summary_index(rows) if section == "experience" else 0
        item = rows[index] if rows else {}
        for field, key in fields.items():
            if getattr(before, field) == getattr(after, field):
                continue
            value = getattr(after, field)
            if field == "currently_employed":
                value = value == "YES"
            elif field.endswith("_year"):
                value = str(value or "")
            item[key] = value
        if (
            section == "education"
            and not after.course
            and (
                before.highest_qualification != after.highest_qualification
                or before.course != after.course
            )
        ):
            item["qualification"] = after.highest_qualification
        if not rows and any(item.values()):
            rows.append(item)
        elif (
            rows
            and section == "experience"
            and before.work_status != "FRESHER"
            and after.work_status == "FRESHER"
        ):
            # A status change never deletes past work.
            rows[index] = {**doc[section][index], "is_current": False}
    return checked(result)


def month(value: str) -> str:
    return value[:7] if re.match(r"^(19|20)\d\d-(0[1-9]|1[0-2])", value) else ""


def year(value: str) -> int | None:
    return int(value[:4]) if value[:4].isdigit() and 1950 <= int(value[:4]) <= 2100 else None


def duration(jobs: list[Doc]) -> int | None:
    """Count overlapping months only once. Incomplete dates cannot imply a total."""
    covered: set[int] = set()
    today = date.today().isoformat()
    for i in _work_indices(jobs):
        job = jobs[i]
        start = month(job["start_date"])
        end = month(today if job["is_current"] else job["end_date"])
        if not start or not end or start > end:
            return None
        covered.update(
            range(int(start[:4]) * 12 + int(start[5:]), int(end[:4]) * 12 + int(end[5:]) + 1)
        )
    return len(covered) if len(covered) < 732 else None


def _said(entry: Doc, earlier: Doc | None, about: str, read: Callable[[Doc], Doc]) -> Doc:
    """The answers this job or college gives. For the same one as before, only
    those that changed: the rest may be the person's own, typed where the
    resume was silent."""
    answers = read(entry)
    if earlier is None or (
        entry.get(about, "").strip().casefold() != earlier.get(about, "").strip().casefold()
    ):
        return answers
    before = read(earlier)
    return {key: value for key, value in answers.items() if value != before[key]}


def _job_answers(job: Doc) -> Doc:
    return {
        "currently_employed": "YES" if job["is_current"] else "NO",
        "company_name": job["company"],
        "job_title": job["job_title"],
        "employment_start": month(job["start_date"]),
        "employment_end": month(job["end_date"]),
    }


def _college_answers(education: Doc) -> Doc:
    return {
        "institution": education.get("institution", ""),
        "starting_year": year(education.get("start_date", "")),
        "passing_year": year(education.get("end_date", "")),
    }


def _worked(jobs: list[Doc]) -> bool:
    return any(not is_internship(job) for job in jobs)


def project(details: CareerDetails, old: Doc, doc: Doc) -> CareerDetails:
    data = details.model_dump()
    changed = changes(old, doc)
    said: Doc = {}
    if "headline" in changed:
        data["headline"] = doc["headline"]
    if "location" in changed:
        city = doc["location"].split(",")[0].strip()
        # Do not publish a street address as a city on a masked search card.
        with suppress(ValueError):
            data["current_city"] = normalise_city(city) if city else ""
    if "skills" in changed:
        # What a profile can hold. The resume itself keeps every skill.
        skills = dict.fromkeys(s.strip() for s in doc["skills"] if 0 < len(s.strip()) <= 80)
        data["key_skills"] = list(skills)[:100]
    if "experience" in changed:
        jobs, earlier = doc["experience"], old["experience"]
        # An internship alone is not work experience: it would demand a salary
        # and shut a graduate out of "freshers only" jobs. Someone who says
        # they are experienced is believed.
        if jobs and (details.work_status == "EXPERIENCED" or _worked(jobs)):
            known = details.work_status == "EXPERIENCED" and earlier
            said |= _said(
                jobs[summary_index(jobs)],
                earlier[summary_index(earlier)] if known else None,
                "company",
                _job_answers,
            )
            data["work_status"] = "EXPERIENCED"
            total = duration(jobs)
            if total is not None:
                data["experience_years"], data["experience_months"] = divmod(total, 12)
        else:
            data.update(work_status="FRESHER", experience_years=0, experience_months=0)
    if "education" in changed:
        edu = (doc["education"] or [{}])[0]
        previous = (old["education"] or [{}])[0]
        said |= _said(edu, previous if old["education"] else None, "institution", _college_answers)
        if any(edu.get(k) != previous.get(k) for k in ("qualification", "field_of_study")):
            data.update(
                highest_qualification=edu.get("qualification", ""),
                course="",
                specialization=edu.get("field_of_study", ""),
                highest_qualification_id=None,
                course_id=None,
                specialization_id=None,
                education_others={},
            )
    return _held(data | said, said)


_SECTION_DATES = (("employment_start", "employment_end"), ("starting_year", "passing_year"))


def _held(data: Doc, said: Iterable[str]) -> CareerDetails:
    """The answers a profile can hold. A resume may say more than that, or end
    before it starts: what does not fit is left empty for the person to fill,
    never refused, because the resume is the only way to Payment.

    `said` names the answers just read from the resume."""
    empty = CareerDetails().model_dump()
    for start, end in _SECTION_DATES:
        if data[start] and data[end] and data[end] < data[start]:
            data[end] = empty[end]
    try:
        details = CareerDetails.model_validate(data)
    except InvalidDetails as refused:
        too_much = {str(error["loc"][0]) for error in refused.errors() if error["loc"]}
        try:
            details = CareerDetails.model_validate(
                {key: empty[key] if key in too_much else value for key, value in data.items()}
            )
        except InvalidDetails as exc:
            raise ValidationError(
                code="profile_sync_invalid",
                title="Check the dates and skills before saving these profile changes.",
            ) from exc
    allowed = without_refused_dates(details, datetime.now(IST).date())
    # Dates nobody touched were accepted when they were saved.
    dates = [key for pair in _SECTION_DATES if not set(pair).isdisjoint(said) for key in pair]
    return details.model_copy(update={key: getattr(allowed, key) for key in dates})


_JOB_ANSWERS = (
    "currently_employed",
    "company_name",
    "job_title",
    "employment_start",
    "employment_end",
    "experience_years",
    "experience_months",
)
_COURSE_ANSWERS = (
    "highest_qualification",
    "highest_qualification_id",
    "course",
    "course_id",
    "specialization",
    "specialization_id",
    "education_others",
)


def emptied(details: CareerDetails, keys: Iterable[str]) -> CareerDetails:
    empty = CareerDetails()
    return details.model_copy(update={key: getattr(empty, key) for key in keys})


def without_earlier_job(
    details: CareerDetails, old: Doc, doc: Doc, *, from_resume: bool
) -> CareerDetails:
    """Before an approved resume with another job is read into the profile, so
    that nothing the earlier one said about work is left beside it.

    `from_resume`: the earlier facts came from a resume. Then its job is also
    why they count as working, which a resume with only a placement ends."""
    jobs, earlier = doc["experience"], old["experience"]
    if earlier == jobs:
        return details
    if from_resume and _worked(earlier) and not _worked(jobs):
        return emptied(details, ("work_status", *_JOB_ANSWERS))
    if jobs and earlier:
        now, before = jobs[summary_index(jobs)], earlier[summary_index(earlier)]
        if now["company"].strip().casefold() == before["company"].strip().casefold():
            return details
    return emptied(details, _JOB_ANSWERS)


def without_resume(details: CareerDetails) -> CareerDetails:
    """What is left when a resume we read gives way to one we could not: the
    answers no resume holds. Whether they work now is theirs to change."""
    return emptied(
        details,
        (
            "current_city",
            "headline",
            "key_skills",
            *(key for key in _JOB_ANSWERS if key != "currently_employed"),
            "institution",
            "starting_year",
            "passing_year",
            *_COURSE_ANSWERS,
        ),
    )


def asking_notice(before: CareerDetails, after: CareerDetails) -> CareerDetails:
    """Not working is saved as "can join immediately". Nobody said that about
    the job this has just given them, so it is asked."""
    started = after.currently_employed == "YES" != before.currently_employed
    if started and after.notice_period == "IMMEDIATE":
        return emptied(after, ("notice_period",))
    return after


def with_typed_answers(before: CareerDetails, after: CareerDetails, doc: Doc) -> CareerDetails:
    """What the student had typed about the same job or college stays wherever
    the approved resume says nothing."""

    def same(key: str) -> bool:
        old, new = getattr(before, key), getattr(after, key)
        return bool(old) and old.strip().casefold() == new.strip().casefold()

    keep: list[str] = []
    if doc["experience"] and after.work_status == "EXPERIENCED" and same("company_name"):
        job = doc["experience"][summary_index(doc["experience"])]
        keep += [key for key in ("job_title", "employment_start") if not getattr(after, key)]
        if not job["is_current"] and not month(job["end_date"]):
            keep += ["currently_employed", "employment_end", "notice_period"]
        if duration(doc["experience"]) is None:
            keep += ["experience_years", "experience_months"]
    if doc["education"] and same("institution"):
        keep += [key for key in ("starting_year", "passing_year") if not getattr(after, key)]
        if not after.highest_qualification:
            keep += _COURSE_ANSWERS
        elif same("highest_qualification") and (not after.course or same("course")):
            keep += ["course", "course_id"]
            if not after.specialization:
                keep += ["specialization", "specialization_id"]
    data = after.model_dump() | {key: getattr(before, key) for key in keep}
    return _held(data, [key for pair in _SECTION_DATES for key in pair])
