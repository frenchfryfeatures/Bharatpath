"""Student onboarding decisions, independent of storage and the client."""

from typing import Literal

from app.modules.candidate.career import CareerDetails, form_fields, progress
from app.modules.candidate.schemas import MissingField

NextStep = Literal["HOME", "REVIEW", "RESUME", "PAYMENT"]


def next_step(
    *,
    joined: bool,
    new_upload: bool,
    quick_step: int | None,
    pending: bool,
    approved: bool,
    has_access: bool,
) -> NextStep:
    if joined:
        return "HOME"
    if new_upload:
        return "REVIEW"
    if quick_step:
        return "RESUME"
    if pending:
        return "REVIEW"
    if not approved:
        return "RESUME"
    return "HOME" if has_access else "PAYMENT"


# Which editor owns an answer. Requiredness always comes from the career form.
_DOCUMENT_FIELDS = {
    "full_name",
    "phone",
    "current_city",
    "company_name",
    "job_title",
    "employment_start",
    "employment_end",
    "currently_employed",
    "experience_years",
    "institution",
    "starting_year",
    "passing_year",
}


def checklist(details: CareerDetails, name: str | None) -> tuple[int, list[MissingField]]:
    percent, missing = progress(details, name)
    labels = {field["key"]: field["label"] for field in form_fields()}
    labels |= {"full_name": "Full name", "experience_years": "Total work experience"}
    if details.work_status == "EXPERIENCED" and details.currently_employed == "NO":
        labels |= {"company_name": "Previous Company", "job_title": "Previous Job Title"}
    return percent, [
        MissingField(
            key=key, label=labels[key], held_by="RESUME" if key in _DOCUMENT_FIELDS else "DETAILS"
        )
        for key in missing
    ]
