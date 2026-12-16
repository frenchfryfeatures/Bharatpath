"""applications - Pydantic request/response DTOs

Apply, stages, withdraw, expiry, hire confirm.

Separate Create / Update / Read schemas. ORM models are never exposed
directly - the schema IS the API contract, and for several modules it is also
where an invariant is enforced structurally.

**An apply request is a job id and nothing else.** No stage, no tenant, and no
score: eligibility is judged against the stored score, and `extra="forbid"`
makes a smuggled field a 422 rather than something quietly ignored.

**Two readers, two shapes.** The candidate sees their own board: stages, who
moved them, the interview. The employer's team sees its pipeline, including
its own notes and which team member acted. A note is never in a candidate
schema -- it is what a recruiter writes about someone, not to them.
"""

from __future__ import annotations

import uuid
from datetime import date as date_
from datetime import datetime
from typing import Annotated, Literal

from pydantic import AwareDatetime, ConfigDict, Field, field_validator

from app.core.schemas import ApiSchema
from app.modules.applications.domain import MAX_LONG_ANSWER_CHARS
from app.modules.discovery.domain import MAX_CARD_SKILLS, MAX_EXPERIENCE_YEARS, displayable_skills
from app.modules.discovery.schemas import Badge, ScoreBand
from app.modules.resume.schemas import SharedResumeView

ApplicationStage = Literal[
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
#: `applications.domain.EMPLOYER_TARGETS`, as a type.
EmployerTarget = Literal["VIEWED", "SHORTLISTED", "INTERVIEW", "DECISION", "REJECTED"]
#: `applications.domain.STATUS_STAGES`, as a type: the candidate board's tabs.
ApplicationStatus = Literal["ACTIVE", "CLOSED"]
HireConfirmation = Literal["NONE", "PENDING", "DISPUTED", "CONFIRMED"]
EventKind = Literal["STAGE_CHANGED", "INTERVIEW_SCHEDULED", "HIRE_PROPOSED", "HIRE_DISPUTED"]
Actor = Literal["CANDIDATE", "EMPLOYER", "SYSTEM"]


class _Base(ApiSchema):
    """Every schema in this module. `ApiSchema` strips the control
    characters Postgres cannot store -- see `app/core/schemas.py`."""


#: One answer: text for yes/no, single choice, short and long answers and
#: numbers; a list of options for multiple choice; null to skip an optional
#: question. Bounds here are only the outer limit -- `domain.check_screening`
#: holds each type to its own.
ScreeningAnswerValue = (
    Annotated[str, Field(max_length=MAX_LONG_ANSWER_CHARS)]
    | Annotated[list[Annotated[str, Field(max_length=80)]], Field(max_length=10)]
    | None
)


class ScreeningAnswer(_Base):
    question_id: Annotated[str, Field(min_length=1, max_length=40)]
    value: ScreeningAnswerValue = None


class ScreeningSubmission(_Base):
    """The answers to a job's screening questions, and the `version` of the
    questions they answer (`BoardJobDetail.screening.version`)."""

    version: Annotated[str, Field(min_length=1, max_length=64)]
    answers: Annotated[list[ScreeningAnswer], Field(max_length=10)] = Field(default_factory=list)


class ApplyRequest(_Base):
    """A job id, and the answers to its screening questions when it asks any
    (2026-11-26). Nothing else: the stage, the tenant and the score are never
    the candidate's to send."""

    job_id: uuid.UUID
    #: Required when the job asks questions; leave out for a job that asks
    #: none. A retry of an apply that already went through returns the
    #: application, whatever is sent here.
    screening: ScreeningSubmission | None = None
    expected_resume_version_id: uuid.UUID | None = None
    interview_adjustments: str | None = Field(default=None, max_length=500)


class InterviewDetails(_Base):
    """The interview card (SRS 1.13.2). The platform hosts no call; the link
    is the employer's own."""

    interview_at: datetime
    meeting_url: str


# ---------------------------------------------------------------------------
# The candidate's board
# ---------------------------------------------------------------------------
class ApplicationResponse(_Base):
    """One of the candidate's own applications, for their Application Board.

    The job is named but not reproduced: its threshold, like everywhere a
    candidate reads a job, is absent.
    """

    id: uuid.UUID
    job_id: uuid.UUID
    job_title: str | None = None
    employer_name: str | None = None
    #: The employer's logo, a presigned link that expires; null without one.
    employer_logo_url: str | None = None
    stage: ApplicationStage
    #: PENDING is the candidate's cue to confirm or dispute.
    hire_confirmation: HireConfirmation = "NONE"
    interview: InterviewDetails | None = None
    created_at: datetime
    updated_at: datetime
    #: True when this response is an application that already existed.
    repeated: bool = False


class CandidateHistoryItem(_Base):
    """One step on the board. Who acted, as a party -- never which recruiter."""

    kind: EventKind
    from_stage: ApplicationStage | None
    to_stage: ApplicationStage
    by: Actor
    occurred_at: datetime


class BoardFilters(_Base):
    """The board's query string.

    Unknown parameters are ignored, as they are on every endpoint that declares
    its parameters one by one. React Native's fetch adds `_=<time>` to a GET it
    is told not to cache, and refusing that broke the board on every phone."""

    model_config = ConfigDict(extra="ignore")

    tab: Literal["ACTIVE", "ACTION", "HIRED", "CLOSED", "ALL"] = "ACTIVE"
    status: (
        Literal[
            "SUBMITTED",
            "VIEWED",
            "SHORTLISTED",
            "INTERVIEW",
            "DECISION",
            "PENDING",
            "DISPUTED",
            "HIRED",
            "REJECTED",
            "WITHDRAWN",
            "EXPIRED",
        ]
        | None
    ) = None
    q: str = Field(default="", max_length=120)
    company: str = Field(default="", max_length=255)
    sort: Literal["updated", "newest", "oldest"] = "updated"
    days: int | None = Field(default=None, ge=1, le=90)
    start: date_ | None = None
    end: date_ | None = None
    cursor: str | None = Field(default=None, max_length=512)
    limit: int = Field(default=25, ge=1, le=100)


class BoardItem(ApplicationResponse):
    hired_at: datetime | None = None


class BoardPage(_Base):
    items: list[BoardItem]
    counts: dict[str, int]
    companies: list[str]
    total: int
    next_cursor: str | None


class ApplicationDetailResponse(ApplicationResponse):
    submitted_resume_id: uuid.UUID | None = None
    history: list[CandidateHistoryItem]


# ---------------------------------------------------------------------------
# The employer's pipeline
# ---------------------------------------------------------------------------
class MoveStageRequest(_Base):
    stage: EmployerTarget
    note: str | None = Field(default=None, max_length=1000)


class ScheduleInterviewRequest(_Base):
    """A time with its zone, and a link. A naive time is a 422: "10:00" means
    something different in Pune and in the server's UTC."""

    interview_at: AwareDatetime
    meeting_url: str = Field(min_length=1, max_length=1024)


class ApplicantCard(_Base):
    """Who applied, as a pipeline list shows them (2026-10-05): a name and
    the search card's facts. **No contact and no score** -- the band is what a
    list carries; the number, phone, email and CV are on the opened
    application. Every list page that carries these is audited."""

    full_name: Annotated[str | None, Field(default=None, max_length=200)] = None
    band: ScoreBand | None
    experience_years: Annotated[int, Field(ge=0, le=MAX_EXPERIENCE_YEARS)]
    skills: Annotated[list[str], Field(max_length=MAX_CARD_SKILLS)]
    badges: list[Badge]
    city: Annotated[str | None, Field(default=None, max_length=100)] = None
    state_code: Annotated[str | None, Field(default=None, min_length=2, max_length=2)] = None

    @field_validator("skills", mode="before")
    @classmethod
    def _only_displayable(cls, value: object) -> list[str]:
        if not isinstance(value, list | tuple):
            raise ValueError("skills must be a list")
        return displayable_skills(value)


class ApplicantProfile(ApplicantCard):
    """The applicant in full, on one opened application (2026-10-05): contact
    details, the available display score and the submitted CV. Each
    response that carries it is one audit row. **`score` is the display
    score, never the stored value** (R4)."""

    phone: str | None = None
    email: str | None = None
    score: int | None
    resume: SharedResumeView | None = Field(
        default=None,
        description="Present for an authorized recruiter when the submitted CV can be read.",
    )


class EmployerApplicationSummary(_Base):
    """An application in the employer's pipeline.

    **The application, not the person.** Who applied is the separate
    `candidate` block on the list row (`ApplicantCard`) and the opened
    application (`ApplicantProfile`), both audited; nothing here names them.
    """

    id: uuid.UUID
    job_id: uuid.UUID
    candidate_id: uuid.UUID
    stage: ApplicationStage
    hire_confirmation: HireConfirmation
    interview: InterviewDetails | None = None
    created_at: datetime
    updated_at: datetime


class EmployerHistoryItem(_Base):
    kind: EventKind
    from_stage: ApplicationStage | None
    to_stage: ApplicationStage
    by: Actor
    #: The team member, for an employer action. Absent for the candidate's and
    #: the system's.
    actor_id: uuid.UUID | None
    note: str | None
    occurred_at: datetime


class EmployerApplicationListItem(EmployerApplicationSummary):
    """A row of the pipeline list, carrying its job's label.

    The list spans every job when no `job_id` is given, so each row names its
    own job -- otherwise a board of forty cards is forty more requests to
    learn what each was an application for. The job is the organisation's
    own; nothing here is about the candidate.
    """

    job_title: str | None = None
    job_location: str | None = None
    candidate: ApplicantCard | None = Field(
        default=None,
        description="Who applied. Null while an integrity review hides the candidate "
        "from employers, or once their account is closed.",
    )


class ScreeningAnswerView(_Base):
    """One question as the candidate was asked it, and their answer. The
    words and options are the ones on the job **when they applied**, kept on
    the application, so a later edit of the job never changes what an old
    answer means."""

    question_id: str
    question: str
    type: str
    options: list[str] = Field(default_factory=list)
    mandatory: bool
    #: Null when the candidate skipped an optional question.
    answer: str | list[str] | None = None
    #: For a knockout question, whether the answer was one the employer
    #: accepts. Null for an ordinary question. Recorded, never enforced.
    meets_knockout: bool | None = None


class EmployerApplicationDetail(EmployerApplicationSummary):
    interview_adjustments: str | None = None
    history: list[EmployerHistoryItem]
    screening_answers: list[ScreeningAnswerView] | None = Field(
        default=None,
        description="The applicant's answers to the job's screening questions. Null when "
        "the job asked none, or while `candidate` is null.",
    )
    candidate: ApplicantProfile | None = Field(
        default=None,
        description="The applicant in full: contact, display score and CV. Null while an "
        "integrity review hides the candidate from employers, or once their account is closed.",
    )


# ---------------------------------------------------------------------------
# The employer dashboard
# ---------------------------------------------------------------------------
# Counts of the organisation's own pipeline. **Still not a candidate profile**:
# no name, contact or score anywhere below, and no candidate id either -- every
# item names an application, which is the handle the pipeline screens take.
class JobCounts(_Base):
    """The organisation's jobs by state. `active` is PUBLISHED: on the board."""

    total: int
    active: int
    draft: int
    paused: int
    closed: int


class ApplicationCounts(_Base):
    total: int = Field(description="Every application ever received, whatever its stage.")
    open: int = Field(
        description="Still in the pipeline: not hired, rejected, withdrawn or expired."
    )
    distinct_candidates: int = Field(
        description="People, not applications. A candidate who reapplied counts once."
    )
    new_last_7_days: int
    new_last_30_days: int
    #: Where the applications stand now; every stage present, summing to `total`.
    by_stage: dict[ApplicationStage, int]


class NeedsAttention(_Base):
    """What is waiting on the employer's team, or on a candidate's answer."""

    unreviewed: int = Field(description="SUBMITTED: nobody has opened them yet.")
    interviews_to_schedule: int = Field(description="At INTERVIEW with no time booked.")
    interviews_next_7_days: int
    hires_awaiting_candidate: int = Field(
        description="Hire proposed; the candidate has not confirmed."
    )
    hires_disputed: int = Field(description="The candidate says the hire did not happen.")
    expiring_within_7_days: int = Field(
        description=(
            "Open applications the employer has not acted on for long enough that "
            "they expire within seven days unless someone moves them."
        )
    )


class RevealCounts(_Base):
    """Candidates whose full profile the organisation has opened (the reveal).

    Distinct people: opening the same candidate again is not counted twice,
    as it is not charged against the organisation's caps twice.
    """

    total: int
    last_7_days: int


class TopJob(_Base):
    job_id: uuid.UUID
    title: str
    status: Literal["DRAFT", "PUBLISHED", "PAUSED", "CLOSED"]
    applications: int
    open: int
    new_last_7_days: int
    unreviewed: int = Field(description="SUBMITTED: nobody has opened them yet.")
    hired: int
    last_applied_at: datetime


class HiringFunnel(_Base):
    """How many applications ever got this far, over all time. One rejected
    after an interview still counts at `interview`, so no step is larger than
    the one before it."""

    applied: int
    viewed: int
    shortlisted: int
    interview: int
    decision: int
    hired: int


class ReviewSpeed(_Base):
    """How quickly the team gets to what comes in."""

    median_hours_to_first_view: float | None = Field(
        description=(
            "Typical hours from applying to the team first opening it, over "
            "applications of the last 90 days. Null when none has been opened."
        )
    )
    opened: int = Field(description="How many applications that figure is taken over.")
    oldest_unreviewed_at: datetime | None = Field(
        description="When the longest-waiting unopened application arrived."
    )


class QuietJob(_Base):
    job_id: uuid.UUID
    title: str
    published_at: datetime


class JobsWithoutApplicants(_Base):
    """Published jobs nobody has applied to: the postings worth another look."""

    total: int
    #: Longest published first, at most five.
    jobs: list[QuietJob]


class UpcomingInterview(_Base):
    application_id: uuid.UUID
    job_id: uuid.UUID
    job_title: str
    interview_at: datetime
    meeting_url: str


class DailyApplications(_Base):
    #: A calendar day in India (IST).
    date: date_
    count: int


class EmployerDashboard(_Base):
    generated_at: datetime
    jobs: JobCounts
    applications: ApplicationCounts
    needs_attention: NeedsAttention
    candidates_revealed: RevealCounts
    #: Busiest first, jobs with at least one application only.
    top_jobs: list[TopJob]
    #: The next few booked interviews, soonest first.
    upcoming_interviews: list[UpcomingInterview]
    #: Thirty IST days ending today, oldest first, zeros included.
    applications_per_day: list[DailyApplications]
    funnel: HiringFunnel
    review_speed: ReviewSpeed
    jobs_without_applicants: JobsWithoutApplicants


class ActivityItem(_Base):
    """One step in the organisation's pipeline, for the recent-activity feed.

    The history item a pipeline detail shows, with the job it belongs to. No
    note: a feed is read by the whole team at a glance, and a note is read on
    the application it was written about.
    """

    id: uuid.UUID
    application_id: uuid.UUID
    job_id: uuid.UUID
    job_title: str | None
    kind: EventKind
    from_stage: ApplicationStage | None
    to_stage: ApplicationStage
    by: Actor
    #: The team member, for an employer action. Absent for the candidate's and
    #: the system's.
    actor_id: uuid.UUID | None
    occurred_at: datetime


# --- messages to an applicant (2026-09-29) ------------------------------------------
class SendMessageRequest(_Base):
    """INTERVIEW needs `scheduled_at` (and may carry a meeting `link`);
    ASSESSMENT needs the assessment's `link` (and may carry a deadline in
    `scheduled_at`); GENERAL needs neither."""

    kind: Literal["INTERVIEW", "ASSESSMENT", "GENERAL"]
    body: str = Field(min_length=1, max_length=2000)
    scheduled_at: AwareDatetime | None = Field(
        default=None, description="The interview time, or the assessment's deadline."
    )
    link: str | None = Field(default=None, max_length=1024, description="An https link.")


class EmployerMessageResponse(_Base):
    id: uuid.UUID
    kind: Literal["INTERVIEW", "ASSESSMENT", "GENERAL"]
    body: str
    scheduled_at: datetime | None
    link: str | None
    sender_id: uuid.UUID | None = Field(description="The member of the team who sent it.")
    created_at: datetime


class CandidateMessageResponse(_Base):
    """A message as the candidate reads it. **Which recruiter wrote it is the
    employer's** and is not here, as with a stage change's actor."""

    id: uuid.UUID
    kind: Literal["INTERVIEW", "ASSESSMENT", "GENERAL"]
    body: str
    scheduled_at: datetime | None
    link: str | None
    employer_name: str | None
    #: The employer's logo, a presigned link that expires; null without one.
    employer_logo_url: str | None = None
    created_at: datetime


# ---------------------------------------------------------------------------
# The shortlist (2026-10-05)
# ---------------------------------------------------------------------------
#: `applications.domain.SHORTLIST_STATUSES`, as a type.
ShortlistStatus = Literal["SAVED", "INVITED", "ACCEPTED", "DECLINED", "CANCELLED"]
InvitationStatus = Literal["INVITED", "ACCEPTED", "DECLINED", "CANCELLED"]


class ShortlistRequest(_Base):
    """Keep a candidate you have opened, or invite them to one of your jobs."""

    candidate_id: uuid.UUID
    job_id: uuid.UUID | None = Field(
        default=None,
        description="A PUBLISHED job of yours: the candidate is invited and told, and "
        "on accepting lands in your pipeline at SHORTLISTED. Leave out to save them "
        "privately; they are not told.",
    )


class ShortlistEntry(_Base):
    """One row of the organisation's shortlist."""

    id: uuid.UUID
    candidate_id: uuid.UUID
    job_id: uuid.UUID | None
    job_title: str | None = None
    status: ShortlistStatus
    application_id: uuid.UUID | None = Field(
        description="Set once the candidate accepted: open it in the pipeline."
    )
    created_at: datetime
    updated_at: datetime
    answered_at: datetime | None
    candidate: ApplicantCard | None = Field(
        default=None,
        description="Who it is, on the list only. Null while an integrity review hides "
        "the candidate, or once their account is closed.",
    )


class ShortlistInvitationState(_Base):
    id: uuid.UUID
    job_id: uuid.UUID
    status: InvitationStatus
    application_id: uuid.UUID | None


class CandidateShortlistState(_Base):
    """What the opened profile's Shortlist button should say: whether the
    organisation saved this candidate, and every invitation it sent them."""

    saved_id: uuid.UUID | None = Field(
        default=None, description="The SAVED row's id, to remove it; null if not saved."
    )
    invitations: list[ShortlistInvitationState] = Field(default_factory=list)


class ShortlistInvitation(_Base):
    """An invitation as the candidate sees it. Never who at the employer sent it."""

    id: uuid.UUID
    job_id: uuid.UUID
    job_title: str | None = Field(
        description="Null once the job has left the board; it can then not be accepted."
    )
    employer_name: str | None
    #: The employer's logo, a presigned link that expires; null without one.
    employer_logo_url: str | None = None
    status: InvitationStatus
    application_id: uuid.UUID | None = Field(
        description="The application accepting filed, at SHORTLISTED."
    )
    created_at: datetime
    answered_at: datetime | None
