"""jobs - Pydantic request/response DTOs

Composer, validation, publish gate, lifecycle.

Separate Create / Update / Read schemas. ORM models are never exposed
directly - the schema IS the API contract, and for several modules it is also
where an invariant is enforced structurally.

**Money is integer paise**, never a float and never rupees, and the fields say
so in their names. **Salary is mandatory** (PRD 5.2): a job without a range is
refused here and by a NOT NULL in the database.

**No request carries a status.** A job moves through its lifecycle only through
the publish, pause and close actions, so the publish gate cannot be bypassed by
sending `"status": "PUBLISHED"` in an edit -- `extra="forbid"` makes that a 422.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints, model_validator

from app.core.schemas import ApiSchema
from app.modules.applications.schemas import ApplicationStage
from app.modules.jobs.details import (
    CandidateJobDetails,
    CandidateScreening,
    JobDetails,
    check_against_columns,
    screening_version,
)

WorkMode = Literal["ONSITE", "HYBRID", "REMOTE", "FIELD"]
#: The orders a candidate can read the job feed in (2026-12-15). `relevant` is the job engine;
#: `newest` is by posted date; `deadline` is closing soonest first.
JobSort = Literal["relevant", "newest", "deadline"]
#: The orders an employer can list their own jobs in. `created` is when the
#: job was made, not published, so a draft has a place too.
EmployerJobSort = Literal["created", "title", "applicants", "pay"]
JobStatus = Literal["DRAFT", "PUBLISHED", "PAUSED", "CLOSED"]

#: The `jobs` salary columns are 32-bit integers. Refused here rather than
#: overflowing into a 500. In paise this is about Rs 2.1 crore.
MAX_SALARY_MINOR = 2_147_483_647

Skill = Annotated[str, Field(min_length=1, max_length=80)]
#: Trimmed before it is measured, so spaces are neither (2026-12-24).
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=255)]
Description = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=20, max_length=20_000)
]


class _Base(ApiSchema):
    """Every schema in this module. `ApiSchema` strips the control
    characters Postgres cannot store -- see `app/core/schemas.py`."""


class CreateJobRequest(_Base):
    title: Title
    description: Description
    skills: Annotated[list[Skill], Field(default_factory=list, max_length=50)]
    location: Annotated[str | None, Field(default=None, max_length=255)] = None
    work_mode: WorkMode | None = None
    #: Experience required, in months. Never an age, and never a proxy for one
    #: (invariant 5): a requirement is about what someone has done.
    experience_min_months: Annotated[int | None, Field(default=None, ge=0, le=600)] = None
    salary_min_minor: Annotated[int, Field(ge=0, le=MAX_SALARY_MINOR)]
    salary_max_minor: Annotated[int, Field(ge=0, le=MAX_SALARY_MINOR)]
    #: The lowest score an applicant needs. 700 is the base every candidate
    #: has, so a threshold below it filters nothing.
    min_score: Annotated[int | None, Field(default=None, ge=700, le=990)] = None
    #: The rest of the posting. Optional, so a client that sends only the
    #: columns above still creates a valid draft. See `jobs/details.py`.
    details: JobDetails = Field(default_factory=JobDetails)

    @model_validator(mode="after")
    def _salary_range(self) -> CreateJobRequest:
        if self.salary_max_minor < self.salary_min_minor:
            raise ValueError("salary_max_minor is below salary_min_minor")
        problem = check_against_columns(
            self.details, skills=self.skills, experience_min_months=self.experience_min_months
        )
        if problem:
            raise ValueError(problem)
        return self


class PartialJobRequest(CreateJobRequest):
    """Explicit incomplete draft. Only a subsequent complete save unlocks publication."""

    partial: Literal[True]
    title: str = Field(default="", max_length=255)
    description: str = Field(default="", max_length=20000)
    missing_pay: list[Literal["min", "max"]] = Field(default_factory=list, max_length=2)


class UpdateJobRequest(_Base):
    """A partial edit, allowed only while the job is a draft or paused. The
    salary range is re-checked against the stored values, because an edit may
    send only one end of it."""

    title: Title | None = None
    description: Description | None = None
    skills: Annotated[list[Skill] | None, Field(default=None, max_length=50)] = None
    location: Annotated[str | None, Field(default=None, max_length=255)] = None
    work_mode: WorkMode | None = None
    experience_min_months: Annotated[int | None, Field(default=None, ge=0, le=600)] = None
    salary_min_minor: Annotated[int | None, Field(default=None, ge=0, le=MAX_SALARY_MINOR)] = None
    salary_max_minor: Annotated[int | None, Field(default=None, ge=0, le=MAX_SALARY_MINOR)] = None
    min_score: Annotated[int | None, Field(default=None, ge=700, le=990)] = None
    #: Replaces the whole document when sent. Sections are not merged: the
    #: composer always holds the full posting, and a merge would make removing
    #: a responsibility or a screening question impossible to express.
    details: JobDetails | None = None

    @model_validator(mode="after")
    def _something(self) -> UpdateJobRequest:
        if not self.model_fields_set:
            raise ValueError("send at least one field to change")
        for required in (
            "title",
            "description",
            "skills",
            "salary_min_minor",
            "salary_max_minor",
            "details",
        ):
            if required in self.model_fields_set and getattr(self, required) is None:
                raise ValueError(f"{required} cannot be cleared")
        return self


class ChangeEntry(_Base):
    at: datetime
    fields: list[str]


#: The employer bought an AI Interview for this job, by voice or on camera
#: (2026-12-24). Only applicants they pass are invited to it.
AiInterviewKind = Literal["AUDIO", "VIDEO"]


class JobResponse(_Base):
    incomplete: bool = False
    missing_pay: list[str] = Field(default_factory=list)
    history: list[ChangeEntry] = Field(default_factory=list)
    insights: dict[str, int | float | None] = Field(default_factory=dict)

    id: uuid.UUID
    title: str
    description: str
    skills: list[str]
    location: str | None = None
    work_mode: str | None = None
    experience_min_months: int | None = None
    salary_min_minor: int
    salary_max_minor: int
    min_score: int | None = None
    details: JobDetails = Field(default_factory=JobDetails)
    status: JobStatus
    published_at: datetime | None = None
    closed_at: datetime | None = None
    created_at: datetime
    ai_interview: AiInterviewKind | None = None


class ApplicationStageCounts(_Base):
    """A job's pipeline, counted.

    **Where the applications are now, not where they have been.** Each one is
    at exactly one stage, so `by_stage` sums to `total`: someone shortlisted
    after being viewed is counted under SHORTLISTED alone, not under both.
    Every stage is present, zeros included.
    """

    total: int = Field(description="Every application ever filed on this job.")
    by_stage: dict[ApplicationStage, int]


class JobListItem(JobResponse):
    """A job as the employer's list draws it: the job, and its funnel.

    The counts are on the row rather than behind a request per job. A list of
    thirteen jobs is thirteen more round trips otherwise, and the table needs
    all of them before it can draw anything.
    """

    application_counts: ApplicationStageCounts


class JobDetailResponse(JobResponse):
    """One job, opened: the job, and where its applications stand now."""

    application_counts: ApplicationStageCounts


class JobLocationOptions(_Base):
    """The places the organisation's own jobs name, for the list's filter."""

    items: list[str]


EligibilityStatus = Literal["ELIGIBLE", "BELOW_THRESHOLD", "SCORE_PENDING"]


class BoardJobSummary(_Base):
    exposure_id: uuid.UUID | None = Field(default=None, exclude_if=lambda x: x is None)
    fit_reasons: list[str] = Field(default_factory=list, exclude_if=lambda x: not x)
    missing_skills: list[str] = Field(default_factory=list, exclude_if=lambda x: not x)
    walk_in_date: date | None = Field(default=None, exclude_if=lambda x: x is None)
    match_band: Literal["High", "Medium", "Low"] | None = Field(
        default=None, exclude_if=lambda x: x is None
    )
    pay_period: str = Field(default="", exclude_if=lambda x: not x)
    pay_kind: str = Field(default="", exclude_if=lambda x: not x)

    """A published job as a candidate sees it in search.

    **No `min_score`.** A candidate who sees their own score and a job's
    threshold side by side learns the gap, which is the explanation the client
    ruled out (R11). They get `eligibility` instead. No `tenant_id` and no
    status either: everything on the board is published, and which tenant row
    an employer is stored under is ours.
    """

    id: uuid.UUID
    title: str
    employer_name: str | None = None
    #: The employer's logo, a presigned link that expires; null without one
    #: (2026-10-09). Re-fetch the page rather than caching the link.
    employer_logo_url: str | None = None
    skills: list[str]
    location: str | None = None
    work_mode: str | None = None
    experience_min_months: int | None = None
    salary_min_minor: int
    salary_max_minor: int
    #: False when the employer chose not to show the range. The numbers are
    #: still sent (the salary filter compares against them, and PRD 5.2 makes
    #: the range mandatory); a client draws "Not disclosed" instead.
    salary_disclosed: bool = True
    published_at: datetime
    #: The last day applications are taken, as the employer set it (an Indian calendar day);
    #: null when they set none. Shown on the card, and what the "closing soon" order sorts by.
    deadline: date | None = None
    eligibility: EligibilityStatus
    #: False when the role asks for more experience than the profile shows.
    experience_met: bool = True
    application_id: uuid.UUID | None = None
    application_stage: (
        Literal[
            "SUBMITTED",
            "VIEWED",
            "SHORTLISTED",
            "INTERVIEW",
            "DECISION",
            "HIRED",
            "REJECTED",
            "WITHDRAWN",
            "EXPIRED",
        ]
        | None
    ) = None
    ai_interview: AiInterviewKind | None = None
    #: The candidate bookmarked this job (2026-12-01). Theirs alone: no
    #: employer is told, and nothing ranks or scores on it.
    saved: bool = False


class BoardJobDetail(BoardJobSummary):
    description: str
    #: The candidate's projection of the posting: no hiring manager, no
    #: screening questions, no internal settings (`jobs/details.py`).
    details: CandidateJobDetails = Field(default_factory=CandidateJobDetails)
    #: True when `details.application` carries a link or an email this
    #: candidate may use. False for an ineligible or held-back candidate,
    #: whose copy of the posting has both withheld.
    can_apply_externally: bool = False
    #: The questions the apply form asks, in order, and their `version`.
    #: Empty questions: apply with the job id alone, as before. Otherwise
    #: send `screening` with this version on `POST /candidate/applications`.
    screening: CandidateScreening = Field(
        default_factory=lambda: CandidateScreening(version=screening_version([]))
    )


class RecommendedJob(BoardJobSummary):
    """A board job recommended on the candidate's home screen.

    Everything the board shows and nothing more, plus which of the job's
    skills the candidate shares -- their own information, in the job's
    spelling. **No relevance number**: the order is the ranking, and a number
    beside a job reads like a second score.
    """

    matched_skills: list[str]
    #: Why it ranked here, as short codes the client words (2026-11-23):
    #: STRONG_SKILLS_MATCH, SOME_SKILLS_MATCH, ROLE_MATCH, EXPERIENCE_FITS,
    #: PREFERRED_LOCATION, REMOTE, SALARY_FITS, EDUCATION_FITS,
    #: INDUSTRY_MATCH, ENTRY_LEVEL. Never a number.
    match_reasons: list[str] = Field(default_factory=list)


class RankingEvent(_Base):
    event: Literal["seen", "open", "dismiss", "hide_company", "reset"]
    exposure_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)


class RecommendedJobs(_Base):
    """One section, best match first. `next_offset` pages further into the
    same ranking (2026-11-23); null at the end."""

    items: list[RecommendedJob]
    #: False when there is nothing to match on -- no applications yet, or a
    #: profile with no skills and no role. A client draws a prompt ("apply to
    #: a job", "add your skills") rather than an empty list.
    has_basis: bool
    next_offset: int | None = None


class ThresholdPreviewResponse(_Base):
    """How many visible candidates would clear a threshold -- coarsely.

    Never an exact small number; see `jobs/domain.py` for why an exact count
    here is a way to learn one person's score.
    """

    min_score: int
    approximate_count: int = Field(
        description="Rounded down to the nearest ten. 0 when fewer_than_ten is true."
    )
    fewer_than_ten: bool


class BoardSkillOptions(ApiSchema):
    """Skills to offer in the board's skill filter (2026-11-23). Labels
    only: no count, so a rare skill says nothing about how few jobs ask."""

    items: list[str]


class PublicJobSummary(_Base):
    """Public listing fields only. No thresholds, contacts or candidate state."""

    id: uuid.UUID
    title: str
    employer_name: str
    employer_type: str | None = None
    industry: str | None = None
    location: str | None = None
    work_mode: str | None = None
    experience_min_months: int | None = None
    job_type: str | None = None
    employment_type: str | None = None
    salary_period: str | None = None
    salary_min_minor: int | None = None
    salary_max_minor: int | None = None
    skills: list[str]
    published_at: datetime
    ai_interview: AiInterviewKind | None = None


class SavedJobState(ApiSchema):
    """The answer to saving or unsaving a job: where the bookmark now stands."""

    job_id: uuid.UUID
    saved: bool
    #: When it was saved; null once unsaved.
    saved_at: datetime | None = None


class SavedJob(BoardJobSummary):
    """A job on the candidate's saved list (2026-12-01).

    Everything a board card shows, plus `is_open`. A saved job that closed,
    paused, or whose organisation was suspended **stays on the list** with
    `is_open: false`, so the candidate can see what happened to it; its
    detail screen answers 404 like any job off the board. Still no
    `min_score`.
    """

    saved: bool = True
    saved_at: datetime
    #: True while the job takes applications. False: show it as no longer
    #: open, and do not link to the detail screen or offer to apply.
    is_open: bool
