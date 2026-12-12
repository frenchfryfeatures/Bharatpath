import re
from datetime import date, datetime
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import ConfigDict, Field, StringConstraints, model_validator

from app.core.schemas import ApiSchema

Provider = Literal["greenhouse", "workday"]
BoardPart = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,120}$")]
WorkdayHost = Annotated[
    str, StringConstraints(pattern=r"^[a-z0-9-]+\.wd[0-9]+\.myworkdayjobs\.com$")
]


class SourceInput(ApiSchema):
    provider: Provider
    company: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    board: BoardPart
    workday_host: WorkdayHost | None = None
    india_facet: Annotated[str, StringConstraints(pattern=r"^[a-fA-F0-9]{32}$")] | None = None
    publish_description: bool = False

    @model_validator(mode="after")
    def validate_provider_config(self) -> "SourceInput":
        if self.provider == "workday" and not self.workday_host:
            raise ValueError("Workday requires the host of the public career site")
        if self.provider == "greenhouse" and (self.workday_host or self.india_facet):
            raise ValueError("Workday settings only apply to Workday boards")
        return self


class CareerSiteLink(ApiSchema):
    company: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    url: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]

    def config(self) -> SourceInput:
        link = urlsplit(self.url)
        host = link.hostname or ""
        if link.scheme != "https" or link.netloc.lower() != host:
            raise ValueError("Use a public HTTPS career-site URL")
        parts = [part for part in link.path.split("/") if part]
        if host in {"job-boards.greenhouse.io", "boards.greenhouse.io"} and parts:
            return SourceInput(company=self.company, provider="greenhouse", board=parts[0])
        if re.match(r"^[a-z0-9-]+\.wd[0-9]+\.myworkdayjobs\.com$", host):
            if parts and re.fullmatch(r"[a-z]{2}-[a-z]{2}", parts[0], flags=re.IGNORECASE):
                parts = parts[1:]
            if parts:
                return SourceInput(
                    company=self.company, provider="workday", board=parts[0], workday_host=host
                )
        raise ValueError("Use a Workday or Greenhouse career-board URL")


class SourceImport(ApiSchema):
    sites: list[CareerSiteLink] = Field(min_length=1, max_length=100)
    enable_greenhouse: bool = False


class SourceImportResult(ApiSchema):
    created: int
    existing: int
    enabled: int


class SourceUpdate(ApiSchema):
    enabled: bool | None = None
    publish_description: bool | None = None

    @model_validator(mode="after")
    def validate_change(self) -> "SourceUpdate":
        if self.enabled is None and self.publish_description is None:
            raise ValueError("Provide a career-site setting to update")
        return self


class SourceView(SourceInput):
    id: UUID
    enabled: bool


class Compensation(ApiSchema):
    currency: Literal["INR"] = "INR"
    minimum_minor: int | None = None
    maximum_minor: int | None = None
    period: Literal["hourly", "daily", "monthly", "annual"] | None = None


class JobFields(ApiSchema):
    title: str
    locations: list[str] = Field(default_factory=list)
    work_mode: str | None = None
    employment_type: str | None = None
    work_schedule: str | None = None
    department: str | None = None
    requisition_id: str | None = None
    posted_at: datetime | None = None
    posted_label: str | None = None
    valid_through: datetime | None = None
    experience_min_years: int | None = None
    experience_max_years: int | None = None
    compensation: Compensation | None = None
    skills: list[str] = Field(default_factory=list)
    qualifications: list[str] = Field(default_factory=list)


class ImportedJob(JobFields):
    external_id: str
    source_url: str
    apply_url: str
    description: str = ""
    source_updated_at: datetime | None = None
    review_reason: str | None = None


class JobSummary(JobFields):
    id: UUID
    company: str
    provider: Provider


class JobDetail(JobSummary):
    source_url: str
    apply_url: str
    description: str
    source_updated_at: datetime | None = None
    last_verified_at: datetime


class JobPage(ApiSchema):
    items: list[JobSummary]
    next_cursor: UUID | None = None


class RunView(ApiSchema):
    model_config = ConfigDict(from_attributes=True)

    started_at: datetime
    finished_at: datetime
    found: int
    held: int
    closed: int
    error: str | None


class ModerationItem(ApiSchema):
    id: UUID
    title: str
    description: str
    review_reason: str
    source_url: str


class ModerationUpdate(ApiSchema):
    approved: bool


ClickSurface = Literal["student_web", "student_mobile", "public_web", "unspecified"]


class ClickDay(ApiSchema):
    day: date
    clicks: int


class ClickSurfaceTotal(ApiSchema):
    surface: ClickSurface
    clicks: int


class ClickListing(ApiSchema):
    id: UUID
    title: str
    company: str
    clicks: int


class ClickAnalytics(ApiSchema):
    start: date
    end: date
    total_clicks: int
    clicked_listings: int
    daily: list[ClickDay]
    by_surface: list[ClickSurfaceTotal]
    top_listings: list[ClickListing]
