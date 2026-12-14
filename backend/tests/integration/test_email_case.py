"""An email address is the same address in any case (2026-12-14).

Cognito hands back the address as it was typed, and keyboards capitalise the
first letter. Every address we store is lower case, so an invitation is found
however the person typed it, and nobody gets a second account.
"""

from __future__ import annotations

import importlib.util
import uuid
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import text

from tests.conftest import _seed_url, sessions
from tests.integration.test_admin_accounts import ADMIN, API, ME, _email, _invited
from tests.integration.test_admin_console import _scalar, _staff
from tests.integration.test_candidate_marketplace import _employer
from tests.integration.test_discount_codes import _checkout, _make
from tests.integration.test_payments import _settle

pytestmark = pytest.mark.integration

MIGRATION = Path(__file__).parents[2] / "alembic" / "versions" / "0038_lower_case_emails.py"


async def _stored(address: str) -> list[str]:
    """Every stored spelling of `address`."""
    async with sessions(_seed_url())() as session:
        rows = await session.execute(
            text("SELECT email FROM users WHERE lower(email) = lower(:e) ORDER BY email"),
            {"e": address},
        )
        return [row[0] for row in rows]


async def _invite(client: Any, employer: dict[str, Any], email: str) -> None:
    added = await client.post(
        f"{API}/employer/team",
        json={"email": email, "role": "EMPLOYER_RECRUITER"},
        headers=employer["headers"],
    )
    assert added.status_code == 201, added.text


async def test_an_invited_colleague_who_types_capitals_still_gets_the_invitation(
    client: Any, mint_token: Any
) -> None:
    employer = await _employer(client, mint_token)
    email = _email()
    await _invite(client, employer, email)

    headers, _ = mint_token(pool="BUSINESS", email=email.capitalize())
    me = await client.get(ME, headers=headers)

    assert me.status_code == 200, me.text
    assert me.json()["role"] == "EMPLOYER_RECRUITER"
    assert await _stored(email) == [email], "one account, not two"


async def test_an_account_made_with_capitals_is_found_by_any_spelling(
    client: Any, mint_token: Any
) -> None:
    admin = await _staff(mint_token)
    email = _email()
    headers, _ = mint_token(pool="CANDIDATE", email=email.upper())
    assert (await client.get(ME, headers=headers)).status_code == 200
    assert await _stored(email) == [email], "stored in lower case"

    again = await client.post(
        f"{API}/admin/accounts/candidates", json={"email": email}, headers=admin["headers"]
    )

    assert again.status_code == 409 and again.json()["code"] == "identity_account_exists"
    assert await _stored(email) == [email], "no second account"


async def test_one_address_cannot_be_two_accounts_by_changing_its_case(
    client: Any, mint_token: Any
) -> None:
    email = _email()
    candidate, _ = mint_token(pool="CANDIDATE", email=email)
    assert (await client.get(ME, headers=candidate)).status_code == 200

    business, _ = mint_token(pool="BUSINESS", email=email.upper())
    refused = await client.get(ME, headers=business)

    assert refused.status_code == 403 and refused.json()["code"] == "account_contact_in_use"


async def test_the_migration_lowers_stored_addresses_and_leaves_a_clashing_pair() -> None:
    spec = importlib.util.spec_from_file_location("lower_case_emails", MIGRATION)
    assert spec is not None and spec.loader is not None
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)

    alone, pair = f"Old-{uuid.uuid4().hex}@Example.test", f"Twice-{uuid.uuid4().hex}@example.test"
    async with sessions(_seed_url())() as session, session.begin():
        for address in (alone, pair, pair.upper()):
            await session.execute(
                text(
                    "INSERT INTO users (id, pool, email, status, locale) "
                    "VALUES (gen_random_uuid(), 'BUSINESS', :e, 'ACTIVE', 'en')"
                ),
                {"e": address},
            )
        await session.execute(text(migration.LOWER_CASE_EMAILS))

    assert await _stored(alone) == [alone.lower()]
    assert sorted(await _stored(pair)) == sorted([pair, pair.upper()]), "left for a person"


# ===========================================================================
# Rows stored with capitals before the rule: found without being rewritten
# ===========================================================================
async def _old_row(email: str, *, pool: str = "CANDIDATE", subject: str | None = None) -> str:
    """An account as older code stored it: capitals and all."""
    async with sessions(_seed_url())() as session, session.begin():
        return str(
            await session.scalar(
                text(
                    "INSERT INTO users (id, pool, email, cognito_sub, status, locale) "
                    "VALUES (gen_random_uuid(), :p, :e, :s, 'ACTIVE', 'en') RETURNING id"
                ),
                {"p": pool, "e": email, "s": subject},
            )
        )


async def _capitalise(user_id: Any) -> str:
    """Store an existing account's address in capitals; returns it in lower case."""
    async with sessions(_seed_url())() as session, session.begin():
        stored = await session.scalar(
            text("UPDATE users SET email = upper(email) WHERE id = :u RETURNING email"),
            {"u": str(user_id)},
        )
    return str(stored).lower()


async def test_an_older_row_with_capitals_is_claimed_at_first_sign_in(
    client: Any, mint_token: Any
) -> None:
    email = _email()
    old = await _old_row(email.capitalize())

    headers, _ = mint_token(pool="CANDIDATE", email=email)
    me = await client.get(ME, headers=headers)

    assert me.status_code == 200 and me.json()["user_id"] == old, me.text
    assert len(await _stored(email)) == 1


async def test_a_new_sign_in_cannot_duplicate_an_older_account(
    client: Any, mint_token: Any
) -> None:
    email = _email()
    await _old_row(email.capitalize(), subject=str(uuid.uuid4()))

    headers, _ = mint_token(pool="CANDIDATE", email=email)
    refused = await client.get(ME, headers=headers)

    assert refused.status_code == 403 and refused.json()["code"] == "account_contact_in_use"
    assert len(await _stored(email)) == 1


async def test_staff_cannot_make_an_account_beside_an_older_one(
    client: Any, mint_token: Any
) -> None:
    admin = await _staff(mint_token)
    email = _email()
    await _old_row(email.capitalize())

    again = await client.post(
        f"{ADMIN}/accounts/candidates", json={"email": email}, headers=admin["headers"]
    )

    assert again.status_code == 409 and again.json()["code"] == "identity_account_exists"
    assert len(await _stored(email)) == 1


async def test_adding_a_colleague_finds_their_older_account(client: Any, mint_token: Any) -> None:
    employer = await _employer(client, mint_token)
    email, subject = _email(), str(uuid.uuid4())
    old = await _old_row(email.capitalize(), pool="BUSINESS", subject=subject)

    await _invite(client, employer, email)

    headers, _ = mint_token(pool="BUSINESS", subject=subject)
    me = await client.get(ME, headers=headers)
    assert me.status_code == 200 and me.json()["user_id"] == old, me.text
    assert len(await _stored(email)) == 1


async def test_a_pair_left_over_goes_to_the_account_that_is_signed_in(
    client: Any, mint_token: Any
) -> None:
    """An unused invitation beside the account the person really uses."""
    employer = await _employer(client, mint_token)
    email, subject = _email(), str(uuid.uuid4())
    await _old_row(email, pool="BUSINESS")
    used = await _old_row(email.capitalize(), pool="BUSINESS", subject=subject)

    await _invite(client, employer, email)

    headers, _ = mint_token(pool="BUSINESS", subject=subject)
    me = await client.get(ME, headers=headers)
    assert me.status_code == 200 and me.json()["user_id"] == used, me.text


async def test_the_invitation_email_for_an_older_row_goes_to_the_lower_case_address(
    client: Any, mint_token: Any
) -> None:
    admin = await _staff(mint_token)
    email = _email()
    await _old_row(email.capitalize(), pool="BUSINESS")

    created = await client.post(
        f"{ADMIN}/accounts/employers",
        json={"owner_email": email, "legal_name": f"Old Row {uuid.uuid4().hex[:6]} Pvt Ltd"},
        headers=admin["headers"],
    )

    assert created.status_code == 201, created.text
    assert _invited("BUSINESS", email), "the pool would register capitals as given"


async def test_inviting_existing_staff_is_refused_whatever_case_they_are_stored_in(
    client: Any, mint_token: Any
) -> None:
    admin = await _staff(mint_token)
    colleague = await _staff(mint_token, "SUPPORT_AGENT")
    email = await _capitalise(colleague["user_id"])
    roles = await client.get(f"{ADMIN}/access/roles", headers=admin["headers"])
    role = next(r for r in roles.json() if r["key"] == "SUPPORT_AGENT")

    again = await client.post(
        f"{ADMIN}/access/staff",
        json={"email": email, "roles": [{"role_id": role["id"]}]},
        headers=admin["headers"],
    )

    assert again.status_code == 409 and again.json()["code"] == "staff_already_member", again.text


@pytest.mark.parametrize("staff_role", ["SUPER_ADMIN", "INTEGRITY_REVIEWER"])
async def test_the_console_finds_an_older_address(
    client: Any, mint_token: Any, staff_role: str
) -> None:
    """One role matches part of an address, the other only the whole of it."""
    staff = await _staff(mint_token, staff_role)
    headers, _ = mint_token(pool="CANDIDATE", email=_email())
    user_id = (await client.get(ME, headers=headers)).json()["user_id"]
    email = await _capitalise(user_id)

    found = await client.get(f"{ADMIN}/candidates", params={"q": email}, headers=staff["headers"])

    assert found.status_code == 200, found.text
    assert [row["id"] for row in found.json()["items"]] == [user_id]


async def test_the_console_finds_an_organisation_by_an_older_member_address(
    client: Any, mint_token: Any
) -> None:
    reviewer = await _staff(mint_token, "KYB_REVIEWER")
    employer = await _employer(client, mint_token)
    owner = await _scalar(
        "SELECT user_id FROM memberships WHERE tenant_id = :t", t=employer["tenant_id"]
    )
    email = await _capitalise(owner)

    found = await client.get(f"{ADMIN}/tenants", params={"q": email}, headers=reviewer["headers"])

    assert found.status_code == 200, found.text
    assert [row["id"] for row in found.json()["items"]] == [employer["tenant_id"]]


async def test_a_discount_use_is_found_by_an_older_payer_address(
    client: Any, mint_token: Any
) -> None:
    admin = await _staff(mint_token)
    code = await _make(client, admin)
    headers, _ = mint_token(pool="CANDIDATE", email=_email())
    user_id = (await client.get(ME, headers=headers)).json()["user_id"]
    checkout = await _checkout(client, {"headers": headers}, code["code"])
    assert checkout.status_code == 201, checkout.text
    assert await _settle(client, checkout.json()["payment_id"]) == "APPLIED"
    email = await _capitalise(user_id)
    url = f"{ADMIN}/discount-codes/{code['id']}/redemptions"

    whole = await client.get(url, params={"q": email}, headers=admin["headers"])
    part = await client.get(url, params={"q": email.split("@")[0]}, headers=admin["headers"])

    assert len(whole.json()["items"]) == 1, whole.text
    assert len(part.json()["items"]) == 1, part.text
