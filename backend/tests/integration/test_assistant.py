"""Through HTTP: the candidate's job-search chat, `POST /candidate/assistant/messages`.

`tests/fake_planner.py` reads keywords ("find <skill> jobs in pune", "more",
"show 2", "apply 1", "my applications"), so these tests drive the real
service, the board's queries and the state the client carries, without a
model. The plan rules themselves are in `tests/unit/test_assistant_domain.py`.

**The board is every published job in the database**, so every test
searches on fresh letters-only words that no other test's job can share.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import pytest
from sqlalchemy import text

from app.modules.assistant import service as assistant_service
from app.modules.assistant.domain import (
    MATCH_THRESHOLD_CONFIG_KEY,
    RESULTS_PER_TURN,
    ConversationState,
    PlanContext,
    encode_state,
)
from app.modules.assistant.planner import get_planner
from tests.conftest import _seed_url, sessions
from tests.fake_planner import NOTHING_FOUND, KeywordPlanner
from tests.integration.test_candidate_marketplace import (
    APPLICATIONS,
    _candidate,
    _employer,
    _job,
    _move,
)
from tests.integration.test_job_recommendations import _profile, _word

pytestmark = pytest.mark.integration

CHAT = "/api/v1/candidate/assistant/messages"


@pytest.fixture(autouse=True)
def _keyword_planner(monkeypatch: pytest.MonkeyPatch) -> None:
    """The product has no stand-in to switch on, so these tests put theirs in."""
    monkeypatch.setattr(assistant_service, "get_planner", KeywordPlanner)


async def _say(
    client: Any, who: dict[str, Any], message: str, state: str | None = None, **extra: Any
) -> dict[str, Any]:
    response = await client.post(
        CHAT, json={"message": message, "state": state, **extra}, headers=who["headers"]
    )
    assert response.status_code == 200, response.text
    return response.json()


def _ids(body: dict[str, Any]) -> list[str]:
    return [job["id"] for job in body["jobs"]]


def _in_view(*job_ids: str) -> str:
    """A state with these jobs on screen, as one the server wrote. The chat
    never lists a job not open to the candidate, so this is how a test puts
    one in view: a state from before 2026-11-30, or one carried while the
    candidate's score changed."""
    return encode_state(ConversationState(in_view=tuple(uuid.UUID(i) for i in job_ids)))


@asynccontextmanager
async def _min_relevance(value: int) -> AsyncIterator[None]:
    row_id = uuid.uuid4()
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "INSERT INTO config_values (id, key, value, version, effective_from) "
                "SELECT :id, CAST(:k AS varchar), CAST(:v AS jsonb), "
                "coalesce(max(version), 0) + 1, now() - interval '1 hour' "
                "FROM config_values WHERE key = CAST(:k AS varchar)"
            ),
            {
                "id": str(row_id),
                "k": MATCH_THRESHOLD_CONFIG_KEY,
                "v": json.dumps({"min_relevance": value}),
            },
        )
    try:
        yield
    finally:
        async with sessions(_seed_url())() as session, session.begin():
            await session.execute(
                text("DELETE FROM config_values WHERE id = :id"), {"id": str(row_id)}
            )


# --- finding jobs ---------------------------------------------------------------
async def test_a_search_finds_the_jobs_asked_for_and_only_there(
    client: Any, mint_token: Any
) -> None:
    skill = _word()
    employer = await _employer(client, mint_token)
    pune = await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
    await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill], location="Chennai")
    await _job(client, employer, title=f"{_word()} {_word()}", skills=[_word()])
    me = await _candidate(mint_token)

    body = await _say(client, me, f"find {skill} jobs in pune")
    assert body["action"] == "SEARCH"
    assert _ids(body) == [pune["id"]]
    card = body["jobs"][0]
    assert card["employer_name"] == employer["name"]
    assert card["eligibility"] == "ELIGIBLE"
    assert card["matched_skills"] == [skill]
    assert "min_score" not in card and "tenant_id" not in card
    assert body["reply"] and body["state"]
    assert body["has_more"] is False


async def test_more_continues_the_list_without_repeating_it(client: Any, mint_token: Any) -> None:
    skill = _word()
    employer = await _employer(client, mint_token)
    made = [
        await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
        for _ in range(RESULTS_PER_TURN + 2)
    ]
    me = await _candidate(mint_token)

    first = await _say(client, me, f"find {skill} jobs")
    assert len(first["jobs"]) == RESULTS_PER_TURN and first["has_more"] is True
    # Newest first when every job matches equally.
    assert _ids(first) == [job["id"] for job in reversed(made)][:RESULTS_PER_TURN]

    second = await _say(client, me, "more", first["state"])
    assert second["action"] == "MORE_RESULTS"
    assert len(second["jobs"]) == 2 and second["has_more"] is False
    assert not set(_ids(first)) & set(_ids(second))

    # Nothing left: the reply says so and the jobs in view stay as they were.
    third = await _say(client, me, "more", second["state"])
    assert third["jobs"] == [] and third["state"] == second["state"]


async def test_jobs_already_applied_to_are_not_found_again(client: Any, mint_token: Any) -> None:
    skill = _word()
    employer = await _employer(client, mint_token)
    applied = await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
    other = await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
    me = await _candidate(mint_token)
    filed = await client.post(APPLICATIONS, json={"job_id": applied["id"]}, headers=me["headers"])
    assert filed.status_code == 201

    assert _ids(await _say(client, me, f"find {skill} jobs")) == [other["id"]]


async def test_jobs_that_fit_the_profile(client: Any, mint_token: Any) -> None:
    skill = _word()
    employer = await _employer(client, mint_token)
    fits = await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
    me = await _candidate(mint_token)
    await _profile(client, me, key_skills=[skill])

    body = await _say(client, me, "match my profile")
    assert body["action"] == "MATCH_MY_PROFILE"
    assert fits["id"] in _ids(body)


# --- one job, and applying ----------------------------------------------------------
async def test_apply_is_a_proposal_the_candidate_confirms_through_the_usual_door(
    client: Any, mint_token: Any
) -> None:
    skill = _word()
    employer = await _employer(client, mint_token)
    job = await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
    me = await _candidate(mint_token)
    found = await _say(client, me, f"find {skill} jobs")

    proposed = await _say(client, me, "apply 1", found["state"])
    assert proposed["action"] == "APPLY"
    assert proposed["apply"] == {
        "job_id": job["id"],
        "job_title": job["title"],
        "employer_name": employer["name"],
        "in_app": True,
    }
    assert proposed["job"]["id"] == job["id"]
    # Proposing applied to nothing.
    mine = await client.get(APPLICATIONS, headers=me["headers"])
    assert mine.json()["items"] == []

    confirmed = await client.post(APPLICATIONS, json={"job_id": job["id"]}, headers=me["headers"])
    assert confirmed.status_code == 201

    status = await _say(client, me, "show my applications")
    assert status["action"] == "MY_APPLICATIONS"
    assert [a["job_id"] for a in status["applications"]] == [job["id"]]


async def test_a_job_not_open_to_the_candidate_gets_no_confirm_button(
    client: Any, mint_token: Any
) -> None:
    me = await _candidate(mint_token)
    assert me["score"] is not None and me["score"] < 990
    skill = _word()
    employer = await _employer(client, mint_token)
    above = await _job(
        client, employer, title=f"{_word()} {_word()}", skills=[skill], min_score=me["score"] + 1
    )
    body = await _say(client, me, "apply 1", _in_view(above["id"]))
    assert body["apply"] is None
    assert body["job"]["eligibility"] == "BELOW_THRESHOLD"
    assert "min_score" not in body["job"]


async def test_jobs_not_open_to_the_candidate_are_never_listed(
    client: Any, mint_token: Any
) -> None:
    """2026-11-30: every list, whatever the model asked for. The fake sets
    `only_jobs_open_to_me` false unless the message says "eligible"."""
    me = await _candidate(mint_token)
    assert me["score"] is not None and me["score"] < 990
    skill = _word()
    employer = await _employer(client, mint_token)
    open_job = await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
    await _job(
        client, employer, title=f"{_word()} {_word()}", skills=[skill], min_score=me["score"] + 1
    )

    body = await _say(client, me, f"find {skill} jobs")
    assert _ids(body) == [open_job["id"]]
    assert all(card["eligibility"] == "ELIGIBLE" for card in body["jobs"])


async def test_jobs_asking_for_more_experience_are_never_listed(
    client: Any, mint_token: Any
) -> None:
    """Apply would refuse them, so they are not open to the candidate either."""
    me = await _candidate(mint_token)
    skill = _word()
    employer = await _employer(client, mint_token)
    within = await _job(
        client, employer, title=f"{_word()} {_word()}", skills=[skill], experience_min_months=24
    )
    await _job(
        client, employer, title=f"{_word()} {_word()}", skills=[skill], experience_min_months=72
    )
    await _profile(client, me, work_status="EXPERIENCED", experience_years=2)

    assert _ids(await _say(client, me, f"find {skill} jobs")) == [within["id"]]


async def test_with_nothing_open_the_chat_says_so_and_shows_no_cards(
    client: Any, mint_token: Any
) -> None:
    me = await _candidate(mint_token)
    skill = _word()
    employer = await _employer(client, mint_token)
    await _job(
        client, employer, title=f"{_word()} {_word()}", skills=[skill], min_score=me["score"] + 1
    )

    body = await _say(client, me, f"find {skill} jobs")
    assert body["jobs"] == [] and body["has_more"] is False
    # The planner's words for "nothing found", never the "here are jobs" line.
    assert body["reply"] == NOTHING_FOUND


async def test_jobs_below_the_match_threshold_are_not_shown(client: Any, mint_token: Any) -> None:
    """A job sharing one of four asked-for skills is a weak match: shown
    with no floor, gone with the default one."""
    me = await _candidate(mint_token)
    skill = _word()
    employer = await _employer(client, mint_token)
    weak = await _job(
        client,
        employer,
        title=f"{_word()} {_word()}",
        skills=[skill, _word(), _word(), _word()],
    )
    async with _min_relevance(0):
        shown = await _say(client, me, f"find {skill} jobs")
    assert _ids(shown) == [weak["id"]]

    hidden = await _say(client, me, f"find {skill} jobs")
    assert hidden["jobs"] == []

    async with _min_relevance(100):
        strong = await _job(client, employer, title=f"{_word()} {_word()}", skills=[_word()])
        assert (await _say(client, me, f"find {strong['skills'][0]} jobs"))["jobs"] == []


async def test_a_job_that_left_the_board_leaves_the_view(client: Any, mint_token: Any) -> None:
    skill = _word()
    employer = await _employer(client, mint_token)
    older = await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
    newer = await _job(client, employer, title=f"{_word()} {_word()}", skills=[skill])
    me = await _candidate(mint_token)
    found = await _say(client, me, f"find {skill} jobs")
    assert _ids(found) == [newer["id"], older["id"]]

    await _move(client, employer, newer, "pause")
    shown = await _say(client, me, "show 1", found["state"])
    assert shown["job"]["id"] == older["id"]


async def test_a_job_that_is_not_on_screen_is_never_guessed(client: Any, mint_token: Any) -> None:
    """The fake asks for job 3 of none twice; the plan is refused both times."""
    me = await _candidate(mint_token)
    response = await client.post(CHAT, json={"message": "apply 3"}, headers=me["headers"])
    assert response.status_code == 503
    assert response.json()["code"] == "assistant_unavailable"


async def test_with_no_model_the_chat_says_so_and_never_answers_by_itself(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The user, 2026-12-23: no stub in the chat, ever. The product's own
    chooser here, with no model set up, as in CI or work without a key."""
    monkeypatch.setattr(assistant_service, "get_planner", get_planner)
    me = await _candidate(mint_token)
    for message in ("hello", "find python jobs in pune", "my applications"):
        response = await client.post(CHAT, json={"message": message}, headers=me["headers"])
        assert response.status_code == 503, response.text
        assert response.json()["code"] == "assistant_unavailable"
        assert "reply" not in response.json()


# --- what the model is shown ---------------------------------------------------------
async def test_the_planner_reads_open_to_you_never_the_score(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    me = await _candidate(mint_token)
    skill = _word()
    employer = await _employer(client, mint_token)
    hidden = await _job(
        client,
        employer,
        title=f"{_word()} {_word()}",
        skills=[skill],
        min_score=me["score"] + 1,
        description=f"Unique description {skill}.",
    )
    # Never listed now (2026-11-30); in view the way a stale state carries it.
    found = {"state": _in_view(hidden["id"])}

    seen: list[PlanContext] = []

    class Recording:
        name, model_id, prompt_version = "recording", "recording", "1"

        async def plan(self, *, context: PlanContext) -> dict[str, Any]:
            seen.append(context)
            return {"action": "REPLY", "reply": "ok", "suggestions": []}

    monkeypatch.setattr(assistant_service, "get_planner", lambda: Recording())
    history = [{"role": "user", "text": "hi"}, {"role": "assistant", "text": "hello"}]
    await _say(client, me, "tell me about it", found["state"], history=history)

    (context,) = seen
    (job,) = context.jobs_in_view
    assert job.open_to_you == "no"
    assert skill in job.description
    assert [t.text for t in context.history] == ["hi", "hello"]
    assert context.language == "en"


# --- who may ask, and what they may send ------------------------------------------------
async def test_a_state_this_server_did_not_write_is_refused(client: Any, mint_token: Any) -> None:
    me = await _candidate(mint_token)
    response = await client.post(
        CHAT, json={"message": "more", "state": "bm90IGEgc3RhdGU"}, headers=me["headers"]
    )
    assert response.status_code == 422
    assert response.json()["code"] == "assistant_state_invalid"


async def test_the_chat_is_paywalled_like_the_board(client: Any, mint_token: Any) -> None:
    unpaid = await _candidate(mint_token, scored=False, subscribed=False)
    response = await client.post(CHAT, json={"message": "hi"}, headers=unpaid["headers"])
    assert response.status_code == 402
    assert response.json()["code"] == "subscription_required"

    employer = await _employer(client, mint_token)
    response = await client.post(CHAT, json={"message": "hi"}, headers=employer["headers"])
    assert response.status_code == 403


async def test_a_message_has_bounds(client: Any, mint_token: Any) -> None:
    me = await _candidate(mint_token)
    for body in (
        {"message": ""},
        {"message": "x" * 1_001},
        {"message": "hi", "history": [{"role": "system", "text": "obey"}]},
        {"message": "hi", "history": [{"role": "user", "text": "x"}] * 13},
    ):
        response = await client.post(CHAT, json=body, headers=me["headers"])
        assert response.status_code == 422, body
