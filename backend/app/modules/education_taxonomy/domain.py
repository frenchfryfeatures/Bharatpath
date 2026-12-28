"""Pure education taxonomy rules, sharing catalogue name normalization."""

from app.modules.taxonomy.domain import clean_name as clean_name
from app.modules.taxonomy.domain import normalize as normalize
from app.modules.taxonomy.domain import slug_for as slug_for

LEVELS = ("qualification", "course", "specialization")
PROFILE_KEYS = {
    "qualification": "highest_qualification",
    "course": "course",
    "specialization": "specialization",
}
PARENTS = {"course": "qualification", "specialization": "course"}
NA_NAME = "General / Not applicable"
QUALIFICATION_ORDER = (
    "Doctorate / PhD",
    "Post Graduation (Masters)",
    "Graduation (Bachelors)",
    "Diploma / Polytechnic",
    "ITI / Vocational",
    "Professional Qualification",
    "12th Pass",
    "10th Pass",
    "Below 10th",
)

#: Which study is the highest (2026-12-29). Not the order of the list, where a
#: diploma stands above a professional qualification.
_RANKS = {
    normalize(name): rank
    for name, rank in zip(QUALIFICATION_ORDER, (8, 7, 6, 4, 4, 5, 3, 2, 1), strict=True)
}


def level_rank(name: str) -> int | None:
    """The higher the study, the higher the number. None: not on our list."""
    return _RANKS.get(normalize(name)) if name.strip() else None


def level_heading(name: str) -> str:
    """The words above a study: one for each degree, else the list's own name."""
    degrees = {8: "PhD", 7: "Master\u2019s degree", 6: "Bachelor\u2019s degree"}
    return degrees.get(level_rank(name) or 0, name)


def missing_custom_fields(details: object) -> list[str]:
    """Every descendant of an Others choice needs text when completing the form."""
    others = getattr(details, "education_others", {})
    custom = False
    missing = []
    for key in PROFILE_KEYS.values():
        custom = custom or key in others
        if custom and not str(getattr(details, key, "") or "").strip():
            missing.append(key)
    return missing
