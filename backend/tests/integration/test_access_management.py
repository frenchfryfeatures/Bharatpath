"""Access management (2026-11-19): staff roles, permissions, scope, the step-up,
and the guards that hold them.

The route table is `tests/invariants/test_admin_console.py`; the catalogue and
the pure rules are `tests/unit/test_staff_permissions.py`. This file is what
needs a database and a running app.

Tests share one database with every other test, which holds many super admins,
so "the last super admin" is proved inside a transaction that is rolled back.
"""

from __future__ import annotations

import re
import time
import uuid
from collections.abc import AsyncIterator
from typing import Any
from urllib.parse import quote

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.core.auth.directory import get_account_directory
from app.core.staff_permissions import GRANTABLE, SYSTEM_ROLES
from tests.conftest import _seed_url, sessions
from tests.integration.test_admin_console import ADMIN, API, REASON, _staff
from tests.integration.test_college import _college

pytestmark = pytest.mark.integration

ACCESS = f"{ADMIN}/access"


def _name() -> str:
    return f"Test role {uuid.uuid4().hex[:10]}"


async def _role_id(client: Any, headers: dict[str, str], key: str) -> str:
    response = await client.get(f"{ACCESS}/roles", headers=headers)
    assert response.status_code == 200, response.text
    return str(next(r["id"] for r in response.json() if r["key"] == key))


async def _custom_role(client: Any, admin: dict[str, Any], permissions: list[str]) -> dict:
    response = await client.post(
        f"{ACCESS}/roles",
        json={"name": _name(), "permissions": permissions},
        headers=admin["headers"],
    )
    assert response.status_code == 201, response.text
    return dict(response.json())


async def _assign(client: Any, admin: dict[str, Any], user_id: Any, **grant: Any) -> Any:
    return await client.post(
        f"{ACCESS}/staff/{user_id}/roles", json=grant, headers=admin["headers"]
    )


async def _audit(action: str, target_id: Any) -> list[dict[str, Any]]:
    async with sessions(_seed_url())() as session:
        rows = await session.execute(
            text(
                "SELECT metadata FROM audit_events WHERE action = :a AND target_id = :t ORDER BY id"
            ),
            {"a": action, "t": str(target_id)},
        )
        return [dict(r[0]) for r in rows.all()]


# --- the caller's own access -----------------------------------------------------------
async def test_me_and_auth_me_say_what_a_member_of_staff_holds(
    client: Any, mint_token: Any
) -> None:
    support = await _staff(mint_token, "SUPPORT_AGENT", roles=("SUPPORT_AGENT", "TAXONOMY_MANAGER"))
    me = await client.get(f"{ACCESS}/me", headers=support["headers"])
    assert me.status_code == 200, me.text
    body = me.json()
    assert {r["key"] for r in body["roles"]} == {"SUPPORT_AGENT", "TAXONOMY_MANAGER"}
    assert "candidate_contact.view" in body["permissions"]
    assert not body["is_super_admin"]

    auth = (await client.get(f"{API}/auth/me", headers=support["headers"])).json()
    # Kept for the portal, which still routes on it.
    assert auth["role"] == "SUPPORT_AGENT"
    assert auth["staff"]["roles"] == ["SUPPORT_AGENT", "TAXONOMY_MANAGER"]

    admin = await _staff(mint_token)
    assert (await client.get(f"{API}/auth/me", headers=admin["headers"])).json()["role"] == (
        "PLATFORM_ADMIN"
    )


# --- inviting ------------------------------------------------------------------------
async def test_a_super_admin_invites_staff_with_roles_and_the_email_goes_last(
    client: Any, mint_token: Any
) -> None:
    admin = await _staff(mint_token)
    kyb = await _role_id(client, admin["headers"], "KYB_REVIEWER")
    email = f"new-staff-{uuid.uuid4().hex[:10]}@example.test"
    sent_before = len(get_account_directory().sent)  # type: ignore[attr-defined]

    response = await client.post(
        f"{ACCESS}/staff",
        json={"email": email, "roles": [{"role_id": kyb}]},
        headers={**admin["headers"], "User-Agent": "pytest-console"},
    )
    assert response.status_code == 201, response.text
    member = response.json()["member"]
    assert response.json()["invitation"] == "SENT"
    assert [r["role_key"] for r in member["roles"]] == ["KYB_REVIEWER"]
    assert "employers.approve_kyb" in member["effective_permissions"]
    sent = get_account_directory().sent[sent_before:]  # type: ignore[attr-defined]
    assert {"pool": "BUSINESS", "email": email, "kind": "INVITE"} in sent

    (row,) = await _audit("staff_invited", member["user_id"])
    assert row["reason"] == REASON["X-Access-Reason"]
    assert row["user_agent"] == "pytest-console"
    assert row["roles"][0]["role_key"] == "KYB_REVIEWER"

    # The invited person signs in and is a KYB reviewer at once.
    headers, _ = mint_token(pool="BUSINESS", email=email)
    queue = await client.get(f"{ADMIN}/kyb/submissions", headers=headers)
    assert queue.status_code == 200, queue.text

    again = await client.post(
        f"{ACCESS}/staff",
        json={"email": email, "roles": [{"role_id": kyb}]},
        headers=admin["headers"],
    )
    assert again.status_code == 409
    assert again.json()["code"] == "staff_already_member"


async def test_a_refused_invitation_emails_nobody(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)
    super_admin = await _role_id(client, admin["headers"], "SUPER_ADMIN")
    sent_before = len(get_account_directory().sent)  # type: ignore[attr-defined]
    response = await client.post(
        f"{ACCESS}/staff",
        json={
            "email": f"x-{uuid.uuid4().hex[:8]}@example.test",
            "roles": [{"role_id": super_admin, "expires_at": "2099-01-01T00:00:00Z"}],
        },
        headers=admin["headers"],
    )
    assert response.status_code == 422
    assert response.json()["code"] == "super_admin_is_unscoped"
    assert len(get_account_directory().sent) == sent_before  # type: ignore[attr-defined]


# --- roles ---------------------------------------------------------------------------
async def test_a_custom_role_grants_on_the_next_request_and_stops_on_the_next(
    client: Any, mint_token: Any
) -> None:
    admin = await _staff(mint_token)
    person = await _staff(mint_token, "CONTENT_MANAGER")
    role = await _custom_role(client, admin, ["dashboard.view", "disputes.view"])
    assert (await client.get(f"{ADMIN}/disputes", headers=person["headers"])).status_code == 403

    assigned = await _assign(client, admin, person["user_id"], role_id=role["id"])
    assert assigned.status_code == 201, assigned.text
    assert (await client.get(f"{ADMIN}/disputes", headers=person["headers"])).status_code == 200

    impact = await client.post(
        f"{ACCESS}/roles/{role['id']}/impact",
        json={"name": role["name"], "permissions": ["dashboard.view", "recordings.listen"]},
        headers=admin["headers"],
    )
    assert impact.json() == {
        "holders": 1,
        "added": ["recordings.listen"],
        "removed": ["disputes.view"],
        "high_risk_added": ["recordings.listen"],
        "refusal": None,
    }

    updated = await client.put(
        f"{ACCESS}/roles/{role['id']}",
        json={"name": role["name"], "permissions": ["dashboard.view"]},
        headers=admin["headers"],
    )
    assert updated.status_code == 200, updated.text
    # No wait for a cache: the change is read on the very next request.
    assert (await client.get(f"{ADMIN}/disputes", headers=person["headers"])).status_code == 403
    (row,) = await _audit("staff_role_updated", role["id"])
    assert row["removed"] == ["disputes.view"] and row["holders_affected"] == 1

    held = await client.post(f"{ACCESS}/roles/{role['id']}/archive", headers=admin["headers"])
    assert held.status_code == 409 and held.json()["code"] == "role_in_use"
    assignment = next(r for r in assigned.json()["roles"] if r["role_id"] == role["id"])
    revoked = await client.post(
        f"{ACCESS}/staff/{person['user_id']}/roles/{assignment['id']}/revoke",
        headers=admin["headers"],
    )
    assert revoked.status_code == 200, revoked.text
    archived = await client.post(f"{ACCESS}/roles/{role['id']}/archive", headers=admin["headers"])
    assert archived.status_code == 200 and archived.json()["status"] == "ARCHIVED"


async def test_a_custom_role_cannot_hold_what_only_super_admin_may(
    client: Any, mint_token: Any
) -> None:
    admin = await _staff(mint_token)
    for permissions, code in (
        (["roles.manage"], "role_permission_super_admin_only"),
        (["candidates.leads"], "role_permission_requires_another"),
        (["not.a_permission"], "role_permission_unknown"),
    ):
        response = await client.post(
            f"{ACCESS}/roles",
            json={"name": _name(), "permissions": permissions},
            headers=admin["headers"],
        )
        assert response.status_code == 422, response.text
        assert response.json()["code"] == code


# --- built-in roles (editable since 2026-12-14) --------------------------------------
@pytest.fixture
async def built_in() -> AsyncIterator[list[str]]:
    """Name the built-in roles a test edits. Tests share one database, so each
    goes back to what the code says, whatever happened."""
    edited: list[str] = []
    yield edited
    async with sessions(_seed_url())() as session, session.begin():
        for key in edited:
            await session.execute(
                text(
                    "DELETE FROM staff_role_permissions WHERE role_id = "
                    "(SELECT id FROM staff_roles WHERE key = :k)"
                ),
                {"k": key},
            )
            await session.execute(
                text("UPDATE staff_roles SET reason_exceptions = '{}' WHERE key = :k"), {"k": key}
            )


async def _edit(client: Any, admin: dict[str, Any], key: str, **changes: Any) -> Any:
    """PUT a role as it stands now, with `changes`."""
    roles = (await client.get(f"{ACCESS}/roles", headers=admin["headers"])).json()
    role = next(r for r in roles if r["key"] == key)
    body = {k: role[k] for k in ("name", "description", "permissions")}
    return await client.put(
        f"{ACCESS}/roles/{role['id']}", json={**body, **changes}, headers=admin["headers"]
    )


async def _stored_rows(key: str) -> int:
    async with sessions(_seed_url())() as session:
        return int(
            await session.scalar(
                text(
                    "SELECT count(*) FROM staff_role_permissions p "
                    "JOIN staff_roles r ON r.id = p.role_id WHERE r.key = :k"
                ),
                {"k": key},
            )
        )


def _default(key: str) -> list[str]:
    return sorted(SYSTEM_ROLES[key].permissions)


async def test_an_edited_built_in_role_takes_effect_on_the_next_request(
    client: Any, mint_token: Any, built_in: list[str]
) -> None:
    built_in.append("CONTENT_MANAGER")
    admin = await _staff(mint_token)
    person = await _staff(mint_token, "CONTENT_MANAGER")
    url = f"{ADMIN}/disputes"
    assert (await client.get(url, headers=person["headers"])).status_code == 403

    wanted = ["dashboard.view", "disputes.view"]
    edited = await _edit(client, admin, "CONTENT_MANAGER", permissions=wanted)
    assert edited.status_code == 200, edited.text
    assert edited.json()["permissions"] == wanted and edited.json()["is_system"] is True
    assert (await client.get(url, headers=person["headers"])).status_code == 200
    member = await client.get(f"{ACCESS}/staff/{person['user_id']}", headers=admin["headers"])
    assert member.json()["effective_permissions"] == wanted

    [event] = (await _audit("staff_role_updated", edited.json()["id"]))[-1:]
    assert event["added"] == ["disputes.view"]
    assert "courses.publish" in event["removed"]


async def test_a_built_in_role_is_never_archived_or_renamed(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)
    role_id = await _role_id(client, admin["headers"], "CONTENT_MANAGER")
    archived = await client.post(f"{ACCESS}/roles/{role_id}/archive", headers=admin["headers"])
    assert archived.status_code == 409 and archived.json()["code"] == "system_role_fixed"
    renamed = await _edit(client, admin, "CONTENT_MANAGER", name="Writers")
    assert renamed.status_code == 409 and renamed.json()["code"] == "system_role_fixed"


async def test_super_admins_permissions_cannot_be_narrowed(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)
    narrowed = await _edit(client, admin, "SUPER_ADMIN", permissions=["dashboard.view"])
    assert narrowed.status_code == 409, narrowed.text
    assert narrowed.json()["code"] == "super_admin_permissions_fixed"
    super_id = await _role_id(client, admin["headers"], "SUPER_ADMIN")
    with pytest.raises(DBAPIError, match="STAFF_ROLE_GUARD"):
        async with sessions(_seed_url())() as session, session.begin():
            await session.execute(
                text("INSERT INTO staff_role_permissions VALUES (:r, 'dashboard.view')"),
                {"r": super_id},
            )


async def test_saving_the_default_set_hands_a_built_in_role_back_to_the_code(
    client: Any, mint_token: Any, built_in: list[str]
) -> None:
    built_in.append("CONTENT_MANAGER")
    admin = await _staff(mint_token)
    narrowed = await _edit(client, admin, "CONTENT_MANAGER", permissions=["dashboard.view"])
    assert narrowed.status_code == 200, narrowed.text
    assert await _stored_rows("CONTENT_MANAGER") == 1
    restored = await _edit(
        client, admin, "CONTENT_MANAGER", permissions=_default("CONTENT_MANAGER")
    )
    assert restored.json()["permissions"] == _default("CONTENT_MANAGER")
    assert await _stored_rows("CONTENT_MANAGER") == 0


async def test_who_holds_a_permission_follows_an_edited_built_in_role(
    client: Any, mint_token: Any, built_in: list[str]
) -> None:
    """Notifications and the taxonomy row policy work it out in SQL."""
    from app.modules.access import service as access_service

    built_in += ["KYB_REVIEWER", "TAXONOMY_MANAGER", "CONTENT_MANAGER"]
    admin = await _staff(mint_token)
    reviewer = await _staff(mint_token, "KYB_REVIEWER")
    curator = await _staff(mint_token, "TAXONOMY_MANAGER")
    writer = await _staff(mint_token, "CONTENT_MANAGER")

    async def sees_suggestions(person: dict[str, Any]) -> bool:
        async with sessions(_seed_url())() as session:
            return bool(
                await session.scalar(
                    text("SELECT taxonomy_staff_can_read(:u)"), {"u": str(person["user_id"])}
                )
            )

    assert await sees_suggestions(curator) and not await sees_suggestions(writer)
    for key, permissions in (
        ("KYB_REVIEWER", set(_default("KYB_REVIEWER")) - {"employers.approve_kyb"}),
        (
            "TAXONOMY_MANAGER",
            {p for p in _default("TAXONOMY_MANAGER") if not p.startswith("catalogues.")},
        ),
        (
            "CONTENT_MANAGER",
            {*_default("CONTENT_MANAGER"), "kyb.view", "employers.approve_kyb", "catalogues.view"},
        ),
    ):
        response = await _edit(client, admin, key, permissions=sorted(permissions))
        assert response.status_code == 200, response.text

    async with sessions(_seed_url())() as session:
        told = set(await access_service.staff_holding(session, permission="employers.approve_kyb"))
    assert writer["user_id"] in told and reviewer["user_id"] not in told
    assert await sees_suggestions(writer) and not await sees_suggestions(curator)


async def test_the_preview_and_the_copy_read_the_edited_role(
    client: Any, mint_token: Any, built_in: list[str]
) -> None:
    built_in.append("CONTENT_MANAGER")
    admin = await _staff(mint_token)
    assert (
        await _edit(client, admin, "CONTENT_MANAGER", permissions=["dashboard.view"])
    ).status_code == 200
    role_id = await _role_id(client, admin["headers"], "CONTENT_MANAGER")
    preview = await client.post(
        f"{ACCESS}/roles/{role_id}/impact",
        json={"name": "Content Manager", "permissions": ["dashboard.view", "courses.view"]},
        headers=admin["headers"],
    )
    assert preview.json()["added"] == ["courses.view"] and preview.json()["removed"] == []
    super_id = await _role_id(client, admin["headers"], "SUPER_ADMIN")
    refused = await client.post(
        f"{ACCESS}/roles/{super_id}/impact",
        json={"name": "Super Admin", "permissions": ["dashboard.view"]},
        headers=admin["headers"],
    )
    assert refused.json()["refusal"] == "super_admin_permissions_fixed"
    copy = await client.post(
        f"{ACCESS}/roles/{role_id}/duplicate", json={"name": _name()}, headers=admin["headers"]
    )
    assert copy.status_code == 201 and copy.json()["permissions"] == ["dashboard.view"]


# --- asking why ----------------------------------------------------------------------
LEADS = f"{ADMIN}/leads/summary"
LEAD_PERMISSIONS = ["candidate_contact.view", "candidates.leads"]


async def _last_sensitive_use(user_id: Any) -> dict[str, Any]:
    async with sessions(_seed_url())() as session:
        return dict(
            await session.scalar(
                text(
                    "SELECT metadata FROM audit_events WHERE action = 'staff_sensitive_access' "
                    "AND actor_id = :u ORDER BY id DESC LIMIT 1"
                ),
                {"u": str(user_id)},
            )
        )


async def test_a_super_admin_is_not_asked_why_and_is_still_audited(
    client: Any, mint_token: Any
) -> None:
    quiet = await _staff(mint_token, reason=False)
    ok = await client.get(LEADS, headers=quiet["headers"])
    assert ok.status_code == 200, ok.text
    row = await _last_sensitive_use(quiet["user_id"])
    assert row["reason"] is None and row["path"] == LEADS

    # Only the question is gone: the authenticator and the recent sign-in stay.
    no_mfa = await _staff(mint_token, reason=False, mfa=False)
    refused = await client.get(LEADS, headers=no_mfa["headers"])
    assert refused.status_code == 403 and refused.json()["code"] == "mfa_required"
    stale, _ = mint_token(
        pool="BUSINESS",
        subject=quiet["subject"],
        email=quiet["email"],
        auth_time=int(time.time()) - 3600,
    )
    refused = await client.post(
        f"{ACCESS}/roles",
        json={"name": _name(), "permissions": ["dashboard.view"]},
        headers=stale,
    )
    assert refused.status_code == 401 and refused.json()["code"] == "reauthentication_required"


async def test_the_box_decides_whether_a_role_is_asked(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)
    asked = await _staff(mint_token, "CONTENT_MANAGER", reason=False)
    not_asked = await _staff(mint_token, "CONTENT_MANAGER", reason=False)
    asking = await _custom_role(client, admin, LEAD_PERMISSIONS)
    assert asking["asks_reason_for"] == LEAD_PERMISSIONS
    silent = await client.post(
        f"{ACCESS}/roles",
        json={"name": _name(), "permissions": LEAD_PERMISSIONS, "asks_reason_for": []},
        headers=admin["headers"],
    )
    assert silent.status_code == 201, silent.text
    assert silent.json()["asks_reason_for"] == []
    for person, role in ((asked, asking), (not_asked, silent.json())):
        granted = await _assign(client, admin, person["user_id"], role_id=role["id"])
        assert granted.status_code == 201, granted.text

    refused = await client.get(LEADS, headers=asked["headers"])
    assert refused.status_code == 403 and refused.json()["code"] == "access_reason_required"
    assert (await client.get(LEADS, headers=not_asked["headers"])).status_code == 200

    # Roles add up: a second one that asks nothing lifts the question.
    await _assign(client, admin, asked["user_id"], role_id=silent.json()["id"])
    assert (await client.get(LEADS, headers=asked["headers"])).status_code == 200


async def test_super_admin_can_be_asked_again_permission_by_permission(
    client: Any, mint_token: Any, built_in: list[str]
) -> None:
    built_in.append("SUPER_ADMIN")
    admin = await _staff(mint_token)
    quiet = await _staff(mint_token, reason=False)
    assert (await client.get(LEADS, headers=quiet["headers"])).status_code == 200

    edited = await _edit(client, admin, "SUPER_ADMIN", asks_reason_for=["candidates.leads"])
    assert edited.status_code == 200, edited.text
    assert edited.json()["asks_reason_for"] == ["candidates.leads"]
    refused = await client.get(LEADS, headers=quiet["headers"])
    assert refused.status_code == 403 and refused.json()["code"] == "access_reason_required"
    history = await client.get(f"{ACCESS}/history", headers=quiet["headers"])
    assert history.status_code == 200, history.text
    [event] = (await _audit("staff_role_updated", edited.json()["id"]))[-1:]
    assert event["reason_asked_added"] == ["candidates.leads"]

    cleared = await _edit(client, admin, "SUPER_ADMIN", asks_reason_for=[])
    assert cleared.status_code == 200
    assert (await client.get(LEADS, headers=quiet["headers"])).status_code == 200


async def test_a_change_that_names_no_boxes_leaves_them_as_they_were(
    client: Any, mint_token: Any
) -> None:
    admin = await _staff(mint_token)
    role = await client.post(
        f"{ACCESS}/roles",
        json={"name": _name(), "permissions": ["resume.download"], "asks_reason_for": []},
        headers=admin["headers"],
    )
    assert role.status_code == 201, role.text
    edited = await client.put(
        f"{ACCESS}/roles/{role.json()['id']}",
        json={"name": role.json()["name"], "permissions": ["resume.download", "candidates.view"]},
        headers=admin["headers"],
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["asks_reason_for"] == []
    unusable = await client.post(
        f"{ACCESS}/roles",
        json={
            "name": _name(),
            "permissions": ["candidates.view"],
            "asks_reason_for": ["candidates.view"],
        },
        headers=admin["headers"],
    )
    assert unusable.status_code == 422
    assert unusable.json()["code"] == "role_reason_not_applicable"


async def test_a_member_of_staff_says_what_they_are_asked_about(
    client: Any, mint_token: Any
) -> None:
    admin = await _staff(mint_token)
    support = await _staff(mint_token, "SUPPORT_AGENT")
    other_admin = await _staff(mint_token)
    for person, expected in ((support, True), (other_admin, False)):
        member = await client.get(f"{ACCESS}/staff/{person['user_id']}", headers=admin["headers"])
        assert ("resume.download" in member.json()["asks_reason_for"]) is expected


async def test_the_stored_check_is_the_catalogue() -> None:
    async with sessions(_seed_url())() as session:
        definition = await session.scalar(
            text(
                "SELECT pg_get_constraintdef(oid) FROM pg_constraint "
                "WHERE conname = 'ck_staff_role_permissions_grantable'"
            )
        )
    stored = set(re.findall(r"'([^']+)'", str(definition)))
    assert stored == GRANTABLE


# --- scope and expiry ----------------------------------------------------------------
async def test_an_organisation_scoped_grant_opens_that_organisation_only(
    client: Any, mint_token: Any
) -> None:
    admin = await _staff(mint_token)
    mine = await _college(client, mint_token)
    other = await _college(client, mint_token)
    person = await _staff(mint_token, "CONTENT_MANAGER")
    role = await _custom_role(client, admin, ["institutes.view"])
    assigned = await _assign(
        client, admin, person["user_id"], role_id=role["id"], scope_tenant_ids=[mine["tenant_id"]]
    )
    assert assigned.status_code == 201, assigned.text

    ok = await client.get(f"{ADMIN}/colleges/{mine['tenant_id']}", headers=person["headers"])
    assert ok.status_code == 200, ok.text
    no = await client.get(f"{ADMIN}/colleges/{other['tenant_id']}", headers=person["headers"])
    assert no.status_code == 403

    me = (await client.get(f"{ACCESS}/me", headers=person["headers"])).json()
    assert "institutes.view" in me["scoped_permissions"]


async def test_a_scope_that_would_grant_nothing_is_refused(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)
    person = await _staff(mint_token, "CONTENT_MANAGER")
    integrity = await _role_id(client, admin["headers"], "INTEGRITY_REVIEWER")
    response = await _assign(
        client, admin, person["user_id"], role_id=integrity, scope_tenant_ids=[str(uuid.uuid4())]
    )
    assert response.status_code == 422 and response.json()["code"] == "scope_grants_nothing"
    past = await _assign(
        client, admin, person["user_id"], role_id=integrity, expires_at="2020-01-01T00:00:00Z"
    )
    assert past.status_code == 422 and past.json()["code"] == "expiry_in_the_past"


# --- the step-up ---------------------------------------------------------------------
async def test_a_sensitive_permission_needs_a_reason_an_authenticator_and_is_audited(
    client: Any, mint_token: Any
) -> None:
    url = f"{ADMIN}/leads/summary"
    quiet = await _staff(mint_token, "SUPPORT_AGENT", reason=False)
    refused = await client.get(url, headers=quiet["headers"])
    assert refused.status_code == 403 and refused.json()["code"] == "access_reason_required"

    no_mfa = await _staff(mint_token, "SUPPORT_AGENT", mfa=False)
    refused = await client.get(url, headers=no_mfa["headers"])
    assert refused.status_code == 403 and refused.json()["code"] == "mfa_required"

    # A reason in Hindi, percent-encoded because a header is Latin-1.
    reason = "उम्मीदवार ने फ़ोन किया"
    headers = {**quiet["headers"], "X-Access-Reason": quote(reason)}
    ok = await client.get(url, headers=headers)
    assert ok.status_code == 200, ok.text
    async with sessions(_seed_url())() as session:
        row = await session.scalar(
            text(
                "SELECT metadata FROM audit_events WHERE action = 'staff_sensitive_access' "
                "AND actor_id = :u ORDER BY id DESC LIMIT 1"
            ),
            {"u": str(quiet["user_id"])},
        )
    assert row["reason"] == reason
    assert row["permissions"] == ["candidates.leads", "candidate_contact.view"]
    assert row["path"] == url and row["route"].endswith("/leads/summary") and row["ip"]


async def test_a_critical_permission_needs_a_recent_sign_in(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)
    stale, _ = mint_token(
        pool="BUSINESS",
        subject=admin["subject"],
        email=admin["email"],
        auth_time=int(time.time()) - 3600,
    )
    response = await client.get(
        f"{ACCESS}/history", headers={**stale, **REASON}
    )  # HIGH: an hour-old sign-in is fine
    assert response.status_code == 200, response.text
    response = await client.post(
        f"{ACCESS}/roles",
        json={"name": _name(), "permissions": ["dashboard.view"]},
        headers={**stale, **REASON},
    )
    assert response.status_code == 401 and response.json()["code"] == "reauthentication_required"


# --- suspending staff, and the rules nobody may break -----------------------------------
async def test_suspending_staff_bites_on_their_next_request_and_ends_their_sessions(
    client: Any, mint_token: Any
) -> None:
    admin = await _staff(mint_token)
    person = await _staff(mint_token, "SUPPORT_AGENT")
    assert (await client.get(f"{ADMIN}/disputes", headers=person["headers"])).status_code == 200
    suspended = await client.post(
        f"{ACCESS}/staff/{person['user_id']}/suspend", headers=admin["headers"]
    )
    assert suspended.status_code == 200 and suspended.json()["status"] == "REVOKED"
    assert suspended.json()["effective_permissions"] == []
    assert (await client.get(f"{ADMIN}/disputes", headers=person["headers"])).status_code == 403
    assert {"pool": "BUSINESS", "subject": person["subject"]} in (
        get_account_directory().signed_out  # type: ignore[attr-defined]
    )

    back = await client.post(
        f"{ACCESS}/staff/{person['user_id']}/reinstate", headers=admin["headers"]
    )
    assert back.status_code == 200 and back.json()["status"] == "ACTIVE"
    assert (await client.get(f"{ADMIN}/disputes", headers=person["headers"])).status_code == 200


async def test_nobody_changes_their_own_access(client: Any, mint_token: Any) -> None:
    admin = await _staff(mint_token)
    me = (await client.get(f"{ACCESS}/staff/{admin['user_id']}", headers=admin["headers"])).json()
    for response in (
        await client.post(f"{ACCESS}/staff/{admin['user_id']}/suspend", headers=admin["headers"]),
        await client.post(
            f"{ACCESS}/staff/{admin['user_id']}/roles/{me['roles'][0]['id']}/revoke",
            headers=admin["headers"],
        ),
    ):
        assert response.status_code == 409 and response.json()["code"] == "staff_self_change"


async def test_the_last_active_super_admin_is_kept_by_the_database() -> None:
    """Every writer, the migrator included. Revoking every super admin's staff
    membership at once must fail on the last of them; so must revoking every
    super admin assignment. Both inside a transaction that rolls back."""
    staff_of_super_admins = """
        FROM staff_role_assignments a JOIN staff_roles r ON r.id = a.role_id
         WHERE r.key = 'SUPER_ADMIN' AND a.revoked_at IS NULL
    """
    for statement in (
        "UPDATE memberships SET status = 'REVOKED' WHERE status = 'ACTIVE' "
        f"AND user_id IN (SELECT a.user_id {staff_of_super_admins})",
        "UPDATE staff_role_assignments SET revoked_at = now() "
        f"WHERE id IN (SELECT a.id {staff_of_super_admins})",
    ):
        with pytest.raises(DBAPIError, match="LAST_SUPER_ADMIN"):
            async with sessions(_seed_url())() as session, session.begin():
                await session.execute(text(statement))


async def test_an_assignment_is_revoked_never_rewritten() -> None:
    async with sessions(_seed_url())() as session:
        assignment = await session.scalar(
            text("SELECT id FROM staff_role_assignments WHERE revoked_at IS NULL LIMIT 1")
        )
    for statement in (
        "UPDATE staff_role_assignments SET expires_at = now() + interval '1 day' WHERE id = :a",
        "UPDATE staff_role_assignments SET scope_tenant_ids = ARRAY[gen_random_uuid()] "
        "WHERE id = :a",
    ):
        with pytest.raises(DBAPIError, match="STAFF_ASSIGNMENT_GUARD"):
            async with sessions(_seed_url())() as session, session.begin():
                await session.execute(text(statement), {"a": str(assignment)})


async def test_kyb_reviewers_told_are_whoever_may_decide(client: Any, mint_token: Any) -> None:
    from app.modules.access import service as access_service

    admin = await _staff(mint_token)
    reviewer = await _staff(mint_token, "KYB_REVIEWER")
    support = await _staff(mint_token, "SUPPORT_AGENT")
    custom = await _staff(mint_token, "CONTENT_MANAGER")
    role = await _custom_role(client, admin, ["kyb.view", "employers.approve_kyb"])
    assert (await _assign(client, admin, custom["user_id"], role_id=role["id"])).status_code == 201

    async with sessions(_seed_url())() as session:
        told = set(await access_service.staff_holding(session, permission="employers.approve_kyb"))
    assert {reviewer["user_id"], custom["user_id"], admin["user_id"]} <= told
    assert support["user_id"] not in told
