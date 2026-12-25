"""interview - HTTP layer

Audio sessions, chunk upload, evaluation, +20/session.

Routes only. No business logic, no repository access.
import-linter enforces the second half of that sentence.

Pay-first (R13): the mock interview is a candidate tool, so every route needs
an active subscription behind the role check -- and a session also needs its
own purchase. Checkout is here, beside what it sells, as the course checkout
is; billing opens the payment and grants nothing until a verified callback.
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, Path, Request, status

from app.core.deps import (
    CANDIDATE,
    CurrentUser,
    DbSession,
    get_request_id,
    rate_limit,
    require_active_subscription,
    require_role,
)
from app.modules.billing import service as billing_service
from app.modules.billing.schemas import CheckoutResponse
from app.modules.interview import service, visual_copy, visual_service
from app.modules.interview.bank import ANSWER_SECONDS, PREPARATION_SECONDS, QUESTIONS_PER_SESSION
from app.modules.interview.domain import DEVICE_PROBE_BYTES, DeviceReadings
from app.modules.interview.schemas import (
    AgreementRequest,
    AnswerResponse,
    AnswerSchema,
    AnswerUploadResponse,
    CameraAreaSchema,
    CameraIssueSchema,
    CameraNoticeSchema,
    CameraSchema,
    CompleteAnswerRequest,
    CompletePhotosRequest,
    DeviceCheckRequest,
    DeviceCheckResponse,
    DeviceProbeResponse,
    DimensionFeedbackSchema,
    FinishEarlyRequest,
    InterviewCheckoutRequest,
    InterviewReportResponse,
    LiveTipSchema,
    LiveTipsResponse,
    OfferResponse,
    OnCameraSchema,
    PhotoUploadRequest,
    PhotoUploadResponse,
    QuestionAudioResponse,
    QuestionFeedbackSchema,
    QuestionSchema,
    RecordingSchema,
    SessionHistoryItem,
    SessionResponse,
    SessionSummary,
    StartSessionRequest,
    VideoConsentResponse,
    VideoOfferSchema,
)
from app.modules.interview.visual_domain import (
    MAX_PHOTO_BYTES,
    MAX_PHOTOS_PER_ANSWER,
    PHOTO_INTERVAL_SECONDS,
)

router = APIRouter()

PayingCandidate = [Depends(require_role(CANDIDATE)), Depends(require_active_subscription)]
UploadLimited = Depends(rate_limit("uploads.link"))
QuestionLimited = Depends(rate_limit("interview.question"))

QuestionIndex = Path(ge=0, lt=QUESTIONS_PER_SESSION)
DeviceScope = Annotated[uuid.UUID, Header(alias="X-Interview-Device")]
OptionalDeviceScope = Annotated[uuid.UUID | None, Header(alias="X-Interview-Device")]


def _session_response(view: service.SessionView) -> SessionResponse:
    row = view.session
    return SessionResponse(
        id=row.id,
        session_number=row.session_number,
        state=row.state,
        question_set_code=row.question_set_code,
        question_set_title=view.question_set.title,
        question_set_version=row.question_set_version,
        language=view.language,
        created_at=row.created_at,
        started_at=row.started_at,
        completed_at=row.completed_at,
        questions_total=QUESTIONS_PER_SESSION,
        questions=[
            QuestionSchema(
                index=i,
                code=q.code,
                key=q.key or None,
                prompt=q.prompt,
                audio_offered=q.audio_offered,
                preparation_seconds=PREPARATION_SECONDS,
                answer_seconds=ANSWER_SECONDS,
                looking_for=(
                    q.looking_for
                    if i in view.answers and view.answers[i].upload_state == "STORED"
                    else None
                ),
            )
            for i, q in enumerate(view.question_set.questions)
        ],
        answers=[
            AnswerSchema(
                question_index=i,
                upload_state=view.answers[i].upload_state if i in view.answers else "PENDING",
                duration_ms=view.answers[i].duration_ms if i in view.answers else None,
                uploaded_at=view.answers[i].uploaded_at if i in view.answers else None,
            )
            for i in range(QUESTIONS_PER_SESSION)
        ],
        mode=row.mode,
        camera=(
            CameraSchema(
                photo_interval_seconds=PHOTO_INTERVAL_SECONDS,
                max_photos=MAX_PHOTOS_PER_ANSWER,
                max_photo_bytes=MAX_PHOTO_BYTES,
            )
            if view.camera is not None
            else None
        ),
    )


def _on_camera(seen: visual_service.OnCamera | None) -> OnCameraSchema | None:
    if seen is None:
        return None
    if seen.feedback is None:
        return OnCameraSchema(status=seen.status)
    return OnCameraSchema(
        status=seen.status,
        photos_reviewed=seen.feedback.photos_reviewed,
        simulated=seen.simulated,
        top_fix=visual_copy.top_fix(seen.feedback),
        areas=[
            CameraAreaSchema(
                code=area.code,
                label=visual_copy.AREA_LABELS[area.code],
                level=area.level,
                evidence=visual_copy.evidence_text(area),
                practice=visual_copy.PRACTICE[area.code],
                issues=[
                    CameraIssueSchema(
                        code=issue.code,
                        frequency=visual_copy.frequency_text(issue, area),
                        seen=visual_copy.seen_text(issue.code, issue.question_indexes),
                        why=visual_copy.ISSUES[issue.code].why,
                        fix=visual_copy.ISSUES[issue.code].fix,
                        question_indexes=list(issue.question_indexes),
                        example=issue.example,
                    )
                    for issue in area.issues
                ],
            )
            for area in seen.feedback.areas
        ],
        noticed=[
            CameraNoticeSchema(
                code=notice.code,
                text=visual_copy.noticed_text(notice.code, notice.question_indexes),
                question_indexes=list(notice.question_indexes),
            )
            for notice in seen.feedback.noticed
        ],
    )


@router.get(
    "/offer",
    response_model=OfferResponse,
    dependencies=PayingCandidate,
    summary="Price, the device check, and whether a session would increase the score",
)
async def get_offer(
    user: CurrentUser, session: DbSession, device_scope: OptionalDeviceScope = None
) -> OfferResponse:
    offer = await service.offer(session, user_id=user.user_id, device_scope=device_scope)
    return OfferResponse(
        agreements=offer.agreements,
        on_sale=offer.product is not None,
        price_minor=offer.product.price_minor if offer.product is not None else None,
        will_increase_score=offer.will_increase_score,
        requires_acknowledgement=not offer.will_increase_score,
        device_check_passed=offer.device_check is not None,
        device_check_valid_until=(
            service.check_valid_until(offer.device_check)
            if offer.device_check is not None
            else None
        ),
        sessions_available=offer.sessions_available,
        open_session_id=offer.open_session_id,
        open_session_mode=offer.open_session_mode,
        answers_saved=offer.answers_saved,
        questions_total=QUESTIONS_PER_SESSION,
        video=(
            VideoOfferSchema(price_minor=offer.video_product.price_minor)
            if offer.video_product is not None
            else None
        ),
        video_sessions_available=offer.video_sessions_available,
        language=offer.language,
    )


@router.post(
    "/agreements",
    dependencies=PayingCandidate,
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Record an explicitly submitted interview agreement",
)
async def accept_agreement(
    payload: AgreementRequest, user: CurrentUser, session: DbSession
) -> None:
    await service.accept_agreement(
        session, user_id=user.user_id, kind=payload.kind, version=payload.version
    )


@router.get(
    "/video-consent",
    response_model=VideoConsentResponse,
    dependencies=PayingCandidate,
    summary="What a student agrees to before a video interview",
)
async def get_video_consent() -> VideoConsentResponse:
    """Show `statements` and one unticked box per confirmation. Send `version`
    to checkout and to start: that is the agreement."""
    return VideoConsentResponse(
        version=visual_copy.VIDEO_CONSENT_VERSION,
        statements=list(visual_copy.CONSENT_STATEMENTS),
        confirmations=list(visual_copy.CONSENT_CONFIRMATIONS),
    )


@router.post(
    "/device-checks/upload",
    response_model=DeviceProbeResponse,
    dependencies=[*PayingCandidate, UploadLimited],
    summary="Issue a fixed-size upload probe for the interview connection check",
)
async def issue_device_probe(user: CurrentUser, device_scope: DeviceScope) -> DeviceProbeResponse:
    probe_id, url = await service.issue_device_probe(
        user_id=user.user_id, device_scope=device_scope
    )
    return DeviceProbeResponse(id=probe_id, url=url, size_bytes=DEVICE_PROBE_BYTES)


@router.post(
    "/device-checks",
    response_model=DeviceCheckResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=PayingCandidate,
    summary="Record a device check (before payment)",
)
async def create_device_check(
    payload: DeviceCheckRequest,
    user: CurrentUser,
    session: DbSession,
    device_scope: OptionalDeviceScope = None,
) -> DeviceCheckResponse:
    """Microphone, audio output, network, storage, quiet environment. No camera
    and no lighting. 201 whether it passed or not: a failed check is recorded."""
    row = await service.record_device_check(
        session,
        user_id=user.user_id,
        device_scope=device_scope,
        probe_id=payload.probe_id,
        upload_elapsed_ms=payload.upload_elapsed_ms,
        readings=DeviceReadings(
            mic_ok=payload.mic_ok,
            audio_out_ok=payload.audio_out_ok,
            network_kbps=None,
            storage_mb=payload.storage_mb,
            quiet_env_ok=payload.quiet_env_ok,
        ),
    )
    return DeviceCheckResponse(
        id=row.id,
        passed=row.passed,
        failures=list(row.failures),
        rule_version=row.rule_version,
        checked_at=row.checked_at,
        valid_until=service.check_valid_until(row) if row.passed else None,
    )


@router.post(
    "/checkout",
    response_model=CheckoutResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=PayingCandidate,
    summary="Buy a mock interview session",
)
async def checkout_session(
    payload: InterviewCheckoutRequest,
    user: CurrentUser,
    session: DbSession,
    device_scope: OptionalDeviceScope = None,
) -> CheckoutResponse:
    """Refused before any payment exists without a passed device check (409
    `interview_device_check_required`), or, when the session cannot move the
    score, without the acknowledgement (409
    `interview_no_score_increase_unacknowledged`). A video interview is also
    refused without the current consent (409 `interview_video_consent_required`)
    or while video is off (404 `interview_video_not_offered`). Nothing is
    granted here."""
    payment = await billing_service.checkout_interview_session(
        session,
        user_id=user.user_id,
        acknowledge_no_score_increase=payload.acknowledge_no_score_increase,
        device_scope=device_scope,
        mode=payload.mode,
        consent_version=payload.consent_version,
    )
    return CheckoutResponse.of(payment)


@router.post(
    "/sessions",
    response_model=SessionResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[*PayingCandidate, QuestionLimited],
    summary="Start a session, or resume the one in progress",
)
async def start_session(
    user: CurrentUser,
    session: DbSession,
    device_scope: OptionalDeviceScope = None,
    payload: StartSessionRequest | None = None,
) -> SessionResponse:
    """No body starts an audio interview. An interview already in progress is
    returned whatever was asked for, so read `mode` and `language` from the answer. A video
    interview needs one bought as video, and the current consent."""
    asked = payload or StartSessionRequest()
    started = await service.start_session(
        session,
        user_id=user.user_id,
        device_scope=device_scope,
        mode=asked.mode,
        consent_version=asked.consent_version,
        use_video_purchase=asked.use_video_purchase,
        language=asked.language,
    )
    return _session_response(started.view)


@router.get(
    "/sessions",
    response_model=list[SessionSummary],
    dependencies=PayingCandidate,
    summary="The candidate's sessions, newest first",
)
async def list_sessions(user: CurrentUser, session: DbSession) -> list[SessionSummary]:
    rows = await service.list_sessions(session, user_id=user.user_id)
    return [SessionSummary.model_validate(row) for row in rows]


@router.get(
    "/history",
    response_model=list[SessionHistoryItem],
    dependencies=PayingCandidate,
    summary="Every session the candidate has sat, newest first, for the history screen",
)
async def get_history(user: CurrentUser, session: DbSession) -> list[SessionHistoryItem]:
    items = await service.history(session, user_id=user.user_id)
    return [
        SessionHistoryItem(
            id=item.session.id,
            session_number=item.session.session_number,
            mode=item.session.mode,
            state=item.session.state,
            question_set_code=item.session.question_set_code,
            created_at=item.session.created_at,
            completed_at=item.session.completed_at,
            question_set_title=service.question_set_title(item.session.question_set_code),
            questions_asked=item.questions_asked,
            answers_stored=item.answers_stored,
            report_status=item.report_status,
        )
        for item in items
    ]


@router.get(
    "/sessions/{session_id}",
    response_model=SessionResponse,
    dependencies=PayingCandidate,
    summary="One session and its answer manifest",
)
async def get_session(
    session_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> SessionResponse:
    view = await service.get_session(session, user_id=user.user_id, session_id=session_id)
    return _session_response(view)


@router.post(
    "/sessions/{session_id}/next-question",
    response_model=SessionResponse,
    dependencies=[*PayingCandidate, QuestionLimited],
    summary="Write the next question, once the previous answer is stored",
)
async def next_question(
    session_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> SessionResponse:
    """For a session whose questions are written for the candidate
    (`question_set_code` ADAPTIVE): hears the answers so far and writes the
    next question, which is the last entry of `questions`. Takes a few seconds;
    show the candidate that the interviewer is thinking. Called before the
    latest question's answer is stored it returns the session unchanged, so a
    retry gets the same question. 409 `interview_previous_answer_not_stored`
    only if an earlier answer is missing. A bank session already holds every
    question and is returned unchanged."""
    view = await service.next_question(session, user_id=user.user_id, session_id=session_id)
    return _session_response(view)


@router.get(
    "/sessions/{session_id}/questions/{question_index}/audio",
    response_model=QuestionAudioResponse,
    dependencies=PayingCandidate,
    summary="One question, read aloud",
)
async def get_question_audio(
    session_id: uuid.UUID,
    user: CurrentUser,
    session: DbSession,
    question_index: int = QuestionIndex,
) -> QuestionAudioResponse:
    """A presigned GET for the question spoken in the candidate's language.
    The first request for a question speaks it (a second or two); after that
    it is a link. 503 `interview_question_audio_unavailable` when no voice is
    configured or it failed: show the text, which is always in `questions`.
    409 `interview_question_not_ready` before the question is written."""
    audio = await service.question_audio(
        session, user_id=user.user_id, session_id=session_id, question_index=question_index
    )
    return QuestionAudioResponse(
        url=audio.url, expires_in_seconds=audio.expires_in_seconds, mime=audio.mime
    )


@router.get(
    "/sessions/{session_id}/recordings",
    response_model=list[RecordingSchema],
    dependencies=PayingCandidate,
    summary="Play back the candidate's own answers",
)
async def get_recordings(
    session_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> list[RecordingSchema]:
    """One presigned GET per stored answer, expiring in `expires_in_seconds`.
    Ask again for fresh links rather than storing them."""
    rows = await service.recordings(session, user_id=user.user_id, session_id=session_id)
    return [RecordingSchema.model_validate(r, from_attributes=True) for r in rows]


@router.post(
    "/sessions/{session_id}/answers/{question_index}/upload",
    response_model=AnswerUploadResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[*PayingCandidate, UploadLimited],
    summary="Get a presigned URL to upload one answer",
)
async def upload_answer(
    session_id: uuid.UUID,
    user: CurrentUser,
    session: DbSession,
    question_index: int = QuestionIndex,
) -> AnswerUploadResponse:
    ticket = await service.issue_answer_upload(
        session, user_id=user.user_id, session_id=session_id, question_index=question_index
    )
    return AnswerUploadResponse(
        url=ticket.url,
        expires_in_seconds=ticket.expires_in_seconds,
        max_bytes=ticket.max_bytes,
        max_duration_ms=ticket.max_duration_ms,
        accepted_types=list(ticket.accepted_types),
    )


@router.post(
    "/sessions/{session_id}/answers/{question_index}/complete",
    response_model=AnswerResponse,
    dependencies=PayingCandidate,
    summary="Validate an uploaded answer and store it",
)
async def complete_answer(
    session_id: uuid.UUID,
    payload: CompleteAnswerRequest,
    user: CurrentUser,
    session: DbSession,
    question_index: int = QuestionIndex,
) -> AnswerResponse:
    answer = await service.complete_answer(
        session,
        user_id=user.user_id,
        session_id=session_id,
        question_index=question_index,
        duration_ms=payload.duration_ms,
    )
    view = await service.get_session(session, user_id=user.user_id, session_id=session_id)
    return AnswerResponse(
        question_index=answer.question_index,
        upload_state=answer.upload_state,
        duration_ms=answer.duration_ms,
        uploaded_at=answer.uploaded_at,
        looking_for=view.question_set.questions[answer.question_index].looking_for,
    )


@router.post(
    "/sessions/{session_id}/answers/{question_index}/photos/upload",
    response_model=PhotoUploadResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[*PayingCandidate, UploadLimited],
    summary="Get presigned URLs for the photos taken during one answer",
)
async def upload_photos(
    session_id: uuid.UUID,
    payload: PhotoUploadRequest,
    user: CurrentUser,
    session: DbSession,
    question_index: int = QuestionIndex,
) -> PhotoUploadResponse:
    """After the answer is stored, and for the take that was kept. PUT each JPEG
    with `Content-Type: image/jpeg` and exactly the size declared. 409
    `interview_camera_not_in_use`: an audio interview, or the camera was turned
    off. Throw the photos away."""
    ticket = await visual_service.issue_photo_uploads(
        session,
        user_id=user.user_id,
        session_id=session_id,
        question_index=question_index,
        sizes=payload.sizes,
    )
    return PhotoUploadResponse(urls=list(ticket.urls), expires_in_seconds=ticket.expires_in_seconds)


@router.post(
    "/sessions/{session_id}/answers/{question_index}/photos/complete",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=PayingCandidate,
    summary="Say that one answer's photos have been sent",
)
async def complete_photos(
    session_id: uuid.UUID,
    payload: CompletePhotosRequest,
    user: CurrentUser,
    session: DbSession,
    question_index: int = QuestionIndex,
) -> None:
    """Call it even if some photos failed or none were taken: what arrived is
    reviewed, then deleted. Safe to repeat."""
    await visual_service.complete_photos(
        session,
        user_id=user.user_id,
        session_id=session_id,
        question_index=question_index,
        camera_off_seconds=payload.camera_off_seconds,
    )


@router.get(
    "/sessions/{session_id}/camera/tips",
    response_model=LiveTipsResponse,
    dependencies=PayingCandidate,
    summary="Tips from the review of the answers given so far",
)
async def camera_tips(
    session_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> LiveTipsResponse:
    """For a student who has live tips on, about every 30 seconds while an answer
    is recorded. A review takes a minute or two, so a tip is about an earlier
    answer. Empty for an audio interview and once the camera is off. The full
    feedback, from every answer together, is in the report."""
    codes = await visual_service.tips_so_far(session, user_id=user.user_id, session_id=session_id)
    return LiveTipsResponse(
        tips=[LiveTipSchema(code=c, text=visual_copy.LIVE_TIPS[c]) for c in codes]
    )


@router.delete(
    "/sessions/{session_id}/camera",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=PayingCandidate,
    summary="Turn the camera off: delete the photos and carry on with audio",
)
async def turn_camera_off(session_id: uuid.UUID, user: CurrentUser, session: DbSession) -> None:
    """Withdraws the consent. Every photo and everything seen in one is deleted,
    during the interview or after it. It cannot be turned on again for this
    interview. Safe to repeat."""
    await visual_service.turn_camera_off(session, user_id=user.user_id, session_id=session_id)


@router.post(
    "/sessions/{session_id}/finish-early",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=PayingCandidate,
    summary="End an incomplete interview without a report or score",
)
async def finish_early(
    session_id: uuid.UUID, payload: FinishEarlyRequest, user: CurrentUser, session: DbSession
) -> None:
    await service.finish_early(
        session, user_id=user.user_id, session_id=session_id, expected_saved=payload.expected_saved
    )


@router.post(
    "/sessions/{session_id}/complete",
    response_model=SessionResponse,
    dependencies=PayingCandidate,
    summary="Finish a session once every answer is stored",
)
async def complete_session(
    session_id: uuid.UUID, request: Request, user: CurrentUser, session: DbSession
) -> SessionResponse:
    completed = await service.complete_session(
        session,
        user_id=user.user_id,
        session_id=session_id,
        request_id=get_request_id(request),
    )
    return _session_response(completed.view)


@router.get(
    "/sessions/{session_id}/report",
    response_model=InterviewReportResponse,
    dependencies=PayingCandidate,
    summary="Feedback on a completed session",
)
async def get_report(
    session_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> InterviewReportResponse:
    """409 while the session is still being recorded. `PENDING` until the
    evaluation has run -- poll. Levels are words, never numbers.

    `on_camera` has a status of its own: the photos and the answers are reviewed
    separately, and neither waits for the other."""
    view = await service.get_report(session, user_id=user.user_id, session_id=session_id)
    on_camera = _on_camera(
        await visual_service.on_camera(session, user_id=user.user_id, session_id=session_id)
    )
    report = view.report
    if report is None:
        return InterviewReportResponse(
            session_id=session_id,
            status=view.status,
            failure_reason=view.failure_reason,
            evaluated_at=view.evaluated_at,
            on_camera=on_camera,
        )
    return InterviewReportResponse(
        session_id=session_id,
        status="READY",
        evaluated_at=view.evaluated_at,
        report_version=report.report_version,
        on_camera=on_camera,
        coaching=report.coaching,
        dimensions=[
            DimensionFeedbackSchema(
                code=d.code,
                key=d.key,
                label=d.label,
                level=d.level,
                what_good_looks_like=d.what_good_looks_like,
            )
            for d in report.dimensions
        ],
        strengths=list(report.strengths),
        focus_areas=list(report.focus_areas),
        questions=[
            QuestionFeedbackSchema(
                index=q.index,
                code=q.code,
                prompt=q.prompt,
                looking_for=q.looking_for,
                transcript=q.transcript,
                spoken=q.spoken,
                comment=q.comment,
                levels=q.levels,
            )
            for q in report.questions
        ],
    )
