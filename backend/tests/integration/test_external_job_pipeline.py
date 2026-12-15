"""Company listings from many sources: one job once, no company already on BharatPath, and
staff control over every listing of a source."""

from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text

from app.core.db import tenant_session
from app.modules.external_jobs import service
from app.modules.external_jobs.adapters import FetchContext
from app.modules.external_jobs.schemas import ImportedJob, SourceInput
from tests.conftest import _seed_url, sessions
from tests.integration.test_admin_console import _staff
from tests.integration.test_candidate_marketplace import _employer
from tests.integration.test_jobs import _set_kyb

pytestmark = pytest.mark.integration

PUBLIC = "/api/v1/public/external-jobs"
ADMIN = "/api/v1/admin/external-jobs"


def letters(tag: str) -> str:
    """A hex tag as letters only: digits in a place name are refused, and a long run of them
    in a skill is dropped as a phone number."""
    return "".join(chr(ord("a") + int(char, 16)) for char in tag)


async def board(
    client: Any,
    headers: dict[str, str],
    company: str,
    provider: str = "greenhouse",
    *,
    name: str | None = None,
    enable: bool = True,
    website: str | None = None,
) -> dict[str, Any]:
    body: dict[str, Any] = {
        "company": company,
        "provider": provider,
        "board": name or f"b{uuid4().hex[:10]}",
    }
    if website:
        body["website"] = website
    created = await client.post(f"{ADMIN}/sources", headers=headers, json=body)
    assert created.status_code == 201, created.text
    source: dict[str, Any] = created.json()
    if enable:
        enabled = await client.patch(
            f"{ADMIN}/sources/{source['id']}", headers=headers, json={"enabled": True}
        )
        assert enabled.status_code == 200, enabled.text
        source = enabled.json()
    return source


def posting(
    external_id: str,
    title: str,
    *,
    locations: tuple[str, ...] = ("Pune, Maharashtra",),
    url: str | None = None,
    requisition: str | None = None,
) -> ImportedJob:
    link = url or f"https://careers.example.com/{uuid4().hex}"
    return ImportedJob(
        external_id=external_id,
        title=title,
        locations=list(locations),
        source_url=link,
        apply_url=link,
        requisition_id=requisition,
    )


async def load(source_id: str, *postings: ImportedJob) -> tuple[int, int]:
    """What a sync does after reading a source: reconcile its listings with this inventory."""
    async with tenant_session(None) as session:
        return await service.apply_snapshot(
            session, UUID(source_id), {item.external_id: item for item in postings}
        )


async def shown(client: Any, tag: str) -> list[dict[str, Any]]:
    response = await client.get(PUBLIC, params={"q": tag, "limit": 50})
    assert response.status_code == 200, response.text
    items: list[dict[str, Any]] = response.json()["items"]
    return items


async def listings(
    client: Any, headers: dict[str, str], source_id: str, **params: Any
) -> dict[str, Any]:
    response = await client.get(
        f"{ADMIN}/sources/{source_id}/jobs", headers=headers, params={"limit": 100, **params}
    )
    assert response.status_code == 200, response.text
    page: dict[str, Any] = response.json()
    return page


async def only_listing(client: Any, headers: dict[str, str], source_id: str) -> dict[str, Any]:
    [item] = (await listings(client, headers, source_id))["items"]
    return item


# -- one job, once ---------------------------------------------------------------


async def test_the_same_job_from_two_sources_is_shown_once(client: Any, mint_token: Any) -> None:
    headers = (await _staff(mint_token))["headers"]
    tag = uuid4().hex[:10]
    company = f"Dupe {tag}"
    first = await board(client, headers, company, "greenhouse")
    second = await board(client, headers, company, "lever")
    title = f"Backend Engineer {tag}"
    await load(first["id"], posting("1", title, locations=("Pune, Maharashtra",)))
    await load(second["id"], posting("9", f"{title} (m/f/d)", locations=("Pune",)))

    [visible] = await shown(client, tag)
    winner = await only_listing(client, headers, first["id"])
    loser = await only_listing(client, headers, second["id"])
    assert visible["id"] == winner["id"]
    assert (winner["status"], loser["status"]) == ("live", "duplicate")
    assert loser["duplicate_of"] == winner["id"]
    assert (await client.get(f"{PUBLIC}/{loser['id']}")).status_code == 404
    assert (await client.post(f"{PUBLIC}/{loser['id']}/apply-click")).status_code == 404

    # What staff call live is what the public sees, and nothing else.
    assert (await listings(client, headers, first["id"]))["counts"] == {"live": 1}
    assert (await listings(client, headers, second["id"]))["counts"] == {"duplicate": 1}

    # The winner leaves: the other listing, no longer a duplicate of anything shown, returns.
    await client.patch(f"{ADMIN}/sources/{first['id']}", headers=headers, json={"enabled": False})
    [now_visible] = await shown(client, tag)
    assert now_visible["id"] == loser["id"]

    # It comes back with a fresh read, and is first again.
    await client.patch(f"{ADMIN}/sources/{first['id']}", headers=headers, json={"enabled": True})
    await load(first["id"], posting("1", title, locations=("Pune, Maharashtra",)))
    [again] = await shown(client, tag)
    assert again["id"] == winner["id"]


async def test_the_same_apply_page_from_two_sources_of_one_company_is_one_job(
    client: Any, mint_token: Any
) -> None:
    headers = (await _staff(mint_token))["headers"]
    tag = uuid4().hex[:10]
    company = f"Same Page {tag}"
    first = await board(client, headers, company, "greenhouse")
    second = await board(client, headers, company, "lever")
    link = f"https://careers.example.com/{tag}/role"
    await load(first["id"], posting("1", f"Analyst {tag}", url=link))
    # A different title and city, the same page: still the same job.
    await load(
        second["id"], posting("/job/x", f"Business Analyst {tag}", locations=("Delhi",), url=link)
    )
    assert len(await shown(client, tag)) == 1


async def test_two_companies_sharing_one_apply_page_are_not_merged(
    client: Any, mint_token: Any
) -> None:
    headers = (await _staff(mint_token))["headers"]
    tag = uuid4().hex[:10]
    link = f"https://staffing.example.com/{tag}/apply"
    for name in ("Alpha", "Beta"):
        source = await board(client, headers, f"{name} {tag}")
        await load(source["id"], posting("1", f"{name} role {tag}", url=link))
    assert len(await shown(client, tag)) == 2


async def test_two_openings_with_one_title_in_one_source_are_two_jobs(
    client: Any, mint_token: Any
) -> None:
    headers = (await _staff(mint_token))["headers"]
    tag = uuid4().hex[:10]
    source = await board(client, headers, f"Twin {tag}")
    await load(
        source["id"],
        posting("1", f"Associate {tag}"),
        posting("2", f"Associate {tag}"),
    )
    assert len(await shown(client, tag)) == 2


async def test_a_listing_staff_wrote_wins_over_one_that_was_read(
    client: Any, mint_token: Any
) -> None:
    headers = (await _staff(mint_token))["headers"]
    tag = uuid4().hex[:10]
    company = f"Manual First {tag}"
    read = await board(client, headers, company, "greenhouse")
    written = await board(client, headers, company, "lever")
    title = f"Accountant {tag}"
    await load(read["id"], posting("1", title))
    created = await client.post(
        f"{ADMIN}/sources/{written['id']}/jobs",
        headers=headers,
        json={
            "title": title,
            "locations": ["Pune, Maharashtra"],
            "apply_url": f"https://careers.example.com/{tag}/written",
        },
    )
    assert created.status_code == 201, created.text
    [visible] = await shown(client, tag)
    assert visible["id"] == created.json()["id"]
    assert (await only_listing(client, headers, read["id"]))["status"] == "duplicate"


# -- companies already on BharatPath ---------------------------------------------


async def test_a_company_already_approved_as_an_employer_is_not_read_or_shown(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    headers = (await _staff(mint_token))["headers"]
    employer = await _employer(client, mint_token)
    name = employer["name"].removesuffix(" Pvt Ltd")
    await _set_kyb(employer["tenant_id"], "SUBMITTED")  # not approved yet

    source = await board(client, headers, name, website=None)
    assert source["blocked"] is False
    await load(source["id"], posting("1", f"{name} analyst"))
    assert len(await shown(client, name)) == 1

    # Approval arrives. The next check (every two minutes, and before every nightly read)
    # takes the board down.
    await _set_kyb(employer["tenant_id"], "APPROVED")
    await service.reconcile_employers()
    blocked = (await client.get(f"{ADMIN}/sources", headers=headers)).json()
    [row] = [item for item in blocked if item["id"] == source["id"]]
    assert row["blocked"] is True and "approved employer" in row["blocked_by"]
    assert await shown(client, name) == []
    assert (await only_listing(client, headers, source["id"]))["status"] == "blocked"
    assert (
        await client.post(f"{ADMIN}/sources/{source['id']}/sync", headers=headers)
    ).status_code == 409

    # And it is not read: the source is never fetched.
    calls: list[str] = []

    async def fetched(config: SourceInput, *, ctx: object = None) -> list[ImportedJob]:
        calls.append(config.board)
        return []

    monkeypatch.setattr(service, "fetch_jobs", fetched)
    await service.sync_source(UUID(source["id"]))
    assert calls == []

    # A board added after the approval is blocked on arrival, in bulk too.
    again = await client.post(
        f"{ADMIN}/sources",
        headers=headers,
        json={"company": name.upper(), "provider": "lever", "board": f"x{uuid4().hex[:8]}"},
    )
    assert again.json()["blocked"] is True
    imported = await client.post(
        f"{ADMIN}/sources/import",
        headers=headers,
        json={
            "enable_api_boards": True,
            "sites": [
                {"company": f"{name} India", "url": f"https://jobs.lever.co/i{uuid4().hex[:8]}"}
            ],
        },
    )
    assert imported.json() == {"created": 1, "existing": 0, "enabled": 0, "blocked": 1}

    # Staff may say it is a different company with the same name; then it is read again.
    override = await client.patch(
        f"{ADMIN}/sources/{source['id']}", headers=headers, json={"employer_match": "different"}
    )
    assert override.json()["blocked"] is False and override.json()["employer_match"] == "different"
    await service.reconcile_employers()  # the override survives the periodic check
    assert (await client.get(f"{ADMIN}/sources", headers=headers)).status_code == 200
    monkeypatch.undo()
    await load(source["id"], posting("1", f"{name} analyst"))
    assert len(await shown(client, name)) == 1

    # ...and back to comparing names.
    back = await client.patch(
        f"{ADMIN}/sources/{source['id']}", headers=headers, json={"employer_match": "auto"}
    )
    assert back.json()["blocked"] is True
    assert await shown(client, name) == []


async def test_a_company_stops_being_blocked_when_its_employer_account_is_not_approved(
    client: Any, mint_token: Any
) -> None:
    headers = (await _staff(mint_token))["headers"]
    employer = await _employer(client, mint_token)  # approved
    name = employer["name"].removesuffix(" Pvt Ltd")
    source = await board(client, headers, name)
    assert source["blocked"] is True
    await _set_kyb(employer["tenant_id"], "REJECTED")
    await service.reconcile_employers()
    [row] = [
        item
        for item in (await client.get(f"{ADMIN}/sources", headers=headers)).json()
        if item["id"] == source["id"]
    ]
    assert row["blocked"] is False
    # Its listings stay closed until the board is read afresh.
    assert await shown(client, name) == []


async def test_a_company_matching_an_approved_employers_website_is_blocked(
    client: Any, mint_token: Any
) -> None:
    headers = (await _staff(mint_token))["headers"]
    tag = letters(uuid4().hex[:10])
    employer = await _employer(client, mint_token)
    # `employers` is under row-level security: set its website as the migrator.
    async with sessions(_seed_url())() as session, session.begin():
        await session.execute(
            text("UPDATE employers SET website = :w WHERE tenant_id = :t"),
            {"w": f"https://www.{tag}.example.com", "t": employer["tenant_id"]},
        )
    source = await board(
        client,
        headers,
        f"Entirely Different Name {tag}",
        website=f"https://careers.{tag}.example.com/jobs",
    )
    assert source["blocked"] is True and "website" in source["blocked_by"]


async def test_board_names_are_one_board_whatever_their_case(client: Any, mint_token: Any) -> None:
    headers = (await _staff(mint_token))["headers"]
    name = f"Mixed{uuid4().hex[:8]}"
    await board(client, headers, f"Case {name}", "lever", name=name)
    duplicate = await client.post(
        f"{ADMIN}/sources",
        headers=headers,
        json={"company": f"Case {name}", "provider": "lever", "board": name.lower()},
    )
    assert duplicate.status_code == 409


# -- staff manage the listings of one source ---------------------------------------

NEW = {
    "title": "Field Executive",
    "locations": ["Lucknow, Uttar Pradesh"],
    "apply_url": "https://careers.example.com/field-executive",
}


async def test_staff_can_create_read_change_and_remove_a_sources_listings(
    client: Any, mint_token: Any
) -> None:
    headers = (await _staff(mint_token))["headers"]
    tag = uuid4().hex[:10]
    source = await board(client, headers, f"Crud {tag}", "lever")
    base = f"{ADMIN}/sources/{source['id']}/jobs"
    title = f"Field Executive {tag}"

    # Only jobs in India, and only the company's own links.
    abroad = await client.post(
        base, headers=headers, json={**NEW, "title": title, "locations": ["London, UK"]}
    )
    assert abroad.status_code == 422 and abroad.json()["code"] == "location_not_in_india"
    other_board = await client.post(
        base,
        headers=headers,
        json={**NEW, "title": title, "apply_url": "https://www.linkedin.com/jobs/view/1"},
    )
    assert other_board.status_code == 422 and other_board.json()["code"] == "invalid_link"
    insecure = await client.post(
        base, headers=headers, json={**NEW, "title": title, "apply_url": "http://x.example.com/a"}
    )
    assert insecure.status_code == 422

    # Create
    created = await client.post(
        base,
        headers=headers,
        json={**NEW, "title": title, "description": "Visit shops.", "skills": ["Sales"]},
    )
    assert created.status_code == 201, created.text
    job = created.json()
    assert job["origin"] == "manual" and job["status"] == "live"
    assert job["external_id"].startswith("manual-") and job["admin_edited"] is True
    assert [item["id"] for item in await shown(client, tag)] == [job["id"]]
    assert (await shown(client, tag))[0]["company"] == f"Crud {tag}"

    # Read
    detail = await client.get(f"{base}/{job['id']}", headers=headers)
    assert detail.status_code == 200
    assert detail.json()["description"] == "Visit shops." and detail.json()["skills"] == ["Sales"]

    # Update: any city of India
    changed = await client.patch(
        f"{base}/{job['id']}",
        headers=headers,
        json={"title": f"Senior {title}", "locations": ["Jorhat, Assam"], "work_mode": "ONSITE"},
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["title"] == f"Senior {title}"
    assert changed.json()["locations"] == ["Jorhat, Assam"]
    [public] = await shown(client, tag)
    assert public["title"] == f"Senior {title}" and public["locations"] == ["Jorhat, Assam"]
    for body in ({}, {"title": None}, {"locations": ["Paris, France"]}, {"nonsense": 1}):
        refused = await client.patch(f"{base}/{job['id']}", headers=headers, json=body)
        assert refused.status_code == 422, body

    # An age or gender restriction holds the listing for a reviewer, whoever typed it.
    held = await client.patch(
        f"{base}/{job['id']}",
        headers=headers,
        json={"description": "Candidates aged 25 to 30 only"},
    )
    assert held.json()["status"] == "held"
    assert await shown(client, tag) == []
    cleared = await client.patch(
        f"{base}/{job['id']}", headers=headers, json={"description": "Visit shops."}
    )
    assert cleared.json()["status"] == "live"

    # Delete, and everything that points at it stops: it is removed, not erased.
    assert (await client.delete(f"{base}/{job['id']}", headers=headers)).status_code == 204
    assert (await client.delete(f"{base}/{job['id']}", headers=headers)).status_code == 204
    assert await shown(client, tag) == []
    assert (await client.get(f"{PUBLIC}/{job['id']}")).status_code == 404
    gone = await listings(client, headers, source["id"], status="deleted")
    assert [row["id"] for row in gone["items"]] == [job["id"]]
    assert (
        await client.patch(f"{base}/{job['id']}", headers=headers, json={"title": "x" * 3})
    ).status_code == 404

    # Restore
    restored = await client.post(f"{base}/{job['id']}/restore", headers=headers)
    assert restored.status_code == 200 and restored.json()["status"] == "live"
    assert len(await shown(client, tag)) == 1

    # Nothing of another source's is reachable through this one.
    elsewhere = await board(client, headers, f"Elsewhere {tag}", "lever")
    other = await client.post(
        f"{ADMIN}/sources/{elsewhere['id']}/jobs",
        headers=headers,
        json={**NEW, "title": f"Other {tag}"},
    )
    stray = await client.get(f"{base}/{other.json()['id']}", headers=headers)
    assert stray.status_code == 404
    assert (await client.delete(f"{base}/{other.json()['id']}", headers=headers)).status_code == 404
    assert (await client.get(f"{ADMIN}/sources/{uuid4()}/jobs", headers=headers)).status_code == 404


async def test_the_admin_forms_full_save_with_empty_optional_fields_is_accepted(
    client: Any, mint_token: Any
) -> None:
    """The listing form always sends every field, `null` for the empty optional ones."""
    headers = (await _staff(mint_token))["headers"]
    tag = uuid4().hex[:10]
    source = await board(client, headers, f"Form {tag}", "ashby")
    base = f"{ADMIN}/sources/{source['id']}/jobs"
    everything = {
        "title": f"Store Manager {tag}",
        "locations": ["Ujjain, Madhya Pradesh"],
        "apply_url": "https://careers.example.com/store-manager",
        "source_url": None,
        "description": "",
        "work_mode": None,
        "employment_type": None,
        "department": None,
        "experience_min_years": None,
        "experience_max_years": None,
        "valid_through": None,
        "skills": [],
    }
    created = await client.post(base, headers=headers, json=everything)
    assert created.status_code == 201, created.text
    job = created.json()
    assert job["source_url"] == everything["apply_url"]

    # Saving the same form again, and then with a new apply link and the page still empty.
    again = await client.patch(f"{base}/{job['id']}", headers=headers, json=everything)
    assert again.status_code == 200, again.text
    moved = await client.patch(
        f"{base}/{job['id']}",
        headers=headers,
        json={**everything, "apply_url": "https://careers.example.com/store-manager-2"},
    )
    assert moved.status_code == 200, moved.text
    assert moved.json()["source_url"] == "https://careers.example.com/store-manager-2"
    assert [item["id"] for item in await shown(client, tag)] == [job["id"]]

    # An imported listing edited through the form keeps a usable page address too.
    await load(
        source["id"],
        posting(f"imp-{tag}", f"Analyst {tag}", locations=("Pune, Maharashtra, India",)),
    )
    [imported] = [
        item
        for item in (await listings(client, headers, source["id"]))["items"]
        if item["origin"] == "import"
    ]
    form = {**everything, "title": f"Analyst II {tag}", "apply_url": imported["apply_url"]}
    saved = await client.patch(f"{base}/{imported['id']}", headers=headers, json=form)
    assert saved.status_code == 200, saved.text
    assert saved.json()["source_url"] == imported["apply_url"]
    assert saved.json()["admin_edited"] is True


async def test_a_sources_listings_are_paged_filtered_and_counted(
    client: Any, mint_token: Any
) -> None:
    headers = (await _staff(mint_token))["headers"]
    tag = uuid4().hex[:10]
    source = await board(client, headers, f"Paged {tag}", "lever")
    base = f"{ADMIN}/sources/{source['id']}/jobs"
    ids = []
    for index in range(5):
        created = await client.post(
            base,
            headers=headers,
            json={
                **NEW,
                "title": f"Role {index} {tag}",
                "apply_url": f"https://careers.example.com/{tag}/{index}",
            },
        )
        ids.append(created.json()["id"])
    await client.delete(f"{base}/{ids[0]}", headers=headers)

    first = await listings(client, headers, source["id"], limit=2)
    assert len(first["items"]) == 2 and first["next_cursor"]
    assert first["counts"] == {"live": 4, "deleted": 1} and first["total"] == 5
    seen = [row["id"] for row in first["items"]]
    cursor = first["next_cursor"]
    while cursor:
        page = await listings(client, headers, source["id"], limit=2, cursor=cursor)
        seen += [row["id"] for row in page["items"]]
        cursor = page["next_cursor"]
    assert sorted(seen) == sorted(ids) and len(set(seen)) == 5

    live = await listings(client, headers, source["id"], status="live")
    assert live["total"] == 4 and {row["status"] for row in live["items"]} == {"live"}
    found = await listings(client, headers, source["id"], q="Role 3")
    assert [row["title"] for row in found["items"]] == [f"Role 3 {tag}"]
    bad = await client.get(f"{base}?cursor=not-a-cursor", headers=headers)
    assert bad.status_code == 422 and bad.json()["code"] == "invalid_cursor"


async def test_a_sync_neither_overwrites_staff_edits_nor_brings_back_removed_listings(
    client: Any, mint_token: Any
) -> None:
    headers = (await _staff(mint_token))["headers"]
    tag = uuid4().hex[:10]
    source = await board(client, headers, f"Sync {tag}", "greenhouse")
    base = f"{ADMIN}/sources/{source['id']}/jobs"
    one, two = f"One {tag}", f"Two {tag}"
    await load(source["id"], posting("1", one), posting("2", two))
    by_title = {
        row["title"]: row for row in (await listings(client, headers, source["id"]))["items"]
    }
    manual = (
        await client.post(base, headers=headers, json={**NEW, "title": f"Manual {tag}"})
    ).json()

    edited = await client.patch(
        f"{base}/{by_title[one]['id']}", headers=headers, json={"title": f"Edited {tag}"}
    )
    assert edited.json()["admin_edited"] is True and edited.json()["origin"] == "import"
    await client.delete(f"{base}/{by_title[two]['id']}", headers=headers)

    # The source still lists both, with new words for the first.
    await load(source["id"], posting("1", f"Source changed {tag}"), posting("2", two))
    assert (await client.get(f"{base}/{by_title[one]['id']}", headers=headers)).json()[
        "title"
    ] == f"Edited {tag}"
    assert (await client.get(f"{base}/{by_title[two]['id']}", headers=headers)).json()[
        "status"
    ] == "deleted"
    assert (await client.get(f"{base}/{manual['id']}", headers=headers)).json()["status"] == "live"
    assert sorted(item["title"] for item in await shown(client, tag)) == sorted(
        [f"Edited {tag}", f"Manual {tag}"]
    )

    # The source drops the first: that closes it. The listing staff wrote is not in any inventory.
    await load(source["id"], posting("2", two))
    assert (await client.get(f"{base}/{by_title[one]['id']}", headers=headers)).json()[
        "status"
    ] == "closed"
    assert (await client.get(f"{base}/{manual['id']}", headers=headers)).json()["status"] == "live"

    # Pausing the source takes down what was read, and the listing staff wrote with it
    # (nothing of the source is shown), but only what was read waits for a new read.
    await client.patch(f"{ADMIN}/sources/{source['id']}", headers=headers, json={"enabled": False})
    assert await shown(client, tag) == []
    await client.patch(f"{ADMIN}/sources/{source['id']}", headers=headers, json={"enabled": True})
    assert [item["title"] for item in await shown(client, tag)] == [f"Manual {tag}"]


# -- ids that change ---------------------------------------------------------------


async def test_a_posting_whose_id_changed_keeps_its_row_and_so_its_links_and_clicks(
    client: Any, mint_token: Any
) -> None:
    headers = (await _staff(mint_token))["headers"]
    tag = uuid4().hex[:10]
    source = await board(client, headers, f"Rekey {tag}")
    await load(source["id"], posting("/job/Pune/Analyst_R1", f"Analyst {tag}", requisition="R1"))
    before = await only_listing(client, headers, source["id"])
    assert (await client.post(f"{PUBLIC}/{before['id']}/apply-click")).status_code == 204

    # Moved to Mumbai, and its URL (which holds the city) changed with it.
    await load(
        source["id"],
        posting(
            "/job/Mumbai/Analyst_R1",
            f"Analyst {tag}",
            locations=("Mumbai, Maharashtra",),
            requisition="R1",
        ),
    )
    after = await only_listing(client, headers, source["id"])
    assert after["id"] == before["id"] and after["external_id"] == "/job/Mumbai/Analyst_R1"
    assert after["status"] == "live" and after["locations"] == ["Mumbai, Maharashtra"]
    assert (await client.post(f"{PUBLIC}/{before['id']}/apply-click")).status_code == 204


async def test_an_ambiguous_requisition_is_not_guessed(client: Any, mint_token: Any) -> None:
    headers = (await _staff(mint_token))["headers"]
    tag = uuid4().hex[:10]
    source = await board(client, headers, f"Ambiguous {tag}")
    await load(source["id"], posting("/job/Pune/A_R9", f"Analyst {tag}", requisition="R9"))
    await load(
        source["id"],
        posting("/job/Delhi/A_R9", f"Analyst {tag}", locations=("Delhi",), requisition="R9"),
        posting(
            "/job/Noida/A_R9",
            f"Analyst {tag}",
            locations=("Noida, Uttar Pradesh",),
            requisition="R9",
        ),
    )
    page = await listings(client, headers, source["id"])
    assert page["counts"] == {"live": 2, "closed": 1}


# -- the cities --------------------------------------------------------------------


async def test_staff_can_teach_the_system_a_city_and_take_it_back(
    client: Any, mint_token: Any
) -> None:
    headers = (await _staff(mint_token))["headers"]
    tag = uuid4().hex[:10]
    town = f"Teston{letters(tag)}"
    source = await board(client, headers, f"Places {tag}", "lever")
    base = f"{ADMIN}/sources/{source['id']}/jobs"
    bare = {**NEW, "title": f"Driver {tag}", "locations": [town]}

    assert (await client.post(base, headers=headers, json=bare)).status_code == 422
    added = await client.post(f"{ADMIN}/places", headers=headers, json={"name": town})
    assert added.status_code == 201 and added.json()["origin"] == "staff"
    listed = await client.get(f"{ADMIN}/places", headers=headers, params={"q": town})
    assert [row["name"] for row in listed.json()["items"]] == [town]
    assert (await client.post(base, headers=headers, json=bare)).status_code == 201

    removed = await client.delete(f"{ADMIN}/places/{added.json()['name_key']}", headers=headers)
    assert removed.status_code == 204
    assert (
        await client.delete(f"{ADMIN}/places/{added.json()['name_key']}", headers=headers)
    ).status_code == 404
    refused = await client.post(
        f"{ADMIN}/places", headers=headers, json={"name": "Sector 9 PIN 4400"}
    )
    assert refused.status_code == 422


async def test_a_sync_remembers_the_cities_it_saw_and_reports_what_it_skipped(
    client: Any, mint_token: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    headers = (await _staff(mint_token))["headers"]
    tag = uuid4().hex[:10]
    learned = f"Learn{letters(tag)}"
    source = await board(client, headers, f"Run {tag}", "greenhouse")

    async def fetched(config: SourceInput, *, ctx: FetchContext) -> list[ImportedJob]:
        ctx.learned[learned.lower()] = learned
        ctx.skipped = 3
        ctx.unmatched["Nowhereville"] += 2
        return [posting("1", f"Runner {tag}", locations=(f"{learned}, Goa",))]

    monkeypatch.setattr(service, "fetch_jobs", fetched)
    await service.sync_source(UUID(source["id"]))
    async with tenant_session(None) as session:
        [run, *_] = await service.run_history(session, UUID(source["id"]))
    assert run.error is None and run.found == 1
    assert run.skipped == 3 and run.unmatched == ["Nowhereville"]
    places = await client.get(f"{ADMIN}/places", headers=headers, params={"q": learned})
    assert [(row["name"], row["origin"]) for row in places.json()["items"]] == [
        (learned, "learned")
    ]
    assert len(await shown(client, tag)) == 1
