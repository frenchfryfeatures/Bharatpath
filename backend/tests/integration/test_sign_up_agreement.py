"""The box ticked at sign-up is on record: who, when and which words (2026-12-29)."""

from __future__ import annotations

from typing import Any, get_args

import pytest
from sqlalchemy import text

from app.modules.identity.schemas import SignUpAgreementRequest
from app.modules.identity.sign_up_agreement import WORDS
from tests.conftest import _seed_url, sessions

pytestmark = pytest.mark.asyncio

URL = "/api/v1/auth/sign-up-agreement"
SENT = {"version": "2026-12-29", "surface": "APP", "ticked_at": "2026-12-29T10:15:00+05:30"}


async def _rows(subject: str) -> list[Any]:
    async with sessions(_seed_url())() as session:
        result = await session.execute(
            text(
                "SELECT a.actor_role, a.target_type, a.metadata, a.occurred_at "
                "FROM audit_events a JOIN users u ON u.id = a.actor_id "
                "WHERE u.cognito_sub = :sub AND a.action = 'signup_agreement_accepted'"
            ),
            {"sub": subject},
        )
        return list(result)


async def test_a_candidate_tick_is_recorded_once(client: Any, mint_token: Any) -> None:
    headers, subject = mint_token("CANDIDATE")

    first = await client.post(URL, headers=headers, json=SENT)
    again = await client.post(URL, headers=headers, json=SENT | {"surface": "WEB"})

    assert (first.status_code, again.status_code) == (204, 204)
    [row] = await _rows(subject)
    assert row.actor_role == "CANDIDATE"
    assert row.target_type == "user"
    assert row.metadata == {
        "version": "2026-12-29",
        "surface": "APP",
        "ticked_at_device": "2026-12-29T10:15:00+05:30",
    }
    assert row.occurred_at is not None


async def test_a_business_account_is_recorded_before_it_has_an_organisation(
    client: Any, mint_token: Any
) -> None:
    headers, subject = mint_token("BUSINESS")

    sent = await client.post(URL, headers=headers, json={"version": "2026-12-29", "surface": "WEB"})

    assert sent.status_code == 204, sent.text
    [row] = await _rows(subject)
    assert row.actor_role == "BUSINESS"
    assert row.metadata == {"version": "2026-12-29", "surface": "WEB"}


async def test_only_the_signed_in_account_and_only_known_words(
    client: Any, mint_token: Any
) -> None:
    headers, subject = mint_token("CANDIDATE")

    assert (await client.post(URL, json=SENT)).status_code == 401
    unknown = await client.post(URL, headers=headers, json=SENT | {"version": "2001-01-01"})
    # Nobody can be named in the body: the account is the token's.
    other = await client.post(URL, headers=headers, json=SENT | {"user_id": subject})

    assert (unknown.status_code, other.status_code) == (422, 422)
    assert await _rows(subject) == []


async def test_every_version_the_route_takes_has_its_words_for_both_pools() -> None:
    accepted = get_args(SignUpAgreementRequest.model_fields["version"].annotation)

    assert set(accepted) == set(WORDS)
    assert all(set(words) == {"CANDIDATE", "BUSINESS"} for words in WORDS.values())
