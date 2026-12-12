"""Read-only adapters for approved Greenhouse and Workday career boards."""

import asyncio
import re
from collections.abc import Iterable
from datetime import date, datetime, time
from html import unescape
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser
from zoneinfo import ZoneInfo

import httpx

from .schemas import ImportedJob, SourceInput

USER_AGENT = "BharatPathJobs/1.0"
PAGE_SIZE = 20
MAX_POSTINGS = 1_000
INDIA = re.compile(
    r"\b(india|bengaluru|bangalore|mumbai|pune|hyderabad|chennai|kolkata|"
    r"gurugram|gurgaon|noida|delhi|ahmedabad|kochi|trivandrum|bhubaneswar|"
    r"coimbatore|mysuru|visakhapatnam|jaipur|vadodara|gandhinagar)\b",
    re.IGNORECASE,
)
CONTACT = re.compile(r"[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}|\b(?:\+?91[\s-]?)?[6-9]\d{9}\b")
RESTRICTION = re.compile(
    r"\b(?:aged?\s*(?::\s*)?\d{2}|(?:age limit|maximum age|minimum age)\b|"
    r"(?:male|female|men|women)\s+(?:candidates\s+)?(?:only|preferred)|"
    r"only\s+(?:male|female|men|women)\b)",
    re.IGNORECASE,
)
WORKDAY_JOB_PATH = re.compile(r"^/job/[A-Za-z0-9_.~%/-]+$")
FACET_ID = re.compile(r"^[a-fA-F0-9]{32}$")


class IngestError(Exception):
    """A source failed to provide a complete, valid listing snapshot."""


def https_url(value: Any) -> str | None:
    if not isinstance(value, str) or len(value) > 2000 or re.search(r"[\s\\<>]", value):
        return None
    try:
        parts = urlsplit(value)
        if parts.scheme == "https" and parts.hostname and not parts.username and not parts.password:
            return value
    except ValueError:
        return None
    return None


class DescriptionText(HTMLParser):
    """Keep readable text and safe contextual links from provider markup."""

    blocks = frozenset({"p", "br", "div", "li", "ul", "ol", "h1", "h2", "h3", "tr", "section"})
    omitted = frozenset({"script", "style", "iframe", "template"})

    def __init__(self) -> None:
        super().__init__()
        self.parts: list[str] = []
        self.skip: str | None = None
        self.anchor: str | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self.skip:
            return
        if tag in self.omitted:
            self.skip = tag
        if tag in self.blocks:
            self.parts.append("\n")
        if tag == "a":
            self.anchor = https_url(dict(attrs).get("href"))

    def handle_endtag(self, tag: str) -> None:
        if self.skip:
            if self.skip == tag:
                self.skip = None
            return
        if tag in self.blocks:
            self.parts.append("\n")
        if tag == "a" and self.anchor:
            self.parts.append(f" ({self.anchor})")
            self.anchor = None

    def handle_data(self, data: str) -> None:
        if not self.skip:
            self.parts.append(data)


def description_text(html: str) -> str:
    parser = DescriptionText()
    parser.feed(html[:160_000])
    parser.close()
    text = CONTACT.sub("[contact removed]", "".join(parser.parts))
    return "\n".join(line.strip() for line in text.splitlines() if line.strip())[:30_000]


def strings(values: Iterable[Any]) -> list[str]:
    return list(dict.fromkeys(v.strip()[:200] for v in values if isinstance(v, str) and v.strip()))


def greenhouse_date(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        stamp = datetime.fromisoformat(value)
    except ValueError:
        return None
    return stamp if stamp.tzinfo is not None else None


def greenhouse_metadata(row: dict[str, Any], *names: str) -> str | None:
    for field in row.get("metadata") or []:
        name, value = field.get("name"), field.get("value")
        if (
            isinstance(name, str)
            and name.strip().casefold() in names
            and isinstance(value, str)
            and (label := CONTACT.sub("", value).strip())
        ):
            return label[:200]
    return None


def greenhouse_work_mode(value: str | None, description: str) -> str | None:
    if value and value.casefold() in {"hybrid", "remote", "onsite", "on-site", "on site"}:
        return value.upper().replace("-", "").replace(" ", "")
    modes = {
        mode.upper().replace("-", "")
        for mode in re.findall(r"\#LI-(hybrid|remote|on-?site)\b", description, re.IGNORECASE)
    }
    return modes.pop() if len(modes) == 1 else None


def description_facts(description: str) -> dict[str, Any]:
    """Read explicit role facts without publishing the description or inferring requirements."""
    facts: dict[str, Any] = {}
    schedules = {
        match.group(1).lower().replace(" ", "-")
        for match in re.finditer(
            r"\b(?:this is|this role is) (?:a )?(full[- ]time|part[- ]time)\b", description, re.I
        )
    }
    if len(schedules) == 1:
        facts["work_schedule"] = schedules.pop().capitalize()
    experience_values = {
        int(match.group(1))
        for match in re.finditer(
            r"^(\d{1,2})\+\s+years?\s+of\s+[^\n]{0,80}?\bexperience\b", description, re.I | re.M
        )
    }
    if len(experience_values) == 1:
        facts["experience_min_years"] = experience_values.pop()
    technologies = re.search(
        r"^(?:Technologies You[\u2019']ll Use|Tech Stack)\s*:?[^\S\n]*\n([^\n]+)",
        description,
        re.I | re.M,
    )
    if technologies and len(technologies[1]) <= 180 and "," in technologies[1]:
        skills = strings(technologies[1].split(","))
        if len(skills) <= 12 and all(
            re.fullmatch(r"[\w .#+/&()-]{1,40}", skill) for skill in skills
        ):
            facts["skills"] = skills
    return facts


def normalize(**data: Any) -> ImportedJob:
    job = ImportedJob.model_validate(data)
    if not job.external_id or not job.title.strip():
        raise IngestError("A posting is missing its ID or title")
    if RESTRICTION.search(f"{job.title}\n{job.description}"):
        job.review_reason = "Possible age or gender restriction"
    return job


async def get_json(
    client: httpx.AsyncClient, url: str, body: dict[str, Any] | None = None
) -> dict[str, Any]:
    if body is None:
        response = await client.get(url)
    else:
        response = await client.post(url, json=body)
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise IngestError("Expected a provider JSON object")
    return payload


async def greenhouse(client: httpx.AsyncClient, source: SourceInput) -> list[ImportedJob]:
    url = f"https://boards-api.greenhouse.io/v1/boards/{source.board}/jobs?content=true"
    payload = await get_json(client, url)
    rows = payload["jobs"]
    if not isinstance(rows, list) or len(rows) > MAX_POSTINGS:
        raise IngestError("Invalid or oversized Greenhouse board")
    if payload.get("meta", {}).get("total", len(rows)) != len(rows):
        raise IngestError("Incomplete Greenhouse board")
    jobs = []
    for row in rows:
        offices = row.get("offices") or []
        locations = strings(
            [
                (row.get("location") or {}).get("name"),
                *(office.get("location") or office.get("name") for office in offices),
            ]
        )
        if not any(INDIA.search(location) for location in locations):
            continue
        listing_url = https_url(row["absolute_url"])
        if not listing_url:
            raise IngestError("A Greenhouse posting has an invalid job link")
        description = description_text(unescape(row.get("content") or ""))
        jobs.append(
            normalize(
                external_id=str(row["id"]),
                title=row["title"][:300],
                locations=locations,
                employment_type=greenhouse_metadata(
                    row, "employment type", "employee type", "time type"
                ),
                work_mode=greenhouse_work_mode(
                    greenhouse_metadata(row, "work mode", "workplace type", "work arrangement"),
                    description,
                ),
                department=", ".join(strings(d.get("name") for d in row.get("departments") or []))
                or None,
                requisition_id=row.get("requisition_id"),
                posted_at=greenhouse_date(row.get("first_published")),
                valid_through=greenhouse_date(row.get("application_deadline")),
                source_updated_at=greenhouse_date(row.get("updated_at")),
                source_url=listing_url,
                apply_url=listing_url,
                description=description,
                **description_facts(description),
            )
        )
    return jobs


def india_filter(facets: list[dict[str, Any]]) -> dict[str, list[str]]:
    for facet in facets:
        key = facet.get("facetParameter")
        if key not in ("locationCountry", "locations"):
            continue
        for value in facet.get("values", []):
            facet_id = value.get("id", "")
            if value.get("descriptor", "").strip().casefold() == "india" and FACET_ID.fullmatch(
                facet_id
            ):
                return {key: [facet_id]}
    return {}


def workday_date(value: str | None, *, deadline: bool = False) -> datetime | None:
    if not value:
        return None
    if len(value) == 10:
        return datetime.combine(
            date.fromisoformat(value), time.max if deadline else time.min, ZoneInfo("Asia/Kolkata")
        )
    stamp = datetime.fromisoformat(value)
    return stamp if stamp.tzinfo is not None else stamp.replace(tzinfo=ZoneInfo("Asia/Kolkata"))


async def workday(
    client: httpx.AsyncClient, source: SourceInput, preview: bool
) -> list[ImportedJob]:
    host = source.workday_host
    if host is None:
        raise IngestError("Workday host is missing")
    origin = f"https://{host}"
    tenant = host.split(".")[0]
    api = f"{origin}/wday/cxs/{tenant}/{source.board}"
    robots = RobotFileParser()
    robots_response = await client.get(f"{origin}/robots.txt")
    if robots_response.status_code == 404:
        robots.parse([])
    else:
        robots_response.raise_for_status()
        robots.parse(robots_response.text.splitlines())
    if not all(
        robots.can_fetch(USER_AGENT, url) for url in (f"{api}/jobs", f"{origin}/{source.board}/")
    ):
        raise IngestError("This Workday board disallows automated access")

    wait = max(0.5, float(robots.crawl_delay(USER_AGENT) or 0))
    filters = {"locationCountry": [source.india_facet]} if source.india_facet else {}
    query: dict[str, Any] = {
        "appliedFacets": filters,
        "limit": PAGE_SIZE,
        "offset": 0,
        "searchText": "",
    }
    await asyncio.sleep(wait)
    page = await get_json(client, f"{api}/jobs", query)
    if not filters and (filters := india_filter(page.get("facets", []))):
        query["appliedFacets"] = filters
        await asyncio.sleep(wait)
        page = await get_json(client, f"{api}/jobs", query)
    total = page["total"]
    if not isinstance(total, int) or total < 0 or (total > MAX_POSTINGS and not preview):
        raise IngestError("Workday board exceeds the scan limit or requires an India facet")

    seen: set[str] = set()
    jobs: list[ImportedJob] = []
    for offset in range(0, max(total, 1), PAGE_SIZE):
        if offset:
            query["offset"] = offset
            await asyncio.sleep(wait)
            page = await get_json(client, f"{api}/jobs", query)
        rows = page["jobPostings"]
        if page["total"] != total or len(rows) != min(PAGE_SIZE, max(total - offset, 0)):
            raise IngestError("Workday listing changed or pagination was incomplete")
        for row in rows:
            path = row["externalPath"]
            if not WORKDAY_JOB_PATH.fullmatch(path) or any(
                p in {".", ".."} for p in path.split("/")
            ):
                raise IngestError("Workday returned an invalid job path")
            if path in seen:
                raise IngestError("Workday pagination repeated a posting")
            seen.add(path)
            listing = f"{origin}/{source.board}{path}"
            if not all(robots.can_fetch(USER_AGENT, url) for url in (listing, f"{api}{path}")):
                raise IngestError("This Workday board disallows automated job detail access")
            await asyncio.sleep(wait)
            payload = await get_json(client, f"{api}{path}")
            detail = payload["jobPostingInfo"]
            locations = strings(
                [
                    detail.get("location"),
                    row.get("locationsText"),
                    *(detail.get("additionalLocations") or []),
                ]
            )
            country = (detail.get("country") or {}).get("descriptor")
            if not filters and not any(
                INDIA.search(location) for location in [*locations, country or ""]
            ):
                continue
            description = description_text(detail.get("jobDescription") or "")
            jobs.append(
                normalize(
                    external_id=path[:300],
                    title=detail["title"][:300],
                    locations=locations,
                    employment_type=detail.get("timeType"),
                    requisition_id=detail.get("jobReqId"),
                    posted_at=workday_date(detail.get("startDate")),
                    posted_label=row.get("postedOn"),
                    valid_through=workday_date(detail.get("endDate"), deadline=True),
                    source_url=listing,
                    apply_url=https_url(detail.get("externalUrl")) or listing,
                    description=description,
                    **description_facts(description),
                )
            )
            if preview and len(jobs) >= 3:
                return jobs
        if preview:
            break
    return jobs


async def fetch_jobs(source: SourceInput, *, preview: bool = False) -> list[ImportedJob]:
    timeout = 25 if preview else 900
    async with (
        asyncio.timeout(timeout),
        httpx.AsyncClient(
            headers={"User-Agent": USER_AGENT}, timeout=10, follow_redirects=False, trust_env=False
        ) as client,
    ):
        if source.provider == "workday":
            return await workday(client, source, preview)
        jobs = await greenhouse(client, source)
        return jobs[:3] if preview else jobs
