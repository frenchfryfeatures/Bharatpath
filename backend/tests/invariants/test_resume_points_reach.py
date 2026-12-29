"""The three points on a resume are for the person who wrote it.

An employer, a college or our own staff reading "add numbers to this job"
would be reading a judgement of the candidate. So the points are in no answer
any of them can get, whichever module defines it.
"""

from collections.abc import Iterator
from typing import Any

from app.main import create_app
from app.modules.resume.points import ResumePoint
from app.modules.resume.service import shared_fields
from app.modules.resume.structuring import STORED_KEY, StructuredResume, structured_view

OTHERS = ("/employer", "/college", "/admin")
#: What our own team reads of every job and study (the user, 2026-12-29), and
#: the one page it is on. An employer and a college have no such page.
FOR_STAFF = {"CareerRecords", "JobRecord", "EducationRecord"}
STAFF_PAGE = "/api/v1/admin/candidates/{user_id}/onboarding"
PRIVATE_MODELS = {
    ResumePoint.__name__,
    *FOR_STAFF,
    "CareerLists",
    "CareerListsResponse",
    "CareerListsSaved",
}
#: What a student answers about each job and study beside their resume.
PRIVATE_ANSWERS = {
    "annual_salary",
    "notice_period",
    "course_type",
    "industry",
    "department",
    "role_category",
    "job_role",
}
#: The same words said of something else, and the one place staff read the
#: student's answers. Another model with one of them is added here on purpose.
ALLOWED = {
    "CareerDetails",
    # An employer's own industry.
    "OrganisationResponse",
    "EmployerTableRow",
    "EmployerDrilldown",
    # What a job asks for.
    "Basics",
    "Requirements",
    # Totals that name nobody.
    "PeopleProfile",
    "PeopleWants",
    # A company listing's department.
    "ImportedJob",
    "AdminJobDetail",
}
POINT = {"section": "skills", "entry": None, "advice": "Group your skills by kind."}


def _reachable(node: Any, schemas: dict[str, Any], seen: set[str]) -> Iterator[tuple[str, Any]]:
    if isinstance(node, dict):
        ref = node.get("$ref")
        if isinstance(ref, str):
            name = ref.rsplit("/", 1)[-1]
            if name not in seen:
                seen.add(name)
                yield name, schemas[name]
                yield from _reachable(schemas[name], schemas, seen)
        for value in node.values():
            yield from _reachable(value, schemas, seen)
    elif isinstance(node, list):
        for value in node:
            yield from _reachable(value, schemas, seen)


def test_no_employer_college_or_staff_answer_can_hold_a_point() -> None:
    spec = create_app().openapi()
    schemas = spec["components"]["schemas"]
    checked = 0
    staff_read: set[str] = set()
    for path, operations in spec["paths"].items():
        if not any(f"{part}/" in f"{path}/" for part in OTHERS):
            continue
        for operation in operations.values():
            responses = operation.get("responses", {})
            for found, schema in _reachable(responses, schemas, set()):
                name = found.removesuffix("-Output")
                checked += 1
                if path == STAFF_PAGE and name in FOR_STAFF:
                    staff_read.add(name)
                    continue
                fields = set(schema.get("properties", {}))
                # Nor what they earned at each job, which no resume says.
                assert name not in PRIVATE_MODELS, path
                assert name in ALLOWED or not fields & PRIVATE_ANSWERS, (path, name)
                assert not fields & {"advice", "points_current"}, (path, name)
    assert checked > 100, "the walk found too little to mean anything"
    assert staff_read == FOR_STAFF, "the page moved: take the exception with it"


def test_the_shared_document_leaves_the_points_behind() -> None:
    stored = {"status": "READY", "data": StructuredResume().model_dump(), "points": [POINT]}
    view, status = structured_view({"raw_text": "CV", STORED_KEY: stored})
    assert status == "READY" and view is not None
    assert "Group your skills" not in view.model_dump_json()
    assert "Group your skills" not in str(shared_fields({"skills": ["SQL"], STORED_KEY: stored}))
