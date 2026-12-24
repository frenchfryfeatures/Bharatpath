"""What a job may not be saved with (2026-12-24).

These rules are newer than some of the jobs in the database, so they are asked
of what an employer writes and never of a job being read back.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from pydantic import ValidationError

from app.modules.jobs.details import JobDetails, parse_stored, save_problem
from app.modules.jobs.schemas import CreateJobRequest, PartialJobRequest, UpdateJobRequest

#: The website's own tests read this list as well (`job.schema.ts`).
QUESTIONS = json.loads(
    (Path(__file__).parents[1] / "fixtures" / "screening_questions.json").read_text("utf-8")
)
PAY = {"salary_min_minor": 2_500_000, "salary_max_minor": 3_500_000}


def _asking(question: str, *options: str) -> dict[str, Any]:
    kind = "SINGLE_CHOICE" if options else "YES_NO"
    return {"screening_questions": [{"question": question, "type": kind, "options": options}]}


def _problem(raw: dict[str, Any], **written: Any) -> str | None:
    """As `create_job` asks it: every column is being written."""
    pay = {**PAY, **written}
    return save_problem(
        JobDetails.model_validate(raw),
        {"details": raw, **pay},
        low=pay["salary_min_minor"],
        high=pay["salary_max_minor"],
        draft=False,
    )


def _personal(question: str) -> str:
    return (
        f'The question "{question}" cannot be used. A screening question and its answers '
        "may not be about age, gender, marriage, pregnancy or family. Change it or remove it."
    )


@pytest.mark.parametrize("question", QUESTIONS["refused"])
def test_a_question_about_the_person_is_refused_however_it_is_put(question: str) -> None:
    """Invariant 5 and C3: a yes/no on "are you under 30?" is a check on age
    whichever words it avoids."""
    assert _problem(_asking(question)) == _personal(question)


@pytest.mark.parametrize("question", QUESTIONS["refused_words"])
def test_the_plain_words_for_age_and_gender_never_reach_a_job(question: str) -> None:
    with pytest.raises(ValidationError, match="cannot ask about age or gender"):
        JobDetails.model_validate(_asking(question))


def test_the_refusal_says_which_of_several_questions_it_means() -> None:
    questions = [
        *_asking("Can you work night shifts?")["screening_questions"],
        *_asking("Do you have any children?")["screening_questions"],
        *_asking("Have you used Tally?")["screening_questions"],
    ]
    problem = _problem({"screening_questions": questions})
    assert problem == _personal("Do you have any children?")


@pytest.mark.parametrize(("question", "options"), QUESTIONS["refused_answers"])
def test_the_answers_offered_are_read_too(question: str, options: list[str]) -> None:
    assert _problem(_asking(question, *options)) == _personal(question)


@pytest.mark.parametrize("question", QUESTIONS["accepted"])
def test_a_question_about_the_work_is_accepted(question: str) -> None:
    """Refusing fair questions teaches employers to reword around the rule."""
    assert _problem(_asking(question)) is None


@pytest.mark.parametrize(("question", "options"), QUESTIONS["accepted_answers"])
def test_answers_that_could_be_about_the_work_are_accepted(
    question: str, options: list[str]
) -> None:
    assert _problem(_asking(question, *options)) is None


def test_a_job_saved_before_the_rule_still_loads() -> None:
    raw = {
        **_asking("Are you under 30?"),
        "application": {"method": "EXTERNAL", "external_url": "https://user:pw@example.test/"},
    }
    stored = parse_stored(raw)
    assert stored.screening_questions[0].question == "Are you under 30?"
    assert stored.application.external_url == "https://user:pw@example.test/"


# --- the external application link ------------------------------------------------
@pytest.mark.parametrize(
    "link",
    [
        "https://",
        "https://localhost/apply",
        "https://user:pw@careers.example.test/",
        "https://known-site.test@careers.example.test/",
        "https://careers.example.test/apply now",
    ],
)
def test_an_external_link_is_held_to_the_rule_for_message_links(link: str) -> None:
    raw = {"application": {"method": "EXTERNAL", "external_url": link}}
    problem = _problem(raw)
    assert problem is not None and "external application link" in problem


def test_an_ordinary_external_link_is_accepted() -> None:
    link = "https://careers.example.test/apply/backend?ref=1"
    assert _problem({"application": {"method": "EXTERNAL", "external_url": link}}) is None


# --- pay ------------------------------------------------------------------------------
NOTHING = {"salary_min_minor": 0, "salary_max_minor": 0}


def test_a_job_without_pay_is_refused_unless_it_is_incentive_only() -> None:
    refused = "Enter the salary, or choose Incentive only as the salary type."
    assert _problem({}, **NOTHING) == refused
    assert _problem({"compensation": {"salary_type": "FIXED"}}, **NOTHING) is not None
    assert _problem({"compensation": {"salary_type": "INCENTIVE_ONLY"}}, **NOTHING) is None
    # Only 0 to 0 says nothing: a range that starts at 0 still has a top.
    assert _problem({}, salary_min_minor=0) is None


def test_an_unpaid_internship_can_still_be_posted() -> None:
    assert _problem({"basics": {"job_type": "INTERNSHIP"}}, **NOTHING) is None
    assert _problem({"basics": {"job_type": "FULL_TIME"}}, **NOTHING) is not None


def test_an_unfinished_draft_may_leave_the_pay_out() -> None:
    raw: dict[str, Any] = {}
    draft = {"details": raw, **NOTHING}
    assert save_problem(JobDetails(), draft, low=0, high=0, draft=True) is None


@pytest.mark.parametrize("written", [{"title": "Welder"}, {"skills": ["Welding"]}])
def test_an_edit_answers_only_for_what_it_writes(written: dict[str, Any]) -> None:
    """A job stored before these rules can still have its title corrected."""
    stored = parse_stored(_asking("Are you under 30?"))
    assert save_problem(stored, written, low=0, high=0, draft=False) is None


# --- the words ------------------------------------------------------------------------
def _body(**changes: Any) -> dict[str, Any]:
    return {"title": "Welder", "description": "Weld frames at our Pune plant.", **PAY, **changes}


@pytest.mark.parametrize("field", ["title", "description"])
def test_spaces_are_not_a_title_or_a_description(field: str) -> None:
    for request in (CreateJobRequest, UpdateJobRequest):
        with pytest.raises(ValidationError) as refused:
            request.model_validate(_body(**{field: " \n " * 20}))
        assert [error["loc"] for error in refused.value.errors()] == [(field,)]


def test_a_title_and_a_description_are_stored_without_the_spaces_around_them() -> None:
    body = _body(title="  Welder ", description="\n Weld frames at our Pune plant. \n")
    for request in (CreateJobRequest, UpdateJobRequest):
        saved = request.model_validate(body)
        assert saved.title == "Welder"
        assert saved.description == "Weld frames at our Pune plant."


def test_an_unfinished_draft_may_still_have_neither() -> None:
    draft = PartialJobRequest.model_validate({"partial": True, "title": " ", **NOTHING})
    assert draft.description == ""
