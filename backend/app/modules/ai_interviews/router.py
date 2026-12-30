"""ai_interviews - HTTP layer. Routes only: no rules, no repository.

* **`/employer/ai-interviews`** -- buying a package for a job, its questions,
  inviting an applicant, playing what they recorded. Owners and recruiters
  change things; a viewer reads the seats and never a recording. Every route
  needs a live employer subscription (R15).
* **`/candidate/ai-interviews`** -- the student's own invitations and the
  interview. **Never behind their subscription**: the employer has paid.
"""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Path, Request, status

from app.core.deps import (
    CANDIDATE,
    EMPLOYER_OWNER,
    EMPLOYER_RECRUITER,
    EMPLOYER_VIEWER,
    CurrentUser,
    DbSession,
    get_request_id,
    rate_limit,
    require_active_subscription,
    require_role,
)
from app.modules.ai_interviews import packages, recordings, reviews, service, taking
from app.modules.ai_interviews.domain import (
    ANSWER_SECONDS,
    FINISH_HOURS,
    MAX_PRIORITY,
    QUESTIONS,
    READ_SECONDS,
    Seats,
    all_seats,
)
from app.modules.ai_interviews.schemas import (
    ApplicantInterviewResponse,
    AskedQuestion,
    ConfirmRecordingRequest,
    ConsentSchema,
    EmployerQuestion,
    InterviewFeedbackResponse,
    InterviewSummary,
    InvitationResponse,
    InviteRequest,
    JobInterviewResponse,
    KindSeats,
    MyInterviewList,
    MyInterviewResponse,
    MyInterviewSummary,
    PackageCheckoutRequest,
    PackageOffer,
    PriceListResponse,
    RecordingsResponse,
    RecordingUpload,
    SaveQuestionsRequest,
    SeatsSchema,
    SpokenQuestion,
    StartInterviewRequest,
)
from app.modules.billing.schemas import CheckoutResponse
from app.modules.subscriptions.catalogue import PLACEHOLDER_PRICING

router = APIRouter()

QuestionIndex = Annotated[int, Path(ge=0, lt=QUESTIONS)]

#: The student's side, mounted at `/candidate/ai-interviews` (see `__init__.py`).
candidate_router = APIRouter()

# The role guard first, so nobody is asked to pay for something they cannot do.
PayingEmployer = Depends(require_active_subscription)
Movers = [Depends(require_role(EMPLOYER_OWNER, EMPLOYER_RECRUITER)), PayingEmployer]
Readers = [
    Depends(require_role(EMPLOYER_OWNER, EMPLOYER_RECRUITER, EMPLOYER_VIEWER)),
    PayingEmployer,
]


def _counts(seats: Seats) -> dict[str, int]:
    return {
        "total": seats.total,
        "used": seats.used,
        "reserved": seats.reserved,
        "remaining": seats.remaining,
    }


def _seats(by_kind: dict[str, Seats]) -> dict[str, Any]:
    """`seats` and `seats_by_kind`, for every answer that carries them."""
    together = SeatsSchema(**_counts(all_seats(by_kind.values()))) if by_kind else None
    return {
        "seats": together,
        "seats_by_kind": [KindSeats(kind=k, **_counts(s)) for k, s in by_kind.items()],
    }


def _invitation(row: Any, seats: dict[str, Seats]) -> InvitationResponse:
    summary = InterviewSummary.of(row, row.state)
    return InvitationResponse(**summary.model_dump(), **_seats(seats))


def _offer(product: Any) -> PackageOffer:
    return PackageOffer(
        kind=product.kind,
        seats=product.seats,
        price_minor=product.price_minor,
        tax_inclusive=False,
        terms=list(packages.terms_of(product)),
    )


def _job(view: packages.JobInterview) -> JobInterviewResponse:
    return JobInterviewResponse(
        job_id=view.job_id,
        can_buy=view.cannot_buy_reason is None,
        cannot_buy_reason=view.cannot_buy_reason,
        offers=[_offer(product) for product in view.products],
        language=view.setup.language if view.setup else None,
        **_seats(view.seats),
        questions=[EmployerQuestion(text=q.text, priority=q.priority) for q in view.questions],
        questions_per_interview=QUESTIONS,
        answer_seconds=ANSWER_SECONDS,
        max_priority=MAX_PRIORITY,
        price_is_placeholder=PLACEHOLDER_PRICING,
    )


# ---------------------------------------------------------------------------
# The employer: a job's package and questions
# ---------------------------------------------------------------------------
@router.get(
    "/offers",
    response_model=PriceListResponse,
    dependencies=Readers,
    summary="What an AI Interview package costs",
)
async def price_list(session: DbSession) -> PriceListResponse:
    """For the job form, before the job is saved. A saved job's own panel is
    `GET /jobs/{job_id}`, which also says why it cannot have one."""
    return PriceListResponse(offers=[_offer(p) for p in await packages.price_list(session)])


@router.get(
    "/jobs/{job_id}",
    response_model=JobInterviewResponse,
    dependencies=Readers,
    summary="A job's AI Interview package, seats and questions",
)
async def job_interview(
    job_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> JobInterviewResponse:
    """What can be bought and why not, what has been, and what will be asked.
    Another organisation's job is a 404."""
    return _job(await packages.for_job(session, ctx=user, job_id=job_id))


@router.post(
    "/jobs/{job_id}/checkout",
    response_model=CheckoutResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=Movers,
    summary="Pay for an AI Interview package",
)
async def checkout_package(
    job_id: uuid.UUID, payload: PackageCheckoutRequest, user: CurrentUser, session: DbSession
) -> CheckoutResponse:
    """Opens a payment and grants nothing: poll `GET /billing/payments/{id}`.

    Buying again for the same job adds seats of the kind that was bought; a job
    can have both. Refused before any payment exists: 404
    `ai_interview_not_offered`, 403 `kyb_required`, 409
    `ai_interview_not_for_this_job` (`params.reason`).
    """
    payment = await packages.checkout(session, ctx=user, job_id=job_id, kind=payload.kind)
    return CheckoutResponse.of(payment)


@router.put(
    "/jobs/{job_id}/questions",
    response_model=JobInterviewResponse,
    dependencies=Movers,
    summary="Replace the employer's own questions",
)
async def save_questions(
    job_id: uuid.UUID, payload: SaveQuestionsRequest, user: CurrentUser, session: DbSession
) -> JobInterviewResponse:
    """409 `ai_interview_not_bought` until the package's payment is confirmed;
    422 `ai_interview_questions_invalid` with `params.problems`."""
    await packages.save_questions(
        session,
        ctx=user,
        job_id=job_id,
        questions=[(q.text, q.priority) for q in payload.questions],
        language=payload.language,
    )
    return _job(await packages.for_job(session, ctx=user, job_id=job_id))


# ---------------------------------------------------------------------------
# The employer: one applicant
# ---------------------------------------------------------------------------
@router.get(
    "/applications/{application_id}",
    response_model=ApplicantInterviewResponse,
    dependencies=Readers,
    summary="An applicant's interview, and whether they can be invited",
)
async def applicant_interview(
    application_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> ApplicantInterviewResponse:
    view = await service.for_application(session, ctx=user, application_id=application_id)
    return ApplicantInterviewResponse(
        interview=(
            InterviewSummary.of(view.interview, view.state)
            if view.interview is not None and view.state is not None
            else None
        ),
        can_invite=view.cannot_invite_reason is None,
        cannot_invite_reason=view.cannot_invite_reason,
        feedback_status=await reviews.status_for(session, view.interview),
        **_seats(view.seats),
    )


@router.post(
    "/applications/{application_id}/invitation",
    response_model=InvitationResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=Movers,
    summary="Invite an applicant to the AI Interview",
)
async def invite_applicant(
    application_id: uuid.UUID, payload: InviteRequest, user: CurrentUser, session: DbSession
) -> InvitationResponse:
    """Reserves a seat of the kind named, for seven days, and moves the
    application to INTERVIEW.

    409 `ai_interview_not_passed`, `ai_interview_no_seats`,
    `ai_interview_already_invited`, `ai_interview_not_bought`,
    `ai_interview_applicant_unavailable`.
    """
    row, seats = await service.invite(
        session, ctx=user, application_id=application_id, kind=payload.kind
    )
    return _invitation(row, seats)


@router.delete(
    "/applications/{application_id}/invitation",
    response_model=InvitationResponse,
    dependencies=Movers,
    summary="Take back an invitation that has not been opened",
)
async def cancel_invitation(
    application_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> InvitationResponse:
    row, seats = await service.cancel(session, ctx=user, application_id=application_id)
    return _invitation(row, seats)


@router.get(
    "/applications/{application_id}/recordings",
    response_model=RecordingsResponse,
    dependencies=Movers,
    summary="Play an applicant's recorded answers (audited)",
)
async def interview_recordings(
    application_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> RecordingsResponse:
    """Owners and recruiters only. The links stop working after ten minutes;
    ask again rather than keeping them.

    409 `ai_interview_recordings_unavailable`, `params.reason`: `NOT_SUBMITTED`,
    `DELETED` (their day has come, or the student withdrew) or
    `APPLICANT_UNAVAILABLE`.
    """
    return RecordingsResponse.of(
        await recordings.for_employer(
            session,
            ctx=user,
            application_id=application_id,
            request_id=get_request_id(request),
        )
    )


@router.get(
    "/applications/{application_id}/feedback",
    response_model=InterviewFeedbackResponse,
    dependencies=Movers,
    summary="Read the AI feedback on an applicant's answers (audited)",
)
async def interview_feedback(
    application_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> InterviewFeedbackResponse:
    """Owners and recruiters only. `status` says whether there is any: `READY`,
    `PENDING` (being written), `FAILED` with a `failure_reason`, `NOT_AGREED` (the
    applicant started before we wrote feedback, and was not told of it) or `OFF`.

    409 `ai_interview_feedback_unavailable`, `params.reason` as for the
    recordings. It is deleted with them.
    """
    return InterviewFeedbackResponse.of(
        await reviews.for_employer(
            session,
            ctx=user,
            application_id=application_id,
            request_id=get_request_id(request),
        )
    )


# ---------------------------------------------------------------------------
# The student
# ---------------------------------------------------------------------------
Student = [Depends(require_role(CANDIDATE))]
# The same two limits as a practice interview's, counted together with it.
QuestionLimited = Depends(rate_limit("interview.question"))
UploadLimited = Depends(rate_limit("uploads.link"))


def _mine(view: taking.MyInterview) -> dict[str, Any]:
    row = view.interview
    return {
        "id": row.id,
        "state": view.state,
        "offered_kind": row.offered_kind,
        "kind": row.kind,
        "job_id": row.job_id,
        "job_title": view.job_title,
        "employer_name": view.employer_name,
        "employer_logo_url": view.employer_logo_url,
        "invited_at": row.invited_at,
        "expires_at": row.expires_at,
        "finish_by": row.finish_by,
        "submitted_at": row.submitted_at,
    }


async def _detail(
    session: DbSession, user: CurrentUser, interview_id: uuid.UUID
) -> MyInterviewResponse:
    view = await taking.detail(session, ctx=user, interview_id=interview_id)
    return MyInterviewResponse(
        **_mine(view.summary),
        consents=[
            ConsentSchema(
                kind=consent.kind,
                version=consent.version,
                statements=list(consent.statements),
                confirmations=list(consent.confirmations),
            )
            for consent in view.consents
        ],
        questions_total=QUESTIONS,
        answer_seconds=ANSWER_SECONDS,
        read_seconds=READ_SECONDS,
        finish_hours=FINISH_HOURS,
        can_continue=view.can_continue,
        questions=[
            AskedQuestion(index=a.question_index, prompt=a.prompt, state=a.state)
            for a in view.answers
        ],
        resume_at=view.resume_at,
    )


@candidate_router.get(
    "", response_model=MyInterviewList, dependencies=Student, summary="My AI Interview invitations"
)
async def my_interviews(user: CurrentUser, session: DbSession) -> MyInterviewList:
    """Newest first. Free: the employer has paid."""
    return MyInterviewList(
        items=[
            MyInterviewSummary(**_mine(view)) for view in await taking.list_mine(session, ctx=user)
        ]
    )


@candidate_router.get(
    "/{interview_id}",
    response_model=MyInterviewResponse,
    dependencies=Student,
    summary="One invitation: the consent, the questions so far, where to carry on",
)
async def my_interview(
    interview_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> MyInterviewResponse:
    return await _detail(session, user, interview_id)


@candidate_router.post(
    "/{interview_id}/decline",
    response_model=MyInterviewResponse,
    dependencies=Student,
    summary="Decline the invitation",
)
async def decline_interview(
    interview_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> MyInterviewResponse:
    """The application stays where it is; the employer is told."""
    await taking.decline(session, ctx=user, interview_id=interview_id)
    return await _detail(session, user, interview_id)


@candidate_router.post(
    "/{interview_id}/start",
    response_model=MyInterviewResponse,
    dependencies=Student,
    summary="Agree to being recorded, and start",
)
async def start_interview(
    interview_id: uuid.UUID,
    payload: StartInterviewRequest,
    user: CurrentUser,
    session: DbSession,
) -> MyInterviewResponse:
    """Test the microphone and camera **before** this: from here there is a day
    to finish. 409 `ai_interview_consent_changed`, `ai_interview_kind_not_offered`,
    `ai_interview_not_open` (`params.state`)."""
    await taking.start(
        session,
        ctx=user,
        interview_id=interview_id,
        kind=payload.kind,
        consent_version=payload.consent_version,
    )
    return await _detail(session, user, interview_id)


@candidate_router.post(
    "/{interview_id}/next-question",
    response_model=MyInterviewResponse,
    dependencies=[*Student, QuestionLimited],
    summary="Ask the next question",
)
async def next_question(
    interview_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> MyInterviewResponse:
    """Safe to repeat. 503 `interview_question_unavailable`: nothing is lost, try
    again."""
    await taking.next_question(session, ctx=user, interview_id=interview_id)
    return await _detail(session, user, interview_id)


@candidate_router.get(
    "/{interview_id}/questions/{question_index}/audio",
    response_model=SpokenQuestion,
    dependencies=Student,
    summary="The question, read aloud",
)
async def question_audio(
    interview_id: uuid.UUID, question_index: QuestionIndex, user: CurrentUser, session: DbSession
) -> SpokenQuestion:
    """503 `interview_question_audio_unavailable`: show the words and carry on."""
    clip = await taking.question_audio(
        session, ctx=user, interview_id=interview_id, question_index=question_index
    )
    return SpokenQuestion(url=clip.url, expires_in_seconds=clip.expires_in_seconds, mime=clip.mime)


@candidate_router.post(
    "/{interview_id}/questions/{question_index}/begin",
    response_model=MyInterviewResponse,
    dependencies=Student,
    summary="Recording has started",
)
async def begin_answer(
    interview_id: uuid.UUID, question_index: QuestionIndex, user: CurrentUser, session: DbSession
) -> MyInterviewResponse:
    await taking.begin(session, ctx=user, interview_id=interview_id, question_index=question_index)
    return await _detail(session, user, interview_id)


@candidate_router.post(
    "/{interview_id}/questions/{question_index}/recorded",
    response_model=MyInterviewResponse,
    dependencies=Student,
    summary="Recording has finished",
)
async def answer_recorded(
    interview_id: uuid.UUID, question_index: QuestionIndex, user: CurrentUser, session: DbSession
) -> MyInterviewResponse:
    """The next question can be asked while this one uploads."""
    await taking.recorded(
        session, ctx=user, interview_id=interview_id, question_index=question_index
    )
    return await _detail(session, user, interview_id)


@candidate_router.post(
    "/{interview_id}/questions/{question_index}/upload",
    response_model=RecordingUpload,
    status_code=status.HTTP_201_CREATED,
    dependencies=[*Student, UploadLimited],
    summary="Where to send the recording",
)
async def upload_answer(
    interview_id: uuid.UUID, question_index: QuestionIndex, user: CurrentUser, session: DbSession
) -> RecordingUpload:
    ticket = await taking.upload(
        session, ctx=user, interview_id=interview_id, question_index=question_index
    )
    return RecordingUpload(
        url=ticket.url,
        expires_in_seconds=ticket.expires_in_seconds,
        max_bytes=ticket.max_bytes,
        max_duration_ms=ticket.max_duration_ms,
        accepted_types=list(ticket.accepted_types),
    )


@candidate_router.put(
    "/{interview_id}/questions/{question_index}",
    response_model=MyInterviewResponse,
    dependencies=Student,
    summary="The recording has been sent: keep it",
)
async def store_answer(
    interview_id: uuid.UUID,
    question_index: QuestionIndex,
    payload: ConfirmRecordingRequest,
    user: CurrentUser,
    session: DbSession,
) -> MyInterviewResponse:
    """Final: there are no retakes. The sixth submits the interview. Safe to
    repeat. 422 with the reason when the file cannot be used; record it again."""
    await taking.store(
        session,
        ctx=user,
        interview_id=interview_id,
        question_index=question_index,
        duration_ms=payload.duration_ms,
    )
    return await _detail(session, user, interview_id)
