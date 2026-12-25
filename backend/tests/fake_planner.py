"""A stand-in for the job-search chat's model, for tests and nothing else.

The chat is answered by the model or by nobody (the user, 2026-12-23), so
this lives here, where no setting can reach it, and
`tests/invariants/test_no_stand_ins.py` fails if one comes back into `app/`. It
reads keywords, not language -- "find python jobs in pune", "more", "show 2",
"apply 1", "my applications", "match my profile", "similar" -- so a test drives
the real service, the board's queries and the state the client carries.
"""

from __future__ import annotations

import re
from typing import Any

from app.modules.assistant.domain import PlanContext

NOTHING_FOUND = "Test planner: nothing found."

_NUMBER = re.compile(r"\b(\d{1,2})\b")
_IN_PLACE = re.compile(r"\bin ([a-z][a-z ]{1,40})$")
_FILLER = frozenset(
    {"find", "search", "show", "me", "some", "any", "jobs", "job", "for", "a", "an", "the", "i",
     "want", "need", "looking", "please", "remote", "hybrid", "onsite"}
)  # fmt: skip


class KeywordPlanner:
    name = "keywords"
    model_id = "test-planner"
    prompt_version = "test-1"

    async def plan(self, *, context: PlanContext) -> dict[str, Any]:
        text = " ".join(context.message.lower().split())
        words = set(re.findall(r"[a-z]+", text))
        number = _NUMBER.search(text)
        plan: dict[str, Any] = {
            "action": "REPLY",
            "search": None,
            "job_number": None,
            "applications": None,
            "reply": "Test planner: hello.",
            "reply_if_no_results": NOTHING_FOUND,
            "suggestions": ["find jobs", "match my profile"],
        }
        if words & {"apply", "show", "open", "details"} and number:
            action = "APPLY" if "apply" in words else "SHOW_JOB"
            plan.update(
                action=action, job_number=int(number.group(1)), reply=f"Test planner: {action}."
            )
        elif "more" in words:
            plan.update(action="MORE_RESULTS", reply="Test planner: more jobs.")
        elif "applications" in words:
            plan.update(action="MY_APPLICATIONS", reply="Test planner: your applications.")
        elif "profile" in words:
            plan.update(action="MATCH_MY_PROFILE", reply="Test planner: jobs for your profile.")
        elif "similar" in words:
            plan.update(
                action="SIMILAR_TO_APPLIED", reply="Test planner: jobs like those you applied to."
            )
        elif words & {"find", "search", "jobs", "job"}:
            place = _IN_PLACE.search(text)
            before = text[: place.start()] if place else text
            terms = [w for w in re.findall(r"[a-z0-9+#.]+", before) if w not in _FILLER]
            mode = next((m.upper() for m in ("remote", "hybrid", "onsite") if m in words), None)
            plan.update(
                action="SEARCH",
                search={
                    "keywords": terms,
                    "skills": terms,
                    "locations": [place.group(1).strip()] if place else [],
                    "work_mode": mode,
                    "min_salary_rupees": None,
                    "experience_years": None,
                    "only_jobs_open_to_me": "eligible" in words,
                },
                reply="Test planner: here are some jobs.",
            )
        return plan
