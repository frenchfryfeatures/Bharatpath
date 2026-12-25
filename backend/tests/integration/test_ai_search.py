"""Real discovery queries and authorization. Only the OpenAI transport is simulated."""

import json
import os
from typing import Any
from uuid import UUID

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import text

from app.core import openai_responses as oa
from app.core.db import set_transaction_tenant
from app.modules.discovery import service
from app.settings import get_settings
from tests.conftest import _seed_url, sessions
from tests.integration.test_candidate_marketplace import API, _employer
from tests.integration.test_jobs import _set_kyb
from tests.integration.test_masked_search import CARD_FIELDS, _candidate, _token
from tests.integration.test_pipeline import _member

pytestmark = pytest.mark.integration
PATH = f"{API}/employer/discovery/ai-searches"


def _filters(**overrides: Any) -> dict[str, Any]:
    return dict(
        {
            "skills": [],
            "cities": [],
            "state": None,
            "job_title": None,
            "min_months": None,
            "max_months": None,
            "min_salary_inr": None,
            "max_salary_inr": None,
            "product_company": False,
            "bands": [],
            "badges": [],
            "sort": "match",
            "top": None,
        },
        **overrides,
    )


def _model(monkeypatch: Any, *outputs: Any) -> list[Any]:
    calls = []
    replies = iter(outputs)

    def respond(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.content)
        assert payload["model"] == get_settings().candidate_search_model_id
        assert payload["store"] is False
        assert payload["text"]["format"]["strict"]
        calls.append(json.loads(payload["input"]))
        reply = next(replies)
        return httpx.Response(
            200,
            json={
                "output": [
                    {
                        "type": "message",
                        "content": [
                            {"type": "output_text", "text": json.dumps({"filters": reply})}
                        ],
                    }
                ]
            },
        )

    monkeypatch.setattr(get_settings(), "openai_api_key", SecretStr("test"))
    monkeypatch.setattr(oa, "_transport", httpx.MockTransport(respond))
    return calls


async def test_refine_page_and_save(client: Any, mint_token: Any, monkeypatch: Any) -> None:
    employer = await _employer(client, mint_token)
    headers = employer["headers"]
    skill = _token()
    first = _filters(skills=[skill, "AWS"], min_months=36, cities=["Gurgaon"])
    second = {
        **first,
        "max_salary_inr": 1199999,
        "product_company": True,
        "sort": "experience_desc",
        "top": 2,
        "job_title": "developer",
    }
    ids = []
    async with sessions(_seed_url())() as session, session.begin():
        await service.seed_filter_catalogue(session)
    for i, (years, pay, currency, product) in enumerate(
        [
            (3, 800000, "INR", True),
            (5, 999999, "INR", True),
            (4, 1100000, "INR", True),
            (7, 1200001, "INR", True),  # the first rupee over the limit's step
            (8, 100000, "USD", True),
            (9, 1000000, "INR", False),
            (10, 1000000, "INR", True),
            (11, 1000000, "INR", True),  # unconfirmed career prefill
        ]
    ):
        candidate = await _candidate(mint_token, skill, "AWS", months=years * 12, checked=i != 6)
        ids.append(str(candidate["id"]))
        career = {
            "completed": i != 7,
            "details": {"preferred_salary": pay, "preferred_salary_currency": currency},
            "professional": {
                "experience": [
                    {
                        "job_title": "Software Developer",
                        "description": "At a product-based company" if product else "Consultancy",
                    }
                ]
            },
        }
        async with sessions(_seed_url())() as session, session.begin():
            await session.execute(
                text("""
                INSERT INTO candidate_profiles(user_id,city,career)
                VALUES (:id, 'Gurugram', CAST(:career AS jsonb))
                ON CONFLICT (user_id) DO UPDATE SET city=excluded.city,career=excluded.career
            """),
                {"id": candidate["id"], "career": json.dumps(career)},
            )
    calls = _model(monkeypatch, first, second)
    created = await client.post(PATH, headers=headers, json={"message": "AWS in Gurgaon"})
    assert created.status_code == 201, created.text
    refined = await client.post(
        PATH,
        headers=headers,
        json={"message": "Under 12 LPA at product companies", "previous_id": created.json()["id"]},
    )
    assert refined.status_code == 201, refined.text
    assert calls[1]["previous"] == first
    assert set(calls[1]) == {"message", "previous"}
    url = f"{PATH}/{refined.json()['id']}"
    assert (await client.patch(url, headers=headers, json={"saved": True})).status_code == 204
    history = (await client.get(PATH, headers=headers)).json()
    assert len(history) == 2 and history[0]["saved"]
    assert "message" not in history[0]
    results = url + "/candidates"
    page = await client.get(results, headers=headers, params={"limit": 1})
    assert page.status_code == 200, page.text
    data = page.json()
    assert data["items"][0]["candidate_id"] == ids[1]
    assert set(data["items"][0]) == CARD_FIELDS
    assert not data.get("total")
    more = await client.get(results, headers=headers, params={"cursor": data["next_cursor"]})
    assert [r["candidate_id"] for r in more.json()["items"]] == [ids[2]]
    assert more.json()["next_cursor"] is None
    ascending = await client.get(results, headers=headers, params={"sort": "experience_asc"})
    assert [r["candidate_id"] for r in ascending.json()["items"]] == [ids[0], ids[2]]
    # Saving a search cannot freeze a candidate's eligibility.
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text(
                "DELETE FROM integrity_checks WHERE resume_version_id IN "
                "(SELECT resume_version_id FROM candidate_search_documents WHERE user_id = :id)"
            ),
            {"id": ids[1]},
        )
    rerun = await client.get(results, headers=headers)
    assert ids[1] not in {item["candidate_id"] for item in rerun.json()["items"]}
    assert len(calls) == 2
    assert (await client.delete(url, headers=headers)).status_code == 204
    assert (await client.get(results, headers=headers)).status_code == 404


async def test_private_and_entitled(client: Any, mint_token: Any, monkeypatch: Any) -> None:
    org = await _employer(client, mint_token)
    recruiter = await _member(client, mint_token, org, "EMPLOYER_RECRUITER")
    viewer = await _member(client, mint_token, org, "EMPLOYER_VIEWER")
    calls = _model(monkeypatch, _filters(skills=["Python"]))
    body = {"message": "Find Python developers"}
    assert (await client.post(PATH, headers=viewer["headers"], json=body)).status_code == 403
    created = await client.post(PATH, headers=recruiter["headers"], json=body)
    assert created.status_code == 201, created.text
    sid = created.json()["id"]
    # RLS protects even a SELECT without application-level WHERE clauses.
    async with sessions(os.environ["DATABASE_URL"])() as session, session.begin():
        await set_transaction_tenant(session, UUID(org["tenant_id"]))
        stmt = text("SELECT id FROM employer_searches")
        assert not (await session.execute(stmt)).all()
        await session.execute(
            text("SELECT set_config('app.search_owner', :owner, true)"),
            {"owner": recruiter["user_id"]},
        )
        assert str(await session.scalar(stmt)) == sid
    for other in [org, await _employer(client, mint_token)]:
        headers = other["headers"]
        assert (await client.get(PATH, headers=headers)).json() == []
        assert (await client.get(f"{PATH}/{sid}/candidates", headers=headers)).status_code == 404
        assert (
            await client.post(PATH, headers=headers, json={**body, "previous_id": sid})
        ).status_code == 404
        assert (await client.delete(f"{PATH}/{sid}", headers=headers)).status_code == 404
    await _set_kyb(org["tenant_id"], "SUBMITTED")
    denied = await client.get(f"{PATH}/{sid}/candidates", headers=recruiter["headers"])
    assert denied.status_code == 403
    assert len(calls) == 1


async def test_provider_outage_and_expired_access(
    client: Any, mint_token: Any, monkeypatch: Any
) -> None:
    from tests.invariants.test_invariant_07_access_window import _end_window

    org = await _employer(client, mint_token)
    headers = org["headers"]
    body = {"message": "Find Python developers"}
    with monkeypatch.context() as patch:
        _model(patch, _filters(skills=["Python"]))
        created = await client.post(PATH, headers=headers, json=body)
    url = f"{PATH}/{created.json()['id']}/candidates"
    monkeypatch.setattr(get_settings(), "openai_api_key", None)
    failed = await client.post(PATH, headers=headers, json=body)
    assert failed.status_code == 503 and failed.json()["code"] == "ai_search_unavailable"
    assert (await client.get(url, headers=headers)).status_code == 200
    for params in [{"sort": "email"}, {"limit": 101}, {"cursor": "invalid"}]:
        assert (await client.get(url, headers=headers, params=params)).status_code == 422
    await _end_window(org["tenant_id"])
    assert (await client.get(url, headers=headers)).status_code == 402
    assert (await client.get(PATH, headers=headers)).status_code == 402
    assert (await client.post(PATH, headers=headers, json=body)).status_code == 402


async def test_reject_unsafe_plans(client: Any, mint_token: Any, monkeypatch: Any) -> None:
    headers = (await _employer(client, mint_token))["headers"]
    _model(
        monkeypatch,
        _filters(sql="SELECT * FROM users"),
        _filters(min_months=48, max_months=12),
        None,
        _filters(skills=["' OR 1=1 --"], job_title="%"),
    )
    for status in [503, 503, 422, 201]:
        result = await client.post(PATH, headers=headers, json={"message": "Search"})
        assert result.status_code == status, result.text
    page = await client.get(f"{PATH}/{result.json()['id']}/candidates", headers=headers)
    assert page.json()["items"] == []
    assert len((await client.get(PATH, headers=headers)).json()) == 1


async def test_pay_limits_are_rounded_to_steps(
    client: Any, mint_token: Any, monkeypatch: Any
) -> None:
    """Limits anywhere in one step are the same search."""
    headers = (await _employer(client, mint_token))["headers"]
    skill = _token()
    expected = 1_130_000
    candidate = await _candidate(mint_token, skill, months=36, checked=True)
    career = {
        "completed": True,
        "details": {"preferred_salary": expected, "preferred_salary_currency": "INR"},
    }
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text("""
            INSERT INTO candidate_profiles(user_id,career) VALUES (:id, CAST(:career AS jsonb))
            ON CONFLICT (user_id) DO UPDATE SET career=excluded.career
        """),
            {"id": candidate["id"], "career": json.dumps(career)},
        )
    probes = [
        {"max_salary_inr": expected - 1},
        {"max_salary_inr": expected},
        {"min_salary_inr": expected},
        {"min_salary_inr": expected + 1},
        {"min_salary_inr": expected + 1, "max_salary_inr": expected + 1},
    ]
    _model(monkeypatch, *(_filters(skills=[skill], **probe) for probe in probes))
    found, said = [], []
    for _ in probes:
        created = await client.post(PATH, headers=headers, json={"message": "By expected pay"})
        assert created.status_code == 201, created.text
        said.append(created.json()["filters"])
        page = await client.get(f"{PATH}/{created.json()['id']}/candidates", headers=headers)
        found.append(len(page.json()["items"]))
    assert found == [1] * len(probes)
    # The employer is told the limits that were used, not the ones that were typed.
    assert said[0] == said[1] and said[2] == said[3]
    assert (said[4]["min_salary_inr"], said[4]["max_salary_inr"]) == (1_000_001, 1_200_000)

    # A search kept before the limits were rounded is rounded when it is read.
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text("""
            UPDATE employer_searches
               SET filters = filters || '{"min_salary_inr": 1130001, "max_salary_inr": 1130001}'
             WHERE id = :id
        """),
            {"id": created.json()["id"]},
        )
    page = await client.get(f"{PATH}/{created.json()['id']}/candidates", headers=headers)
    assert len(page.json()["items"]) == 1
    kept = (await client.get(PATH, headers=headers)).json()[0]["filters"]
    assert (kept["min_salary_inr"], kept["max_salary_inr"]) == (1_000_001, 1_200_000)
