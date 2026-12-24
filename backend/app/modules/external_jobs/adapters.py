"""Read-only adapters for company career boards.

Greenhouse, Lever, Ashby, SmartRecruiters and Recruitee are read through the hiring
system's own public JSON; Workday through its public career site after robots.txt is
checked. Every adapter keeps only postings in India, decided by `domain.is_india_location`:
the source's own country when it states one, else the text, else a place already seen in
India. There is no list of cities here.
"""

import asyncio
import dataclasses
import re
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime, time
from html import unescape
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser
from zoneinfo import ZoneInfo

import httpx

from app.settings import get_settings

from . import domain
from .schemas import Compensation, ImportedJob, SourceInput

#: One source can hold more than a company's whole India hiring; this is a guard against a
#: runaway or hostile response, not a limit on how many jobs are shown.
MAX_POSTINGS = 25_000
PAGE_SIZE = 20
#: A full scan of a very large Workday board takes hours at a polite pace.
INGEST_TIMEOUT_SECONDS = 4 * 3600
PREVIEW_TIMEOUT_SECONDS = 25
#: Bounded, so a long text without an address costs no more than reading it.
CONTACT = re.compile(r"[\w.+-]{1,64}@[\w.-]{1,190}\.[a-zA-Z]{2,}|\b(?:\+?91[\s-]?)?[6-9]\d{9}\b")
RESTRICTION = re.compile(
    r"\b(?:aged?\s*(?::\s*)?\d{2}|(?:age limit|maximum age|minimum age)\b|"
    r"(?:male|female|men|women)\s+(?:candidates\s+)?(?:only|preferred)|"
    r"only\s+(?:male|female|men|women)\b)",
    re.IGNORECASE,
)
WORKDAY_JOB_PATH = re.compile(r"^/job/[A-Za-z0-9_.~%/-]+$")
FACET_ID = re.compile(r"^[a-fA-F0-9]{32}$")


def user_agent() -> str:
    return get_settings().external_jobs_user_agent


_SEEDED: frozenset[str] | None = None


def seeded_places() -> frozenset[str]:
    """Cities the product already offers in its own filter panel, with their old names.

    A starting point so a bare `Bengaluru` is understood on the first read, not a gate:
    anything with a country, a state or a PIN is accepted whatever its city, and every
    city seen that way is remembered (`external_places`)."""
    global _SEEDED
    if _SEEDED is None:
        from app.modules.discovery.catalogue import CITIES

        _SEEDED = frozenset(
            domain.place_key(name) for city in CITIES for name in (city.label, *city.aliases)
        )
    return _SEEDED


@dataclass
class FetchContext:
    """What one read knows and learns about places in India."""

    places: frozenset[str] = dataclasses.field(default_factory=seeded_places)
    learned: dict[str, str] = dataclasses.field(default_factory=dict)
    unmatched: Counter[str] = dataclasses.field(default_factory=Counter)
    skipped: int = 0

    @property
    def known(self) -> frozenset[str]:
        return self.places | frozenset(self.learned)

    def teach(self, labels: Iterable[str]) -> None:
        """Learn the cities in places the text itself says are in India."""
        self.learned.update(
            domain.learn_places(
                part
                for label in labels
                for part in domain.split_locations(label)
                if domain.explicit_india_signal(part)
            )
        )

    def india(self, entries: Iterable[tuple[str, str | None]]) -> list[str]:
        """The places of one posting that are in India. Empty means the posting is not.

        A label naming several places (`Pune / London`) is judged place by place."""
        kept: list[str] = []
        for label, country in entries:
            for place in domain.split_locations(label):
                if domain.is_india_location(place, country=country, places=self.known):
                    # `United States, Portugal, India` is open in India: say that, not the rest.
                    kept.append("India" if domain.names_another_country(place) else place)
                    if domain.is_india_country(country) or domain.explicit_india_signal(place):
                        self.learned.update(domain.learn_places([place]))
                elif domain.is_india_country(country) is None and (
                    bare := domain.unrecognised_place(place)
                ):
                    self.unmatched[bare] += 1
        return list(dict.fromkeys(kept))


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
    # A board that escapes its text twice leaves `&amp;` after parsing. Decode before the
    # contact removal, so an address written as `&#64;` is still removed.
    text = CONTACT.sub("[contact removed]", unescape("".join(parser.parts)))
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


def emit(jobs: list[ImportedJob], ctx: FetchContext, **data: Any) -> None:
    """Add a posting unless it sends people anywhere but the company.

    Another job board, a social network or a link shortener is never where a listing
    here may lead (`domain.BLOCKED_LINK_HOSTS`): the posting is left out, not the whole read."""
    job = normalize(**data)
    if not domain.link_host_allowed(job.source_url):
        ctx.skipped += 1
        return
    if not domain.link_host_allowed(job.apply_url):
        job.apply_url = job.source_url
    jobs.append(job)


def clean_label(*parts: Any) -> str:
    """`Bengaluru, , India` -> `Bengaluru, India`."""
    return ", ".join(
        p.strip() for p in (str(x) for x in parts if x) for p in p.split(",") if p.strip()
    )


def inr_compensation(low: Any, high: Any, currency: Any, period: Any) -> Compensation | None:
    """Pay only when the source states it, in rupees, as a real range. Zero means unstated."""
    if not isinstance(currency, str) or currency.strip().upper() != "INR":
        return None
    amounts = [float(v) for v in (low, high) if isinstance(v, (int, float)) and v > 0]
    if not amounts:
        return None
    kind = str(period or "").casefold()
    period_name = next(
        (
            name
            for needle, name in (
                ("year", "annual"),
                ("annual", "annual"),
                ("month", "monthly"),
                ("day", "daily"),
                ("hour", "hourly"),
            )
            if needle in kind
        ),
        None,
    )
    minimum = round(min(amounts) * 100)
    maximum = round(max(amounts) * 100)
    return Compensation(
        minimum_minor=minimum,
        maximum_minor=maximum,
        period=period_name,
    )


def work_mode_of(*values: Any, remote: bool = False, hybrid: bool = False) -> str | None:
    if hybrid:
        return "HYBRID"
    if remote:
        return "REMOTE"
    for value in values:
        if isinstance(value, str):
            mode = value.casefold().replace("-", "").replace(" ", "").replace("_", "")
            if mode in {"hybrid", "remote", "onsite"}:
                return mode.upper()
    return None


def employment_label(value: Any) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    words = re.sub(r"(?<=[a-z])(?=[A-Z])|_|-", " ", value.strip()).replace("fulltime", "full time")
    words = words.replace("parttime", "part time")
    return words.strip().capitalize()[:80]


def iso_date(value: Any) -> datetime | None:
    if isinstance(value, (int, float)) and value > 10**10:
        return datetime.fromtimestamp(value / 1000, tz=UTC)
    if not isinstance(value, str) or not value.strip():
        return None
    text = value.strip().replace(" UTC", "+00:00").replace("Z", "+00:00")
    try:
        stamp = datetime.fromisoformat(text)
    except ValueError:
        return None
    return stamp if stamp.tzinfo is not None else stamp.replace(tzinfo=UTC)


async def get_json_any(
    client: httpx.AsyncClient, url: str, body: dict[str, Any] | None = None
) -> Any:
    response = await (client.get(url) if body is None else client.post(url, json=body))
    response.raise_for_status()
    return response.json()


async def get_json(
    client: httpx.AsyncClient, url: str, body: dict[str, Any] | None = None
) -> dict[str, Any]:
    payload = await get_json_any(client, url, body)
    if not isinstance(payload, dict):
        raise IngestError("Expected a provider JSON object")
    return payload


async def greenhouse(
    client: httpx.AsyncClient, source: SourceInput, ctx: FetchContext | None = None
) -> list[ImportedJob]:
    ctx = ctx or FetchContext()
    url = f"https://boards-api.greenhouse.io/v1/boards/{source.board}/jobs?content=true"
    payload = await get_json(client, url)
    rows = payload["jobs"]
    if not isinstance(rows, list) or len(rows) > MAX_POSTINGS:
        raise IngestError("Invalid or oversized Greenhouse board")
    if payload.get("meta", {}).get("total", len(rows)) != len(rows):
        raise IngestError("Incomplete Greenhouse board")

    def labels_of(row: dict[str, Any]) -> list[str]:
        offices = row.get("offices") or []
        return strings(
            [
                (row.get("location") or {}).get("name"),
                *(office.get("location") or office.get("name") for office in offices),
            ]
        )

    # A bare `Lucknow` is placed by `Lucknow, India` on any other posting of the board.
    ctx.teach(label for row in rows for label in labels_of(row))
    jobs: list[ImportedJob] = []
    for row in rows:
        locations = ctx.india((label, None) for label in labels_of(row))
        if not locations:
            ctx.skipped += 1
            continue
        listing_url = https_url(row["absolute_url"])
        if not listing_url:
            raise IngestError("A Greenhouse posting has an invalid job link")
        description = description_text(unescape(row.get("content") or ""))
        emit(
            jobs,
            ctx,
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
    return jobs


async def lever(
    client: httpx.AsyncClient, source: SourceInput, ctx: FetchContext | None = None
) -> list[ImportedJob]:
    ctx = ctx or FetchContext()
    rows: Any = None
    for host in ("api.lever.co", "api.eu.lever.co"):
        response = await client.get(f"https://{host}/v0/postings/{source.board}?mode=json")
        if response.status_code == 404:
            continue
        response.raise_for_status()
        rows = response.json()
        break
    if rows is None:
        raise IngestError("Lever has no job board with this name")
    if not isinstance(rows, list) or len(rows) > MAX_POSTINGS:
        raise IngestError("Invalid or oversized Lever board")
    jobs: list[ImportedJob] = []
    for row in rows:
        categories = row.get("categories") or {}
        labels = strings([*(categories.get("allLocations") or []), categories.get("location")])
        country = row.get("country") if len(labels) <= 1 else None
        locations = ctx.india((label, country) for label in labels)
        if not locations and domain.is_india_country(row.get("country")):
            locations = labels
        if not locations:
            ctx.skipped += 1
            continue
        sections = "".join(
            f"<h3>{unescape(str(item.get('text') or ''))}</h3><ul>{item.get('content') or ''}</ul>"
            for item in row.get("lists") or []
            if isinstance(item, dict)
        )
        description = description_text(
            f"{row.get('description') or ''}{sections}{row.get('additional') or ''}"
        )
        hosted = https_url(row.get("hostedUrl"))
        if not hosted:
            raise IngestError("A Lever posting has an invalid job link")
        pay = row.get("salaryRange") or {}
        emit(
            jobs,
            ctx,
            external_id=str(row["id"]),
            title=str(row["text"])[:300],
            locations=locations,
            employment_type=categories.get("commitment") or None,
            work_mode=work_mode_of(row.get("workplaceType")),
            department=categories.get("department") or categories.get("team") or None,
            posted_at=iso_date(row.get("createdAt")),
            source_url=hosted,
            apply_url=https_url(row.get("applyUrl")) or hosted,
            description=description,
            compensation=inr_compensation(
                pay.get("min"), pay.get("max"), pay.get("currency"), pay.get("interval")
            ),
            **description_facts(description),
        )
    return jobs


def ashby_compensation(row: dict[str, Any]) -> Compensation | None:
    for part in (row.get("compensation") or {}).get("summaryComponents") or []:
        if str(part.get("compensationType") or "").casefold() == "salary":
            return inr_compensation(
                part.get("minValue"),
                part.get("maxValue"),
                part.get("currencyCode"),
                part.get("interval"),
            )
    return None


async def ashby(
    client: httpx.AsyncClient, source: SourceInput, ctx: FetchContext | None = None
) -> list[ImportedJob]:
    ctx = ctx or FetchContext()
    url = f"https://api.ashbyhq.com/posting-api/job-board/{source.board}?includeCompensation=true"
    rows = (await get_json(client, url)).get("jobs")
    if not isinstance(rows, list) or len(rows) > MAX_POSTINGS:
        raise IngestError("Invalid or oversized Ashby board")
    jobs: list[ImportedJob] = []
    for row in rows:
        if row.get("isListed") is False:
            continue
        entries: list[tuple[str, str | None]] = []
        for place in (row, *(row.get("secondaryLocations") or [])):
            address = ((place.get("address") or {}).get("postalAddress")) or {}
            label = place.get("location") or address.get("addressLocality") or ""
            entries.append(
                (
                    clean_label(label, address.get("addressRegion"), address.get("addressCountry"))
                    if address.get("addressCountry")
                    else str(label),
                    address.get("addressCountry"),
                )
            )
        locations = ctx.india(entries)
        if not locations:
            ctx.skipped += 1
            continue
        listing = https_url(row.get("jobUrl"))
        if not listing:
            raise IngestError("An Ashby posting has an invalid job link")
        description = description_text(
            row.get("descriptionHtml") or row.get("descriptionPlain") or ""
        )
        emit(
            jobs,
            ctx,
            external_id=str(row["id"]),
            title=str(row["title"])[:300],
            locations=locations,
            employment_type=employment_label(row.get("employmentType")),
            work_mode=work_mode_of(row.get("workplaceType"), remote=bool(row.get("isRemote"))),
            department=row.get("department") or row.get("team") or None,
            posted_at=iso_date(row.get("publishedAt")),
            source_url=listing,
            apply_url=https_url(row.get("applyUrl")) or listing,
            description=description,
            compensation=ashby_compensation(row),
            **description_facts(description),
        )
    return jobs


async def smartrecruiters(
    client: httpx.AsyncClient,
    source: SourceInput,
    ctx: FetchContext | None = None,
    *,
    preview: bool = False,
) -> list[ImportedJob]:
    ctx = ctx or FetchContext()
    base = f"https://api.smartrecruiters.com/v1/companies/{source.board}/postings"
    summaries: list[dict[str, Any]] = []
    offset, total = 0, 0
    while True:
        page = await get_json(client, f"{base}?country=in&limit=100&offset={offset}")
        total = int(page.get("totalFound") or 0)
        content = page.get("content") or []
        if total > MAX_POSTINGS:
            raise IngestError("Oversized SmartRecruiters board")
        summaries.extend(content)
        offset += len(content)
        if not content or offset >= total or (preview and summaries):
            break
    if not preview and len(summaries) != total:
        raise IngestError("Incomplete SmartRecruiters board")
    jobs: list[ImportedJob] = []
    for summary in summaries:
        if summary.get("visibility", "PUBLIC") != "PUBLIC":
            continue
        place = summary.get("location") or {}
        locations = ctx.india(
            [
                (
                    clean_label(
                        place.get("city"),
                        place.get("region"),
                        place.get("country") and "India"
                        if domain.is_india_country(place.get("country"))
                        else place.get("country"),
                    )
                    or str(place.get("fullLocation") or ""),
                    place.get("country"),
                )
            ]
        )
        if not locations:
            ctx.skipped += 1
            continue
        await asyncio.sleep(0.2)
        detail = await get_json(client, f"{base}/{summary['id']}")
        sections = (detail.get("jobAd") or {}).get("sections") or {}
        description = description_text(
            "".join(
                f"<h3>{unescape(str(part.get('title') or ''))}</h3>{part.get('text') or ''}"
                for part in sections.values()
                if isinstance(part, dict)
            )
        )
        posting = https_url(detail.get("postingUrl"))
        if not posting:
            raise IngestError("A SmartRecruiters posting has an invalid job link")
        pay = detail.get("compensation") or {}
        emit(
            jobs,
            ctx,
            external_id=str(summary["id"]),
            title=str(summary["name"])[:300],
            locations=locations,
            employment_type=(summary.get("typeOfEmployment") or {}).get("label"),
            work_mode=work_mode_of(
                remote=bool(place.get("remote")), hybrid=bool(place.get("hybrid"))
            ),
            department=(summary.get("department") or {}).get("label")
            or (summary.get("function") or {}).get("label"),
            requisition_id=summary.get("refNumber"),
            posted_at=iso_date(summary.get("releasedDate")),
            source_url=posting,
            apply_url=https_url(detail.get("applyUrl")) or posting,
            description=description,
            compensation=inr_compensation(
                pay.get("min"), pay.get("max"), pay.get("currency"), pay.get("period")
            ),
            **description_facts(description),
        )
        if preview and len(jobs) >= 3:
            break
    return jobs


async def recruitee(
    client: httpx.AsyncClient, source: SourceInput, ctx: FetchContext | None = None
) -> list[ImportedJob]:
    ctx = ctx or FetchContext()
    rows = (await get_json(client, f"https://{source.board}.recruitee.com/api/offers/")).get(
        "offers"
    )
    if not isinstance(rows, list) or len(rows) > MAX_POSTINGS:
        raise IngestError("Invalid or oversized Recruitee board")
    jobs: list[ImportedJob] = []
    for row in rows:
        if row.get("status") not in (None, "published"):
            continue
        places = row.get("locations") or [row]
        locations = ctx.india(
            (
                clean_label(
                    place.get("city") or place.get("name"),
                    place.get("state"),
                    place.get("country"),
                )
                or str(row.get("location") or ""),
                place.get("country_code") or place.get("country"),
            )
            for place in places
        )
        if not locations:
            ctx.skipped += 1
            continue
        careers = https_url(row.get("careers_url"))
        if not careers:
            raise IngestError("A Recruitee posting has an invalid job link")
        description = description_text(
            f"{row.get('description') or ''}<h3>Requirements</h3>{row.get('requirements') or ''}"
        )
        pay = row.get("salary") or {}
        emit(
            jobs,
            ctx,
            external_id=str(row["id"]),
            title=str(row["title"])[:300],
            locations=locations,
            employment_type=employment_label(row.get("employment_type_code")),
            work_mode=work_mode_of(remote=bool(row.get("remote")), hybrid=bool(row.get("hybrid")))
            or ("ONSITE" if row.get("on_site") else None),
            department=row.get("department") or None,
            posted_at=iso_date(row.get("published_at")),
            valid_through=iso_date(row.get("close_at")),
            source_updated_at=iso_date(row.get("updated_at")),
            source_url=careers,
            apply_url=https_url(row.get("careers_apply_url")) or careers,
            description=description,
            compensation=inr_compensation(
                pay.get("min"), pay.get("max"), pay.get("currency"), pay.get("period")
            ),
            **description_facts(description),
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
    client: httpx.AsyncClient,
    source: SourceInput,
    preview: bool,
    ctx: FetchContext | None = None,
) -> list[ImportedJob]:
    ctx = ctx or FetchContext()
    agent = user_agent()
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
        robots.can_fetch(agent, url) for url in (f"{api}/jobs", f"{origin}/{source.board}/")
    ):
        raise IngestError("This Workday board disallows automated access")

    wait = max(0.5, float(robots.crawl_delay(agent) or 0))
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
            if not all(robots.can_fetch(agent, url) for url in (listing, f"{api}{path}")):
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
            if not filters:
                country = (detail.get("country") or {}).get("descriptor")
                kept = ctx.india((label, country) for label in locations)
                if not kept:
                    ctx.skipped += 1
                    continue
                locations = kept
            description = description_text(detail.get("jobDescription") or "")
            emit(
                jobs,
                ctx,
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
            if preview and len(jobs) >= 3:
                return jobs
        if preview:
            break
    return jobs


async def fetch_jobs(
    source: SourceInput, *, preview: bool = False, ctx: FetchContext | None = None
) -> list[ImportedJob]:
    ctx = ctx or FetchContext()
    timeout = PREVIEW_TIMEOUT_SECONDS if preview else INGEST_TIMEOUT_SECONDS
    async with (
        asyncio.timeout(timeout),
        httpx.AsyncClient(
            headers={"User-Agent": user_agent()},
            timeout=15,
            follow_redirects=False,
            trust_env=False,
        ) as client,
    ):
        match source.provider:
            case "workday":
                return await workday(client, source, preview, ctx)
            case "smartrecruiters":
                return await smartrecruiters(client, source, ctx, preview=preview)
            case "lever":
                jobs = await lever(client, source, ctx)
            case "ashby":
                jobs = await ashby(client, source, ctx)
            case "recruitee":
                jobs = await recruitee(client, source, ctx)
            case _:
                jobs = await greenhouse(client, source, ctx)
        return jobs[:3] if preview else jobs
