"""Screening questions asked at apply time (2026-11-26).

The job's questions reach the candidate as `screening` on the board job; the
answers go with `POST /candidate/applications`; the server checks them and
stores them with the application in one INSERT; the employer reads them, as
asked, on the opened application -- even after the job's questions change.
"""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from sqlalchemy import text

from tests.conftest import _seed_url, sessions
from tests.integration.test_candidate_marketplace import (
    API,
    APPLICATIONS,
    BOARD,
    _candidate,
    _employer,
    _job,
    _move,
)

pytestmark = pytest.mark.integration

PIPELINE = f"{API}/employer/applications"

QUESTIONS: list[dict[str, Any]] = [
    {
        "question": "Can you work rotational shifts?",
        "type": "YES_NO",
        "mandatory": True,
        "knockout": True,
        "accepted_answers": ["Yes"],
    },
    {
        "question": "Which tools have you used?",
        "type": "MULTIPLE_CHOICE",
        "options": ["Excel", "Tally", "SAP"],
        "mandatory": False,
    },
    {"question": "Tell us about a project you led.", "type": "LONG_ANSWER", "mandatory": False},
]


def _details(questions: list[dict[str, Any]]) -> dict[str, Any]:
    return {"screening_questions": questions}


async def _form(client: Any, candidate: dict[str, Any], job_id: str) -> dict[str, Any]:
    response = await client.get(f"{BOARD}/{job_id}", headers=candidate["headers"])
    assert response.status_code == 200, response.text
    return response.json()["screening"]


def _answers(form: dict[str, Any], *values: Any) -> dict[str, Any]:
    return {
        "version": form["version"],
        "answers": [
            {"question_id": q["id"], "value": v}
            for q, v in zip(form["questions"], values, strict=False)
        ],
    }


async def _apply(client: Any, candidate: dict[str, Any], job_id: str, screening: Any) -> Any:
    body: dict[str, Any] = {"job_id": job_id}
    if screening is not None:
        body["screening"] = screening
    return await client.post(APPLICATIONS, json=body, headers=candidate["headers"])


async def _employer_view(client: Any, employer: dict[str, Any], application_id: str) -> Any:
    response = await client.get(f"{PIPELINE}/{application_id}", headers=employer["headers"])
    assert response.status_code == 200, response.text
    return response.json()


async def _count(job_id: str, candidate_id: uuid.UUID) -> int:
    async with sessions(_seed_url())() as session:
        return int(
            (
                await session.execute(
                    text(
                        "SELECT count(*) FROM applications WHERE job_id = :j AND candidate_id = :c"
                    ),
                    {"j": job_id, "c": str(candidate_id)},
                )
            ).scalar_one()
        )


async def test_a_job_without_questions_applies_with_the_job_id_alone(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    job = await _job(client, employer)
    candidate = await _candidate(mint_token)

    form = await _form(client, candidate, job["id"])
    assert form["questions"] == []

    response = await _apply(client, candidate, job["id"], None)
    assert response.status_code == 201, response.text
    view = await _employer_view(client, employer, response.json()["id"])
    assert view["screening_answers"] is None


async def test_the_candidate_is_asked_the_questions_but_never_told_the_knockout(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    job = await _job(client, employer, details=_details(QUESTIONS))
    candidate = await _candidate(mint_token)

    response = await client.get(f"{BOARD}/{job['id']}", headers=candidate["headers"])
    form = response.json()["screening"]
    assert [q["question"] for q in form["questions"]] == [q["question"] for q in QUESTIONS]
    assert form["questions"][0]["options"] == ["Yes", "No"]
    assert all(
        set(q) == {"id", "question", "type", "options", "mandatory"} for q in form["questions"]
    )
    assert "accepted_answers" not in response.text
    assert "knockout" not in response.text


async def test_answers_are_checked_on_the_server_and_nothing_is_filed_until_they_pass(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    job = await _job(client, employer, details=_details(QUESTIONS))
    candidate = await _candidate(mint_token)
    form = await _form(client, candidate, job["id"])

    # The client never fetched the questions.
    missing = await _apply(client, candidate, job["id"], None)
    assert missing.status_code == 409
    assert missing.json()["code"] == "screening_questions_changed"
    assert missing.json()["params"]["version"] == form["version"]

    # A required question unanswered; an option the question does not offer;
    # a list where one answer is expected; a question the job does not ask.
    bad = _answers(form, None, ["Excel", "Photoshop"], ["two"])
    bad["answers"].append({"question_id": "not-a-question", "value": "x"})
    refused = await _apply(client, candidate, job["id"], bad)
    assert refused.status_code == 422, refused.text
    assert refused.json()["code"] == "screening_answers_invalid"
    problems = refused.json()["params"]["problems"]
    ids = [q["id"] for q in form["questions"]]
    assert problems == {
        ids[0]: "required",
        ids[1]: "not_an_option",
        ids[2]: "expects_one",
        "not-a-question": "unknown_question",
    }
    assert await _count(job["id"], candidate["id"]) == 0

    # Optional questions may be skipped; the required one decides.
    accepted = await _apply(client, candidate, job["id"], _answers(form, "No", [], None))
    assert accepted.status_code == 201, accepted.text

    view = await _employer_view(client, employer, accepted.json()["id"])
    answers = view["screening_answers"]
    assert [a["answer"] for a in answers] == ["No", None, None]
    assert answers[0]["meets_knockout"] is False  # recorded, never enforced
    assert answers[1]["meets_knockout"] is None
    assert answers[1]["options"] == ["Excel", "Tally", "SAP"]


async def test_a_retry_after_success_returns_the_same_application_and_files_no_second(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    job = await _job(client, employer, details=_details(QUESTIONS))
    candidate = await _candidate(mint_token)
    form = await _form(client, candidate, job["id"])
    body = _answers(form, "Yes", ["SAP", "Excel"], "Led the GST rollout.")

    first = await _apply(client, candidate, job["id"], body)
    assert first.status_code == 201, first.text
    # The client timed out and sends the same request again.
    again = await _apply(client, candidate, job["id"], body)
    assert again.status_code == 200, again.text
    assert again.json()["id"] == first.json()["id"]
    # Even a retry with no answers at all is the same application, not a 409:
    # the apply already happened.
    bare = await _apply(client, candidate, job["id"], None)
    assert bare.status_code == 200
    assert bare.json()["id"] == first.json()["id"]
    assert await _count(job["id"], candidate["id"]) == 1

    view = await _employer_view(client, employer, first.json()["id"])
    # Stored in the order of the options, whatever order they were tapped in.
    assert [a["answer"] for a in view["screening_answers"]] == [
        "Yes",
        ["Excel", "SAP"],
        "Led the GST rollout.",
    ]
    assert view["screening_answers"][0]["meets_knockout"] is True


async def test_an_edit_of_the_questions_refuses_stale_answers_and_keeps_old_ones_readable(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    job = await _job(client, employer, details=_details(QUESTIONS))
    early, late = await _candidate(mint_token), await _candidate(mint_token)

    early_form = await _form(client, early, job["id"])
    filed = await _apply(client, early, job["id"], _answers(early_form, "Yes", ["Tally"], None))
    assert filed.status_code == 201, filed.text
    late_form = await _form(client, late, job["id"])
    assert late_form["version"] == early_form["version"]

    # The employer rewords the first question, drops an option from the
    # second and removes the third. Ids sent back keep their questions.
    employer_job = (
        await client.get(f"{API}/employer/jobs/{job['id']}", headers=employer["headers"])
    ).json()
    stored = employer_job["details"]["screening_questions"]
    edited = [
        {**stored[0], "question": "Can you work night shifts?"},
        {**stored[1], "options": ["Excel", "SAP"]},
    ]
    await _move(client, employer, job, "pause")
    patched = await client.patch(
        f"{API}/employer/jobs/{job['id']}",
        json={"details": {**employer_job["details"], "screening_questions": edited}},
        headers=employer["headers"],
    )
    assert patched.status_code == 200, patched.text
    assert [q["id"] for q in patched.json()["details"]["screening_questions"]] == [
        stored[0]["id"],
        stored[1]["id"],
    ]
    await _move(client, employer, job, "publish")

    # The late candidate answered the old form: refused, with the new version.
    stale = await _apply(client, late, job["id"], _answers(late_form, "Yes", ["Tally"], None))
    assert stale.status_code == 409
    assert stale.json()["code"] == "screening_questions_changed"
    fresh = await _form(client, late, job["id"])
    assert stale.json()["params"]["version"] == fresh["version"] != late_form["version"]
    assert [q["id"] for q in fresh["questions"]] == [q["id"] for q in late_form["questions"][:2]]

    # The early application still reads as the candidate answered it.
    view = await _employer_view(client, employer, filed.json()["id"])
    first, second, third = view["screening_answers"]
    assert first["question"] == "Can you work rotational shifts?"
    assert second["options"] == ["Excel", "Tally", "SAP"]
    assert second["answer"] == ["Tally"]
    assert third["question"] == "Tell us about a project you led."


async def test_a_closed_job_refuses_the_apply_whatever_the_answers(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    job = await _job(client, employer, details=_details(QUESTIONS))
    candidate = await _candidate(mint_token)
    form = await _form(client, candidate, job["id"])
    await _move(client, employer, job, "close")

    response = await _apply(client, candidate, job["id"], _answers(form, "Yes"))
    assert response.status_code == 404
    assert response.json()["code"] == "job_not_found"


async def test_stored_answers_cannot_be_changed_by_any_writer(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    job = await _job(client, employer, details=_details(QUESTIONS))
    candidate = await _candidate(mint_token)
    form = await _form(client, candidate, job["id"])
    filed = await _apply(client, candidate, job["id"], _answers(form, "Yes"))
    assert filed.status_code == 201, filed.text

    with pytest.raises(Exception, match="screening answers are never changed"):
        async with sessions(_seed_url())() as session, session.begin():
            await session.execute(
                text("UPDATE applications SET screening = '{}'::jsonb WHERE id = :id"),
                {"id": filed.json()["id"]},
            )


async def test_adjustments_belong_to_one_application(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    candidate = await _candidate(mint_token)
    for note in ("Please enable captions.", None):
        job = await _job(client, employer)
        response = await client.post(
            APPLICATIONS,
            json={"job_id": job["id"], "interview_adjustments": note},
            headers=candidate["headers"],
        )
        assert response.status_code == 201, response.text
        view = await _employer_view(client, employer, response.json()["id"])
        assert view["screening_answers"] is None
        assert view["interview_adjustments"] == note


async def test_a_viewer_reads_the_answers_but_not_the_adjustments_somebody_needs(
    client: Any, mint_token: Any
) -> None:
    """What a person needs at an interview can say something about their health.
    Whoever arranges the interview reads it, as with the phone and email
    (2026-12-24)."""
    from tests.integration.test_pipeline import _member

    employer = await _employer(client, mint_token)
    recruiter = await _member(client, mint_token, employer, "EMPLOYER_RECRUITER")
    viewer = await _member(client, mint_token, employer, "EMPLOYER_VIEWER")
    job = await _job(client, employer, details=_details(QUESTIONS))
    candidate = await _candidate(mint_token)
    form = await _form(client, candidate, job["id"])
    note = "Please enable captions."
    filed = await client.post(
        APPLICATIONS,
        json={
            "job_id": job["id"],
            "screening": _answers(form, "Yes"),
            "interview_adjustments": note,
        },
        headers=candidate["headers"],
    )
    assert filed.status_code == 201, filed.text

    for who, reads in ((employer, note), (recruiter, note), (viewer, None)):
        view = await _employer_view(client, who, filed.json()["id"])
        assert view["interview_adjustments"] == reads
        assert view["screening_answers"][0]["answer"] == "Yes"
