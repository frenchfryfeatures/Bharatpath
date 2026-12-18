import re
from datetime import date, datetime
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import ConfigDict, Field, StringConstraints, model_validator

from app.core.schemas import ApiSchema

Provider = Literal["greenhouse", "workday", "lever", "ashby", "smartrecruiters", "recruitee"]
#: Read through the hiring system's own public JSON, so a new board may be switched on at
#: once. Workday is read from the career site itself and starts paused until previewed.
PUBLIC_API_PROVIDERS: frozenset[str] = frozenset(
    {"greenhouse", "lever", "ashby", "smartrecruiters", "recruitee"}
)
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
    #: The full description is shown unless staff switch it off for this company.
    publish_description: bool = True
    #: The company's own website. Optional; when given it is also compared with onboarded
    #: employers' websites, which catches a company whose names differ.
    website: Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)] | None = None

    @model_validator(mode="after")
    def validate_provider_config(self) -> "SourceInput":
        if self.provider == "workday" and not self.workday_host:
            raise ValueError("Workday requires the host of the public career site")
        if self.provider != "workday" and (self.workday_host or self.india_facet):
            raise ValueError("Workday settings only apply to Workday boards")
        return self


_WORKDAY_HOST = re.compile(r"^[a-z0-9-]+\.wd[0-9]+\.myworkdayjobs\.com$")


class CareerSiteLink(ApiSchema):
    company: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    url: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]

    def config(self) -> SourceInput:
        link = urlsplit(self.url)
        host = (link.hostname or "").lower()
        if link.scheme != "https" or link.netloc.lower() != host:
            raise ValueError("Use a public HTTPS career-site URL")
        parts = [part for part in link.path.split("/") if part]

        def board(provider: Provider, name: str | None) -> SourceInput:
            if not name:
                raise ValueError("The career-board URL names no company")
            return SourceInput(company=self.company, provider=provider, board=name)

        if host in {"job-boards.greenhouse.io", "boards.greenhouse.io"} and parts:
            return board("greenhouse", parts[0])
        if host in {"jobs.lever.co", "jobs.eu.lever.co"}:
            return board("lever", parts[0] if parts else None)
        if host == "jobs.ashbyhq.com":
            return board("ashby", parts[0] if parts else None)
        if host in {"jobs.smartrecruiters.com", "careers.smartrecruiters.com"}:
            return board("smartrecruiters", parts[0] if parts else None)
        if host.endswith(".recruitee.com") and host.count(".") == 2:
            return board("recruitee", host.split(".")[0])
        if _WORKDAY_HOST.match(host):
            if parts and re.fullmatch(r"[a-z]{2}-[a-z]{2}", parts[0], flags=re.IGNORECASE):
                parts = parts[1:]
            if parts:
                return SourceInput(
                    company=self.company, provider="workday", board=parts[0], workday_host=host
                )
        raise ValueError(
            "Use a Greenhouse, Lever, Ashby, SmartRecruiters, Recruitee or Workday career-board URL"
        )


class SourceImport(ApiSchema):
    # No cap on how many companies there are; this only bounds one request's body.
    sites: list[CareerSiteLink] = Field(min_length=1, max_length=5000)
    #: Switch on every new board read through a public API (not Workday).
    enable_api_boards: bool = False
    #: Older name for the same switch, kept for existing callers: Greenhouse boards only.
    enable_greenhouse: bool = False


class SourceImportResult(ApiSchema):
    created: int
    existing: int
    enabled: int
    #: Created but held back: the company is already an approved employer on BharatPath.
    blocked: int = 0


class SyncAllResult(ApiSchema):
    queued: int


EmployerMatch = Literal["auto", "same", "different"]


class SourceUpdate(ApiSchema):
    enabled: bool | None = None
    publish_description: bool | None = None
    #: `same` blocks the board as an onboarded employer, `different` shows it despite a
    #: name match, `auto` goes back to comparing names.
    employer_match: EmployerMatch | None = None

    @model_validator(mode="after")
    def validate_change(self) -> "SourceUpdate":
        if (
            self.enabled is None
            and self.publish_description is None
            and self.employer_match is None
        ):
            raise ValueError("Provide a career-site setting to update")
        return self


class SourceView(SourceInput):
    id: UUID
    enabled: bool
    blocked: bool = False
    blocked_by: str | None = None
    employer_match: EmployerMatch = "auto"
    #: Open listings read from this board that are not deleted.
    listings: int = 0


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
    exposure_id: UUID | None = Field(default=None, exclude_if=lambda x: x is None)
    match_band: str | None = Field(default=None, exclude_if=lambda x: x is None)
    fit_reasons: list[str] = Field(default_factory=list, exclude_if=lambda x: not x)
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
    skipped: int = 0
    unmatched: list[str] | None = None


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


# -- staff-managed listings ---------------------------------------------------

WorkModeValue = Literal["ONSITE", "HYBRID", "REMOTE"]
AdminJobStatus = Literal[
    "live",
    "closed",
    "held",
    "hidden",
    "expired",
    "aged",
    "duplicate",
    "deleted",
    "paused",
    "blocked",
]
AdminJobFilter = Literal[
    "all",
    "live",
    "closed",
    "held",
    "hidden",
    "expired",
    "aged",
    "duplicate",
    "deleted",
    "paused",
    "blocked",
]


Text80 = Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)]
Text120 = Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)]
Url2000 = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=300)]
Place = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=200)]
Skill = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
Years = Annotated[int, Field(ge=0, le=60)]
Description = Annotated[str, StringConstraints(max_length=30_000)]


class JobWrite(ApiSchema):
    """What staff type when they add a listing under a source."""

    title: Title
    locations: list[Place] = Field(min_length=1, max_length=10)
    apply_url: Url2000
    source_url: Url2000 | None = None
    description: Description = ""
    work_mode: WorkModeValue | None = None
    employment_type: Text80 | None = None
    department: Text120 | None = None
    experience_min_years: Years | None = None
    experience_max_years: Years | None = None
    valid_through: datetime | None = None
    compensation: Compensation | None = None
    skills: list[Skill] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def validate_experience(self) -> "JobWrite":
        low, high = self.experience_min_years, self.experience_max_years
        if low is not None and high is not None and high < low:
            raise ValueError("Maximum experience is below the minimum")
        return self


class JobPatch(ApiSchema):
    """Any subset of `JobWrite`. A field left out is left alone; null clears an optional one."""

    title: Title | None = None
    locations: list[Place] | None = Field(default=None, min_length=1, max_length=10)
    apply_url: Url2000 | None = None
    source_url: Url2000 | None = None
    description: Description | None = None
    work_mode: WorkModeValue | None = None
    employment_type: Text80 | None = None
    department: Text120 | None = None
    experience_min_years: Years | None = None
    experience_max_years: Years | None = None
    valid_through: datetime | None = None
    compensation: Compensation | None = None
    skills: list[Skill] | None = Field(default=None, max_length=20)


class AdminJob(ApiSchema):
    id: UUID
    external_id: str
    title: str
    locations: list[str]
    origin: Literal["import", "manual"]
    status: AdminJobStatus
    status_note: str | None = None
    apply_url: str
    source_url: str
    posted_at: datetime | None = None
    first_seen_at: datetime
    last_verified_at: datetime
    admin_edited: bool
    duplicate_of: UUID | None = None
    review_reason: str | None = None


class AdminJobDetail(AdminJob):
    description: str = ""
    work_mode: str | None = None
    employment_type: str | None = None
    department: str | None = None
    experience_min_years: int | None = None
    experience_max_years: int | None = None
    valid_through: datetime | None = None
    compensation: Compensation | None = None
    skills: list[str] = Field(default_factory=list)


class FeedCount(ApiSchema):
    """How many jobs the candidate's feed lists for a set of filters."""

    count: int


class AdminJobPage(ApiSchema):
    items: list[AdminJob]
    #: Listings matching the filter, and how many the source holds in each status.
    total: int
    counts: dict[str, int]
    next_cursor: str | None = None


class PlaceView(ApiSchema):
    name_key: str
    name: str
    origin: Literal["learned", "staff"]
    jobs_seen: int


class PlacePage(ApiSchema):
    items: list[PlaceView]
    total: int
    next_cursor: str | None = None


class PlaceWrite(ApiSchema):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=60)]
