"""Three ways to improve a resume, shown to its owner and to nobody else.

Asked for in the same request that reads the resume into fields, and kept
beside that document. They are advice about writing: they never mention a
score, never reach one, and are dropped when they touch on anything we do not
ask about. A resume with no usable points is still a resume that was read.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from typing import Annotated, Any, Final, Literal

from pydantic import Field
from pydantic import ValidationError as PydanticValidationError

from app.core.schemas import ApiSchema

MAX_POINTS: Final = 3
MAX_ADVICE_CHARS: Final = 200
#: What three points can add to an answer, so a long resume is not cut off.
MAX_POINTS_TOKENS: Final = 600

Section = Literal[
    "summary",
    "experience",
    "projects",
    "education",
    "skills",
    "certifications",
    "achievements",
]


class ResumePoint(ApiSchema):
    section: Section
    #: The position of the job, project or qualification, or null for all of it.
    entry: Annotated[int | None, Field(ge=0)] = None
    advice: Annotated[str, Field(min_length=1, max_length=MAX_ADVICE_CHARS)]


INSTRUCTIONS: Final = (
    "write `points`: the three changes that would most improve how this resume is "
    "written, most useful first. Speak to the person in one short, plain sentence "
    "each, under 160 characters. Be specific to what they wrote: name the job, "
    "project or section, and say what to add or make clearer, such as what they "
    "did, which tools they used or what came of it. `entry` is the position of "
    "that job, project or qualification in its list, counted from 0, or null. "
    "Never invent a fact or a number for them; ask them to add their own. Never "
    "repeat a contact or a link. Never mention a score, a rank, a rating, their "
    "chances of being hired, age, gender, marriage, family, religion or a photo. "
    "Give fewer than three when there is less to say"
)

#: ASP.NET and Socket.io are tools, so those endings need a path after them.
_CONTACT: Final = re.compile(
    r"@|https?:|www\.|\b[\w-]+\.(?:com|in|org)\b|\b[\w-]+\.(?:net|dev|io|me)/|(?:\d[\s-]?){7,}",
    re.I,
)
_PERSONAL: Final = re.compile(
    r"\b(?:age|aged|years? old|born|birth(?:day|date)?|d\.?o\.?b|gender|sex|male|female|"
    r"married|marital|marriage|unmarried|husband|wife|spouse|child(?:ren)?|pregnan\w*|"
    r"famil(?:y|ies)|father|mother|parents?|religio\w*|caste|nationality|photo\w*)\b",
    re.I,
)
_SCORE: Final = re.compile(
    r"\b(?:scor(?:e|es|ed|ing)|rank(?:s|ed|ing)?|rating|rated|band|bharatpath|ats|"
    r"guarantee\w*|chances?|get hired|shortlist\w*)\b",
    re.I,
)


def safe_points(raw: object, document: Mapping[str, Any]) -> list[dict[str, Any]]:
    """The points worth showing. One the model got wrong is left out, and
    never costs the person the document it came with."""
    kept: list[dict[str, Any]] = []
    for item in raw if isinstance(raw, list) else []:
        try:
            point = ResumePoint.model_validate(item)
        except PydanticValidationError:
            continue
        advice = " ".join(point.advice.split())
        if not advice or any(rule.search(advice) for rule in (_CONTACT, _PERSONAL, _SCORE)):
            continue
        if any(advice.casefold() == other["advice"].casefold() for other in kept):
            continue
        rows = document.get(point.section)
        known = isinstance(rows, list) and point.entry is not None and point.entry < len(rows)
        kept.append(
            {"section": point.section, "entry": point.entry if known else None, "advice": advice}
        )
    return kept[:MAX_POINTS]
