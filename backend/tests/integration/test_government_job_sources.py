from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from app.core.audit import AuditAction
from app.core.models import AuditEvent
from tests.conftest import _seed_url, sessions
from tests.integration.test_admin_console import _staff

pytestmark = pytest.mark.integration

PUBLIC_PATH = "/api/v1/public/government-job-sources"
ADMIN_PATH = "/api/v1/admin/government-job-sources"


async def test_government_job_sources_seed_and_admin_lifecycle(
    client: Any,
    mint_token: Any,
) -> None:
    public_resp = await client.get(PUBLIC_PATH)
    assert public_resp.status_code == 200, public_resp.text
    assert public_resp.headers.get("cache-control") == "no-store"
    seeded = public_resp.json()
    assert len(seeded) >= 106

    assert (await client.get(ADMIN_PATH)).status_code == 401
    support = await _staff(mint_token, "SUPPORT_AGENT")
    assert (await client.get(ADMIN_PATH, headers=support["headers"])).status_code == 403

    admin = await _staff(mint_token, "PLATFORM_ADMIN")
    headers = admin["headers"]

    # Reject non-HTTPS or unknown region
    bad_scheme = await client.post(
        ADMIN_PATH,
        headers=headers,
        json={
            "name": "Insecure Portal",
            "homepage": "http://example.gov.in/jobs",
            "state": "All India",
        },
    )
    assert bad_scheme.status_code == 422

    bad_state = await client.post(
        ADMIN_PATH,
        headers=headers,
        json={
            "name": "Unknown State Portal",
            "homepage": "https://example.gov.in/jobs",
            "state": "Atlantis",
        },
    )
    assert bad_state.status_code == 422

    tag = uuid4().hex[:10]
    homepage = f"https://recruitment-{tag}.gov.in/notices"
    created_resp = await client.post(
        ADMIN_PATH,
        headers=headers,
        json={
            "name": f"Test PSC {tag}",
            "homepage": homepage,
            "state": "Maharashtra",
            "category": "State services",
        },
    )
    assert created_resp.status_code == 201, created_resp.text
    created = created_resp.json()
    source_id = created["id"]
    assert created["enabled"] is True
    assert created["imports_notices"] is False
    assert created["state"] == "Maharashtra"

    # Duplicate homepage -> 409
    dup_resp = await client.post(
        ADMIN_PATH,
        headers=headers,
        json={
            "name": f"Duplicate PSC {tag}",
            "homepage": homepage,
            "state": "All India",
        },
    )
    assert dup_resp.status_code == 409

    # Visible on public directory
    after_create_public = (await client.get(PUBLIC_PATH)).json()
    assert any(row["source_key"] == created["source_key"] for row in after_create_public)

    # Update details
    updated_homepage = f"https://recruitment-{tag}.gov.in/updated-notices"
    update_resp = await client.put(
        f"{ADMIN_PATH}/{source_id}",
        headers=headers,
        json={
            "name": f"Updated PSC {tag}",
            "homepage": updated_homepage,
            "state": "Karnataka",
            "category": None,
        },
    )
    assert update_resp.status_code == 200, update_resp.text
    assert update_resp.json()["name"] == f"Updated PSC {tag}"
    assert update_resp.json()["state"] == "Karnataka"
    assert update_resp.json()["category"] is None

    # 404 on unknown ID
    unknown_id = uuid4()
    assert (
        await client.put(
            f"{ADMIN_PATH}/{unknown_id}",
            headers=headers,
            json={
                "name": "Missing",
                "homepage": f"https://missing-{tag}.gov.in/",
                "state": "All India",
            },
        )
    ).status_code == 404
    assert (await client.delete(f"{ADMIN_PATH}/{unknown_id}", headers=headers)).status_code == 404
    assert (
        await client.post(f"{ADMIN_PATH}/{unknown_id}/restore", headers=headers)
    ).status_code == 404

    # Archive hides from public directory, keeps in admin list
    archive_resp = await client.delete(f"{ADMIN_PATH}/{source_id}", headers=headers)
    assert archive_resp.status_code == 204
    after_archive_public = (await client.get(PUBLIC_PATH)).json()
    assert not any(row["source_key"] == created["source_key"] for row in after_archive_public)
    admin_list = (await client.get(ADMIN_PATH, headers=headers)).json()
    archived_row = next(row for row in admin_list if row["id"] == source_id)
    assert archived_row["enabled"] is False

    # Restore republishes to public directory
    restore_resp = await client.post(f"{ADMIN_PATH}/{source_id}/restore", headers=headers)
    assert restore_resp.status_code == 200, restore_resp.text
    assert restore_resp.json()["enabled"] is True
    after_restore_public = (await client.get(PUBLIC_PATH)).json()
    assert any(row["source_key"] == created["source_key"] for row in after_restore_public)

    # Verify audit trail recorded create, update, archive, restore
    async with sessions(_seed_url())() as session:
        events = list(
            await session.scalars(
                select(AuditEvent)
                .where(
                    AuditEvent.action == AuditAction.GOVERNMENT_JOB_SOURCE_CHANGED,
                    AuditEvent.target_id == str(UUID(source_id)),
                )
                .order_by(AuditEvent.id)
            )
        )
    operations = [event.event_metadata.get("operation") for event in events]
    assert operations == ["create", "update", "archive", "restore"]
