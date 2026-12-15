from typing import Any

import httpx
import pytest

from app.modules.external_jobs import adapters
from app.modules.external_jobs.schemas import SourceInput


async def test_greenhouse_keeps_india_jobs_and_sanitizes_description() -> None:
    def response(request: httpx.Request) -> httpx.Response:
        assert request.method == "GET"
        assert request.url.host == "boards-api.greenhouse.io"
        return httpx.Response(
            200,
            json={
                "meta": {"total": 2},
                "jobs": [
                    {
                        "id": 1,
                        "title": "Analyst",
                        "first_published": "2026-11-09T12:06:54+05:30",
                        "updated_at": "2026-11-19T21:36:20+05:30",
                        "application_deadline": "2026-12-31T23:59:59+05:30",
                        "metadata": [{"name": "Employee Type", "value": "Regular"}],
                        "location": {"name": "Bengaluru"},
                        "absolute_url": "https://job-boards.greenhouse.io/sample/jobs/1",
                        "content": (
                            "&lt;p&gt;Email team@example.com. "
                            '&lt;a href="https://example.com/team"&gt;Meet the team&lt;/a&gt;'
                            "&lt;/p&gt;&lt;p&gt;#LI-HYBRID&lt;/p&gt;"
                            "&lt;p&gt;This is a full-time role.&lt;/p&gt;"
                            "&lt;p&gt;8+ years of software engineering experience&lt;/p&gt;"
                            "&lt;h2&gt;Technologies You&#8217;ll Use&lt;/h2&gt;"
                            "&lt;p&gt;Java, SQL&lt;/p&gt;"
                            "&lt;script&gt;discard me&lt;/script&gt;"
                        ),
                    },
                    {"id": 2, "title": "Analyst", "location": {"name": "London"}},
                ],
            },
        )

    config = SourceInput(company="Sample", provider="greenhouse", board="sample")
    async with httpx.AsyncClient(transport=httpx.MockTransport(response)) as client:
        [job] = await adapters.greenhouse(client, config)
    assert job.locations == ["Bengaluru"]
    assert job.external_id == "1"
    assert "https://example.com/team" in job.description
    assert "team@example.com" not in job.description
    assert "discard me" not in job.description
    assert job.compensation is None
    assert job.employment_type == "Regular"
    assert job.work_mode == "HYBRID"
    assert job.work_schedule == "Full-time"
    assert job.experience_min_years == 8
    assert job.skills == ["Java", "SQL"]
    assert job.posted_at is not None and job.posted_at.day == 9
    assert job.source_updated_at is not None and job.source_updated_at.day == 19
    assert job.valid_through is not None and job.valid_through.day == 31


async def test_workday_finds_country_facet_and_preserves_relative_date(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    country = "a" * 32
    queries: list[dict[str, Any]] = []

    async def no_wait(_: float) -> None:
        pass

    def response(request: httpx.Request) -> httpx.Response:
        import json

        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        if request.url.path.endswith("/jobs"):
            body = json.loads(request.content)
            queries.append(body)
            if not body["appliedFacets"]:
                return httpx.Response(
                    200,
                    json={
                        "total": 8000,
                        "facets": [
                            {
                                "facetParameter": "locationCountry",
                                "values": [{"descriptor": "India", "id": country}],
                            }
                        ],
                    },
                )
            return httpx.Response(
                200,
                json={
                    "total": 1,
                    "jobPostings": [
                        {
                            "externalPath": "/job/Bengaluru/QA_R12",
                            "postedOn": "Posted 30+ Days Ago",
                            "locationsText": "Bengaluru, India",
                        }
                    ],
                },
            )
        return httpx.Response(
            200,
            json={
                "jobPostingInfo": {
                    "title": "QA Engineer",
                    "jobReqId": "R12",
                    "timeType": "Full time",
                    "jobDescription": "<p>Women only</p>",
                }
            },
        )

    monkeypatch.setattr(adapters.asyncio, "sleep", no_wait)
    config = SourceInput(
        company="Sample",
        provider="workday",
        board="Careers",
        workday_host="sample.wd1.myworkdayjobs.com",
    )
    async with httpx.AsyncClient(transport=httpx.MockTransport(response)) as client:
        [job] = await adapters.workday(client, config, preview=False)
    assert queries[1]["appliedFacets"] == {"locationCountry": [country]}
    assert job.posted_at is None and job.posted_label == "Posted 30+ Days Ago"
    assert job.review_reason
    assert job.apply_url == "https://sample.wd1.myworkdayjobs.com/Careers/job/Bengaluru/QA_R12"


async def test_workday_rejects_partial_snapshot(monkeypatch: pytest.MonkeyPatch) -> None:
    async def no_wait(_: float) -> None:
        pass

    def response(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(200, json={"total": 21, "jobPostings": []})

    monkeypatch.setattr(adapters.asyncio, "sleep", no_wait)
    config = SourceInput(
        company="Sample",
        provider="workday",
        board="Careers",
        workday_host="sample.wd1.myworkdayjobs.com",
        india_facet="a" * 32,
    )
    async with httpx.AsyncClient(transport=httpx.MockTransport(response)) as client:
        with pytest.raises(adapters.IngestError, match="pagination"):
            await adapters.workday(client, config, preview=False)
