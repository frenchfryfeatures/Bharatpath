"""Shared career facts and the projections used by the profile and builder."""

from __future__ import annotations

import re
from contextlib import suppress
from copy import deepcopy
from datetime import date
from typing import Any

from app.core.errors import ValidationError
from app.modules.candidate.career import CareerDetails
from app.modules.candidate.domain import internship_label, normalise_city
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


def summary_index(jobs: list[Doc]) -> int:
    indices = _work_indices(jobs)
    return next((i for i in indices if jobs[i]["is_current"]), indices[0] if indices else 0)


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


def project(details: CareerDetails, old: Doc, doc: Doc) -> CareerDetails:
    data = details.model_dump()
    changed = changes(old, doc)
    if "headline" in changed:
        data["headline"] = doc["headline"]
    if "location" in changed:
        city = doc["location"].split(",")[0].strip()
        # Do not publish a street address as a city on a masked search card.
        with suppress(ValueError):
            data["current_city"] = normalise_city(city) if city else ""
    if "skills" in changed:
        data["key_skills"] = list(dict.fromkeys(s.strip() for s in doc["skills"] if s.strip()))
    if "experience" in changed:
        jobs = doc["experience"]
        # An internship alone is not work experience: it would demand a salary
        # and shut a graduate out of "freshers only" jobs. Someone who says
        # they are experienced is believed.
        if jobs and (
            details.work_status == "EXPERIENCED" or not all(is_internship(job) for job in jobs)
        ):
            job = jobs[summary_index(jobs)]
            data.update(
                work_status="EXPERIENCED",
                currently_employed="YES" if job["is_current"] else "NO",
                company_name=job["company"],
                job_title=job["job_title"],
                employment_start=month(job["start_date"]),
                employment_end=month(job["end_date"]),
            )
            total = duration(jobs)
            if total is not None:
                data["experience_years"], data["experience_months"] = divmod(total, 12)
        else:
            data.update(work_status="FRESHER", experience_years=0, experience_months=0)
    if "education" in changed:
        edu = (doc["education"] or [{}])[0]
        previous = (old["education"] or [{}])[0]
        data.update(
            institution=edu.get("institution", ""),
            starting_year=year(edu.get("start_date", "")),
            passing_year=year(edu.get("end_date", "")),
        )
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
    try:
        return CareerDetails.model_validate(data)
    except ValueError as exc:
        raise ValidationError(
            code="profile_sync_invalid",
            title="Check the dates and skills before saving these profile changes.",
        ) from exc
