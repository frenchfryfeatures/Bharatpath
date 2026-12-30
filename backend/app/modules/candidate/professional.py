"""Shared career facts and the projections used by the profile and builder."""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable, Sequence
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

#: What the profile's own screen edits, one entry at a time.
LISTS = ("experience", "projects", "education")

#: Where, since when, and which one: another course at the same college is
#: another study.
Name = tuple[str, str, str]
_NAMED = {
    "experience": ("company", "start_date", 7, "job_title"),
    "education": ("institution", "start_date", 4, "qualification"),
    "certifications": ("name", "issuer", None, ""),
}


def folded(value: Any) -> str:
    return str(value or "").strip().casefold()


def _name(section: str, row: Doc) -> Name:
    about, second, length, third = _NAMED.get(section, (IDENTITY[section][0], "", None, ""))
    return folded(row[about]), folded(row.get(second))[:length], folded(row.get(third))


#: The surest match first. Without a company two entries are the same one only
#: when everything else is.
_SAME_ENTRY: tuple[Callable[[Name, Name], bool], ...] = (
    lambda a, b: a == b,
    lambda a, b: bool(a[0]) and a[:2] == b[:2],
    lambda a, b: bool(a[0]) and (a[0], a[2]) == (b[0], b[2]),
    # A company or a college spelled better than before.
    lambda a, b: bool(a[1] and a[2]) and a[1:] == b[1:],
)


def paired[T](
    entries: list[Name],
    left: list[tuple[Name, T]],
    rules: tuple[Callable[[Name, Name], bool], ...] = _SAME_ENTRY,
) -> list[T | None]:
    """What belongs to each entry, the surest match first. Never used twice."""
    found: list[T | None] = [None] * len(entries)
    left = list(left)
    for same in rules:
        for i, entry in enumerate(entries):
            match = next((r for r in left if found[i] is None and same(entry, r[0])), None)
            if match:
                found[i] = match[1]
                left.remove(match)
    return found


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
        elif key in IDENTITY:
            entries = _rebased(key, old[key], new[key], draft[key])
            if entries is None:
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


def _rebased(section: str, old: list[Doc], new: list[Doc], draft: list[Doc]) -> list[Doc] | None:
    """Each entry merged with itself, wherever it stands: the order just saved,
    then what only the draft holds. None when both sides changed one entry."""

    def was(rows: list[Doc]) -> list[int | None]:
        known = [(_name(section, row), i) for i, row in enumerate(old)]
        return paired([_name(section, row) for row in rows], known)

    saved, private = was(new), was(draft)
    mine = {i: row for i, row in zip(private, draft, strict=True) if i is not None}
    if any(i not in saved and row != old[i] for i, row in mine.items()):
        return None  # The save took out what the draft changed.
    result: list[Doc] = []
    for i, row in zip(saved, new, strict=True):
        if i is None:
            result.append(row)
        elif i in mine:
            merged = merge_entry(old[i], row, mine[i])
            if merged is None:
                return None
            result.append(merged)
        elif row != old[i]:
            return None  # The draft took out what the save changed.
    return combine(
        section, result, [row for i, row in zip(private, draft, strict=True) if i is None]
    )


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


def jobs_named(details: CareerDetails, jobs: list[Doc]) -> list[int]:
    """The jobs the profile's single answers can be about, the latest first. At
    one company the starting month says which, then the title, then whether
    they work there now. More than one: nothing says which."""
    company, title = folded(details.company_name), folded(details.job_title)
    since = details.employment_start
    same = [i for i in work_order(jobs) if company and folded(jobs[i]["company"]) == company]
    says: tuple[Callable[[Doc], bool], ...] = (
        lambda job: bool(since) and job["start_date"][:7] == since,
        lambda job: bool(title) and folded(job["job_title"]) == title,
        lambda job: details.currently_employed == "YES" and job["is_current"],
    )
    for said in says:
        same = [i for i in same if said(jobs[i])] or same
    return same


def job_named(details: CareerDetails, jobs: list[Doc]) -> int | None:
    """The one the student's own screens show them beside: the latest, when
    nothing says which. They can see it and put it right."""
    return next(iter(jobs_named(details, jobs)), None)


def study_named(details: CareerDetails, education: list[Doc], levels: Sequence[str]) -> int | None:
    """Which of these studies the profile's single answers are about. They
    name a course as our lists do and a resume in its own words, so its level
    and its first year say it too."""
    where = folded(details.institution)
    courses = {folded(details.course), folded(details.highest_qualification)} - {""}
    since, level = str(details.starting_year or ""), folded(details.highest_qualification)

    def rules(i: int) -> tuple[bool, ...]:
        entry = education[i]
        here, what = folded(entry["institution"]), folded(entry["qualification"])
        course = what in courses
        ranked = bool(level) and i < len(levels) and folded(levels[i]) == level
        then = bool(since) and entry["start_date"][:4] == since
        there = bool(where) and here == where
        unsaid = not (where and here)
        return (
            there and course,
            there and ranked,
            there and then,
            there and not (what and courses),
            (then or unsaid) and (course or ranked),
        )

    fits = [rules(i) for i in range(len(education))]
    for rule in range(5):
        for i, fit in enumerate(fits):
            if fit[rule]:
                return i
    return None


_JOB_FIELDS = {
    "company_name": "company",
    "job_title": "job_title",
    "employment_start": "start_date",
    "employment_end": "end_date",
    "currently_employed": "is_current",
}
_STUDY_FIELDS = {
    "institution": "institution",
    "course": "qualification",
    "specialization": "field_of_study",
    "starting_year": "start_date",
    "passing_year": "end_date",
}


def _shown_job(details: CareerDetails, rows: list[Doc]) -> int | None:
    """The entry the old form edits. A placement only where it is the one
    shown: a job typed beside placements is a job of its own."""
    named = job_named(details, rows)
    if named is None and _worked(rows):
        return summary_index(rows)
    return named


def _patched(item: Doc, before: CareerDetails, after: CareerDetails, fields: dict[str, str]) -> Doc:
    result = dict(item)
    for field, key in fields.items():
        value = getattr(after, field)
        if getattr(before, field) == value:
            continue
        if field == "currently_employed":
            value = value == "YES"
        elif field.endswith("_year"):
            value = str(value or "")
        result[key] = value
    return result


def apply_profile(
    doc: Doc, before: CareerDetails, after: CareerDetails, levels: Sequence[str] = ()
) -> Doc:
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
    jobs = result["experience"]
    at = _shown_job(before, jobs)
    if at is not None:
        stopped = before.work_status != "FRESHER" and after.work_status == "FRESHER"
        # A status change never deletes past work.
        jobs[at] = (
            {**jobs[at], "is_current": False}
            if stopped
            else _patched(jobs[at], before, after, _JOB_FIELDS)
        )
    elif (after.company_name or after.job_title) and any(
        getattr(before, field) != getattr(after, field) for field in _JOB_FIELDS
    ):
        jobs.append(_patched({}, CareerDetails(), after, _JOB_FIELDS))
    studies = result["education"]
    shown = study_named(before, studies, levels)
    if shown is None:
        shown = next(iter(study_order(studies, list(levels))), None)
    study = _patched(studies[shown] if shown is not None else {}, before, after, _STUDY_FIELDS)
    if not after.course and (
        before.highest_qualification != after.highest_qualification or before.course != after.course
    ):
        study["qualification"] = after.highest_qualification
    if shown is not None:
        studies[shown] = study
    elif any(study.values()):
        studies.append(study)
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


JOB_ANSWERS = (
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
        return emptied(details, ("work_status", *JOB_ANSWERS))
    if jobs and earlier:
        now, before = jobs[summary_index(jobs)], earlier[summary_index(earlier)]
        if now["company"].strip().casefold() == before["company"].strip().casefold():
            return details
    return emptied(details, JOB_ANSWERS)


def without_resume(details: CareerDetails) -> CareerDetails:
    """What is left when a resume we read gives way to one we could not: the
    answers no resume holds. Whether they work now is theirs to change."""
    return emptied(
        details,
        (
            "current_city",
            "headline",
            "key_skills",
            *(key for key in JOB_ANSWERS if key != "currently_employed"),
            "institution",
            "starting_year",
            "passing_year",
            *_COURSE_ANSWERS,
        ),
    )


def about_the_job(details: CareerDetails, job: Doc) -> CareerDetails:
    """Every answer from this job, and none left of the one before it."""
    answers = _job_answers(job)
    return _held(details.model_dump() | answers, answers)


def about_the_study(details: CareerDetails, entry: Doc) -> CareerDetails:
    """The same for a study. Its course is still to be found in the lists."""
    answers = _college_answers(entry)
    course = {
        "highest_qualification": entry["qualification"],
        "specialization": entry["field_of_study"],
    }
    emptied_ = emptied(details, (*_COURSE_ANSWERS, "course_type"))
    return _held(emptied_.model_dump() | answers | course, answers)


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
