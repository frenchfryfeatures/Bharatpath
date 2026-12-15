"""Lever, Ashby, SmartRecruiters, Recruitee and Greenhouse, read from real (trimmed)
responses saved in `tests/fixtures/external_jobs`, plus the India rules they share."""

import copy
import json
from pathlib import Path
from typing import Any

import httpx
import pytest

from app.modules.external_jobs import adapters
from app.modules.external_jobs.adapters import FetchContext
from app.modules.external_jobs.schemas import CareerSiteLink, SourceInput

FIXTURES = Path(__file__).parent.parent / "fixtures" / "external_jobs"


def fixture(name: str) -> Any:
    return json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))


def client(handler: Any) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def source(provider: str, board: str = "acme") -> SourceInput:
    return SourceInput(company="Acme", provider=provider, board=board)  # type: ignore[arg-type]


# -- Lever --------------------------------------------------------------------


async def test_lever_reads_india_postings_from_the_public_json() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.host == "api.lever.co"
        assert request.url.path == "/v0/postings/acme"
        return httpx.Response(200, json=fixture("lever"))

    ctx = FetchContext()
    async with client(handler) as http:
        jobs = await adapters.lever(http, source("lever"), ctx)
    assert len(jobs) == 2
    job = jobs[0]
    assert job.source_url.startswith("https://jobs.lever.co/meesho/")
    assert job.apply_url.startswith("https://jobs.lever.co/meesho/")
    assert job.work_mode == "ONSITE"
    assert job.posted_at is not None and job.posted_at.year == 2025
    assert job.description and job.locations
    assert ctx.learned, "the cities Lever said are in India are remembered"


async def test_lever_falls_back_to_the_eu_host_when_the_account_is_there() -> None:
    hosts: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        hosts.append(request.url.host)
        if request.url.host == "api.lever.co":
            return httpx.Response(404, json={"ok": False})
        return httpx.Response(200, json=fixture("lever"))

    async with client(handler) as http:
        jobs = await adapters.lever(http, source("lever"), FetchContext())
    assert hosts == ["api.lever.co", "api.eu.lever.co"] and len(jobs) == 2


async def test_lever_reports_a_board_that_does_not_exist() -> None:
    async with client(lambda _: httpx.Response(404)) as http:
        with pytest.raises(adapters.IngestError, match="no job board"):
            await adapters.lever(http, source("lever"), FetchContext())


async def test_lever_leaves_out_postings_outside_india() -> None:
    rows = fixture("lever")
    abroad = copy.deepcopy(rows[0])
    abroad.update(id="abroad-1", country="US")
    abroad["categories"] = {**abroad["categories"], "location": "Austin, Texas", "allLocations": []}

    async with client(lambda _: httpx.Response(200, json=[*rows, abroad])) as http:
        ctx = FetchContext()
        jobs = await adapters.lever(http, source("lever"), ctx)
    assert "abroad-1" not in {job.external_id for job in jobs}
    assert ctx.skipped == 1


async def test_a_link_to_another_job_board_is_never_the_apply_link() -> None:
    rows = fixture("lever")
    rows[0]["applyUrl"] = "https://www.linkedin.com/jobs/view/123"
    rows[1]["hostedUrl"] = "https://www.naukri.com/job/456"
    rows[1]["applyUrl"] = "https://www.naukri.com/job/456"

    async with client(lambda _: httpx.Response(200, json=rows)) as http:
        ctx = FetchContext()
        jobs = await adapters.lever(http, source("lever"), ctx)
    assert len(jobs) == 1, "a posting whose own page is another job board is left out"
    assert jobs[0].apply_url == jobs[0].source_url, "a foreign apply link falls back to the listing"
    assert ctx.skipped == 1


# -- Ashby --------------------------------------------------------------------


async def test_ashby_reads_india_postings_and_ignores_unlisted_ones() -> None:
    payload = fixture("ashby")
    hidden = copy.deepcopy(payload["jobs"][0])
    hidden.update(id="unlisted-1", isListed=False)
    payload["jobs"].append(hidden)

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/posting-api/job-board/acme"
        return httpx.Response(200, json=payload)

    async with client(handler) as http:
        jobs = await adapters.ashby(http, source("ashby"), FetchContext())
    assert len(jobs) == 2
    assert "unlisted-1" not in {job.external_id for job in jobs}
    assert jobs[0].employment_type == "Full time"
    assert jobs[0].work_mode == "ONSITE"
    assert any("Delhi" in place for place in jobs[0].locations)


async def test_ashby_uses_the_postings_own_country_not_a_city_list() -> None:
    payload = fixture("ashby")
    abroad = copy.deepcopy(payload["jobs"][0])
    abroad.update(id="us-1", location="Delhi")  # a city name that exists in India...
    abroad["address"] = {"postalAddress": {"addressCountry": "United States"}}
    payload["jobs"].append(abroad)  # ...but this one says it is in the United States

    async with client(lambda _: httpx.Response(200, json=payload)) as http:
        jobs = await adapters.ashby(http, source("ashby"), FetchContext())
    assert "us-1" not in {job.external_id for job in jobs}


# -- SmartRecruiters ------------------------------------------------------------


def smartrecruiters_handler(listing: dict[str, Any]) -> Any:
    detail = fixture("smartrecruiters_detail")

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/postings"):
            assert request.url.params["country"] == "in"
            return httpx.Response(200, json=listing)
        posting_id = request.url.path.rsplit("/", 1)[-1]
        return httpx.Response(200, json={**detail, "id": posting_id})

    return handler


async def test_smartrecruiters_reads_the_listing_then_each_posting() -> None:
    listing = fixture("smartrecruiters_list")
    listing["totalFound"] = len(listing["content"])
    async with client(smartrecruiters_handler(listing)) as http:
        jobs = await adapters.smartrecruiters(http, source("smartrecruiters"), FetchContext())
    assert len(jobs) == len(listing["content"])
    job = jobs[0]
    assert job.source_url.startswith("https://jobs.smartrecruiters.com/")
    assert job.employment_type == "Full-time"
    assert job.requisition_id == listing["content"][0]["refNumber"]
    assert "Bengaluru" in job.locations[0]
    assert job.compensation is None, "0 to 0 means pay is not disclosed, not that it is nil"


async def test_smartrecruiters_refuses_a_listing_it_could_not_read_whole() -> None:
    listing = fixture("smartrecruiters_list")  # says 25 found, shows 2
    async with client(smartrecruiters_handler(listing)) as http:
        # the second page is empty, so the snapshot is partial and must not close jobs
        with pytest.raises(adapters.IngestError, match="Incomplete"):
            await adapters.smartrecruiters(http, source("smartrecruiters"), FetchContext())


# -- Recruitee ------------------------------------------------------------------


def recruitee_in_india() -> dict[str, Any]:
    payload = fixture("recruitee")
    offer = payload["offers"][0]
    offer.update(
        city="Pune",
        country="India",
        country_code="IN",
        state_name="Maharashtra",
        state_code="MH",
        location="Pune, Maharashtra, India",
    )
    offer["locations"] = [
        {
            "id": 1,
            "name": "Pune",
            "city": "Pune",
            "state": "Maharashtra",
            "country": "India",
            "country_code": "IN",
        }
    ]
    return payload


async def test_recruitee_keeps_the_indian_offer_and_drops_the_dutch_one() -> None:
    payload = recruitee_in_india()
    assert len(payload["offers"]) == 2  # the second is in the Netherlands

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.host == "acme.recruitee.com"
        return httpx.Response(200, json=payload)

    ctx = FetchContext()
    async with client(handler) as http:
        jobs = await adapters.recruitee(http, source("recruitee"), ctx)
    assert [job.title for job in jobs] == [payload["offers"][0]["title"]]
    assert "Pune" in jobs[0].locations[0]
    assert jobs[0].apply_url.startswith("https://careers.bunq.com/")
    assert ctx.skipped == 1
    assert "pune" in ctx.learned


async def test_recruitee_skips_offers_that_are_not_published() -> None:
    payload = recruitee_in_india()
    payload["offers"][0]["status"] = "draft"
    async with client(lambda _: httpx.Response(200, json=payload)) as http:
        assert await adapters.recruitee(http, source("recruitee"), FetchContext()) == []


# -- places: any city of India, none listed in code -----------------------------


def greenhouse_board(locations: list[str]) -> dict[str, Any]:
    return {
        "jobs": [
            {
                "id": index,
                "title": f"Role {index}",
                "location": {"name": place},
                "absolute_url": f"https://job-boards.greenhouse.io/acme/jobs/{index}",
                "content": "",
            }
            for index, place in enumerate(locations, start=1)
        ],
        "meta": {"total": len(locations)},
    }


async def read_greenhouse(locations: list[str], ctx: FetchContext) -> list[str]:
    payload = greenhouse_board(locations)
    async with client(lambda _: httpx.Response(200, json=payload)) as http:
        jobs = await adapters.greenhouse(http, source("greenhouse"), ctx)
    return [job.locations[0] for job in jobs]


async def test_a_city_no_catalogue_knows_is_accepted_when_the_text_says_india() -> None:
    kept = await read_greenhouse(
        ["Tezpur, Assam", "Jorhat, Assam, India", "Mhow, Madhya Pradesh", "Seoul, South Korea"],
        FetchContext(),
    )
    assert kept == ["Tezpur, Assam", "Jorhat, Assam, India", "Mhow, Madhya Pradesh"]


async def test_a_bare_city_is_placed_by_the_same_city_seen_with_india_on_the_same_board() -> None:
    ctx = FetchContext(places=frozenset())
    kept = await read_greenhouse(["Zirakpur", "Zirakpur, Punjab, India", "Nowheresville"], ctx)
    assert kept == ["Zirakpur", "Zirakpur, Punjab, India"]
    assert "Nowheresville" in ctx.unmatched, "staff are shown what could not be placed"
    assert "zirakpur" in ctx.learned


async def test_a_bare_city_the_product_already_knows_needs_no_country() -> None:
    kept = await read_greenhouse(["Bengaluru", "Bangalore", "London"], FetchContext())
    assert kept == ["Bengaluru", "Bangalore"]


async def test_a_state_beside_a_foreign_country_is_neither_kept_nor_learned() -> None:
    ctx = FetchContext(places=frozenset())
    kept = await read_greenhouse(["Lahore, Punjab, Pakistan"], ctx)
    assert kept == [] and "lahore" not in ctx.learned


async def test_a_posting_with_several_places_keeps_only_those_in_india() -> None:
    kept = await read_greenhouse(["Pune, Maharashtra / London, UK"], FetchContext())
    assert kept == ["Pune, Maharashtra"]


# -- the import form -------------------------------------------------------------


@pytest.mark.parametrize(
    ("url", "provider", "board", "host"),
    [
        ("https://jobs.lever.co/meesho", "lever", "meesho", None),
        ("https://jobs.eu.lever.co/acme/123", "lever", "acme", None),
        ("https://jobs.ashbyhq.com/sarvam", "ashby", "sarvam", None),
        ("https://jobs.smartrecruiters.com/Freshworks", "smartrecruiters", "Freshworks", None),
        ("https://careers.smartrecruiters.com/Acme/", "smartrecruiters", "Acme", None),
        ("https://bunq.recruitee.com", "recruitee", "bunq", None),
        ("https://job-boards.greenhouse.io/acme", "greenhouse", "acme", None),
        (
            "https://acme.wd3.myworkdayjobs.com/en-US/External",
            "workday",
            "External",
            "acme.wd3.myworkdayjobs.com",
        ),
    ],
)
def test_a_career_site_link_names_its_provider_and_board(
    url: str, provider: str, board: str, host: str | None
) -> None:
    config = CareerSiteLink(company="Acme", url=url).config()
    assert (config.provider, config.board, config.workday_host) == (provider, board, host)


@pytest.mark.parametrize(
    "url",
    [
        "https://www.linkedin.com/company/acme/jobs",
        "http://jobs.lever.co/acme",
        "https://jobs.lever.co",
        "https://example.com/careers",
        "https://evil.example/jobs.lever.co/acme",
    ],
)
def test_a_link_that_is_not_a_public_career_board_is_refused(url: str) -> None:
    with pytest.raises(ValueError, match=r"career-board URL|HTTPS|names no company"):
        CareerSiteLink(company="Acme", url=url).config()


def test_the_provider_name_is_not_a_way_to_reach_workday_settings() -> None:
    with pytest.raises(ValueError, match="Workday settings"):
        SourceInput(
            company="Acme",
            provider="lever",
            board="acme",
            workday_host="acme.wd3.myworkdayjobs.com",
        )


def test_a_description_is_plain_text_with_its_paragraphs_and_no_contact_details() -> None:
    html = (
        "<p>Network Data Path &amp;amp; Socket programming</p>"
        "<ul><li>Build services</li><li>Write to jobs&#64;example.com</li></ul>"
    )
    text = adapters.description_text(html)
    # A board that escapes twice no longer leaves `&amp;` in what visitors read.
    assert "Network Data Path & Socket programming" in text
    assert "&amp;" not in text
    # One block per line, and an address written as an entity is still removed.
    assert text.splitlines()[0] == "Network Data Path & Socket programming"
    assert "example.com" not in text and "[contact removed]" in text
