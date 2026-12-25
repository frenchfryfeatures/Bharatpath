"""interview - the camera half of a video interview

Everything that is the same for both kinds stays in `service.py`. This holds
what only a video interview has: whether it is offered, the consent, the photos
going up, their review, and their deletion.

**A photo lives for as short a time as we can manage.** It is uploaded once the
answer it belongs to is stored, described by a vision model within a minute or
two, and deleted, usually before the next question is answered. Anything that
goes wrong on the way ends in `sweep`, which deletes every photo by
`PHOTOS_KEPT_HOURS`.

**No failure here can touch the interview.** Audio is stored first and is all
that completing needs, so a refused camera, a lost photo or an unreachable
model costs the camera feedback and nothing else.

**Withdrawing wins every race.** The review writes only to a set that is still
STORED, checked under a lock after the model has answered.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Final

from botocore.exceptions import BotoCoreError, ClientError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core import storage
from app.core.errors import ConflictError, NotFoundError
from app.core.errors import ValidationError as AppValidationError
from app.core.logging import get_logger
from app.core.outbox import emit
from app.modules.interview import repository
from app.modules.interview.domain import COMPLETED_STATES, MAX_ANSWER_MS, OPEN_STATES
from app.modules.interview.errors import (
    InterviewAnswerNotUploadedError,
    InterviewSessionNotFoundError,
    InterviewSessionNotOpenError,
)
from app.modules.interview.events import PHOTOS_STORED
from app.modules.interview.models import (
    InterviewPhotoSet,
    InterviewSession,
    InterviewVideoConsent,
)
from app.modules.interview.vision import (
    Photo,
    VisionProvider,
    VisionReply,
    get_vision_provider,
    prepare_photo,
)
from app.modules.interview.visual_copy import VIDEO_CONSENT_VERSION
from app.modules.interview.visual_domain import (
    MAX_PHOTO_BYTES,
    MAX_PHOTOS_PER_ANSWER,
    MODE_VIDEO,
    PHOTOS_KEPT_HOURS,
    PHOTOS_WAIT_MINUTES,
    AnswerPhotos,
    CameraFeedback,
    ObservationsInvalid,
    assemble,
    live_tips,
    parse_observations,
    photo_id,
    photo_key,
    photo_prefix,
    valid_photo_sizes,
    video_enabled_from_config,
)
from app.settings import get_settings

logger = get_logger(__name__)

VIDEO_CONFIG_KEY: Final = "interview.video"

#: The states a set can still move from, and those it ends in.
_WAITING: Final = frozenset({"UPLOADING", "STORED"})

#: A stored set still not reviewed this long after it was last asked for is
#: asked for again. Longer than the task's own five retries take.
REVIEW_AGAIN_AFTER: Final = timedelta(minutes=30)
#: Rows held in one transaction while their photos are deleted.
SWEEP_BATCH: Final = 50


class VideoNotOfferedError(NotFoundError):
    code = "interview_video_not_offered"
    title = "Video interviews are not available"


class VideoConsentRequiredError(ConflictError):
    """`params.version` is the wording to show. Send it back once both
    confirmations are ticked."""

    code = "interview_video_consent_required"
    title = "Agree to the video interview first"


class NoCameraInSessionError(ConflictError):
    """An audio interview, or a video one whose camera was turned off."""

    code = "interview_camera_not_in_use"
    title = "This interview is not using the camera"


class PhotosRefusedError(AppValidationError):
    code = "interview_photos_refused"
    title = "These photos cannot be accepted"


def _now(now: datetime | None) -> datetime:
    return now or datetime.now(UTC)


# ---------------------------------------------------------------------------
# Whether video is offered, and the consent
# ---------------------------------------------------------------------------
async def video_is_on(session: AsyncSession, *, now: datetime) -> bool:
    """The switch, **and** something able to look at the photos. A malformed
    row raises: it must not switch a camera on, nor hide what was bought."""
    if get_vision_provider().name == "none":
        return False
    config = await repository.current_config(session, key=VIDEO_CONFIG_KEY, now=now)
    return config is not None and video_enabled_from_config(config.value)


async def require_video(
    session: AsyncSession, *, consent_version: str | None, now: datetime
) -> None:
    """Before anything is paid for or started with the camera."""
    if not await video_is_on(session, now=now):
        raise VideoNotOfferedError()
    if consent_version != VIDEO_CONSENT_VERSION:
        raise VideoConsentRequiredError(params={"version": VIDEO_CONSENT_VERSION})


async def record_consent(session: AsyncSession, *, row: InterviewSession, now: datetime) -> None:
    await repository.insert_video_consent(
        session,
        user_id=row.user_id,
        session_id=row.id,
        wording_version=VIDEO_CONSENT_VERSION,
        agreed_at=now,
    )


async def camera_consent(
    session: AsyncSession, row: InterviewSession, *, lock: bool = False
) -> InterviewVideoConsent | None:
    """The consent this interview's camera runs on, or None: an audio
    interview, or a camera that was turned off."""
    if row.mode != MODE_VIDEO:
        return None
    consent = await repository.video_consent(session, session_id=row.id, lock=lock)
    return consent if consent is not None and consent.withdrawn_at is None else None


# ---------------------------------------------------------------------------
# Photos going up
# ---------------------------------------------------------------------------
async def _session_with_camera(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    session_id: uuid.UUID,
    question_index: int,
    now: datetime,
) -> InterviewSession:
    """A video session whose camera is still in use and whose answer is stored.
    Photos of a take that was recorded again are never sent, and the last
    answer's may still be on their way when the interview is finished.

    **The consent row is what is locked, not the session**: writing the next
    question holds the session for as long as a model takes, and neither the
    photos nor turning the camera off should wait for that."""
    row = await repository.get_session(session, user_id=user_id, session_id=session_id)
    if row is None:
        raise InterviewSessionNotFoundError()
    if await camera_consent(session, row, lock=True) is None:
        raise NoCameraInSessionError()
    late = row.completed_at is not None and now > row.completed_at + timedelta(
        minutes=PHOTOS_WAIT_MINUTES
    )
    if row.state not in OPEN_STATES | COMPLETED_STATES or late:
        raise InterviewSessionNotOpenError()
    answer = await repository.get_answer(session, session_id=row.id, question_index=question_index)
    if answer is None or answer.upload_state != "STORED":
        raise InterviewAnswerNotUploadedError()
    return row


@dataclass(frozen=True, slots=True)
class PhotoTicket:
    #: One PUT per photo, in order. Empty when this answer's are already in.
    urls: tuple[str, ...]
    expires_in_seconds: int


async def issue_photo_uploads(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    session_id: uuid.UUID,
    question_index: int,
    sizes: Sequence[int],
    now: datetime | None = None,
) -> PhotoTicket:
    """Every link for one answer in one call. Each is bound to the exact size
    declared, so none can carry more. Safe to ask again until completed."""
    now = _now(now)
    if not valid_photo_sizes(sizes):
        raise PhotosRefusedError(params={"max_photos": MAX_PHOTOS_PER_ANSWER})
    row = await _session_with_camera(
        session, user_id=user_id, session_id=session_id, question_index=question_index, now=now
    )
    settings = get_settings()
    ttl = settings.presigned_url_ttl_seconds
    photos = await repository.photo_set(
        session, session_id=row.id, question_index=question_index, lock=True
    )
    if photos is not None and photos.state != "UPLOADING":
        return PhotoTicket((), ttl)
    if photos is None:
        photos = InterviewPhotoSet(
            session_id=row.id, question_index=question_index, state="UPLOADING", created_at=now
        )
        photos.photo_count = 0
        session.add(photos)
    photos.photo_count = max(photos.photo_count, len(sizes))
    photos.upload_expires_at = now + timedelta(seconds=ttl)
    await session.flush()
    urls = [
        await storage.presign_put(
            bucket=settings.s3_bucket_interview_audio,
            key=photo_key(
                user_id=user_id, session_id=row.id, question_index=question_index, slot=slot
            ),
            expires_in=ttl,
            content_length=size,
        )
        for slot, size in enumerate(sizes)
    ]
    return PhotoTicket(tuple(urls), ttl)


async def complete_photos(
    session: AsyncSession,
    *,
    user_id: uuid.UUID,
    session_id: uuid.UUID,
    question_index: int,
    camera_off_seconds: int,
    now: datetime | None = None,
) -> None:
    """The phone has sent what it could. Repeating it changes nothing.

    Which photos arrived is not asked: the review reads what is there. An
    answer given with the camera off throughout has no photos and is settled
    here, so its seconds still count.
    """
    now = _now(now)
    row = await _session_with_camera(
        session, user_id=user_id, session_id=session_id, question_index=question_index, now=now
    )
    photos = await repository.photo_set(
        session, session_id=row.id, question_index=question_index, lock=True
    )
    if photos is not None and photos.state != "UPLOADING":
        return
    seconds = max(0, min(camera_off_seconds, MAX_ANSWER_MS // 1000))
    if photos is None:
        session.add(
            InterviewPhotoSet(
                session_id=row.id,
                question_index=question_index,
                state="REVIEWED",
                photo_count=0,
                camera_off_seconds=seconds,
                observations=[],
                created_at=now,
                settled_at=now,
                photos_deleted_at=now,
            )
        )
        await session.flush()
        return
    photos.state = "STORED"
    photos.camera_off_seconds = seconds
    await _ask_for_review(session, photos, user_id=user_id, now=now)


async def _ask_for_review(
    session: AsyncSession, photos: InterviewPhotoSet, *, user_id: uuid.UUID, now: datetime
) -> None:
    photos.review_asked_at = now
    await session.flush()
    await emit(
        session,
        event_type=PHOTOS_STORED,
        aggregate_type="interview_photo_set",
        aggregate_id=photos.id,
        payload={"user_id": str(user_id), "session_id": str(photos.session_id)},
    )


async def turn_camera_off(
    session: AsyncSession, *, user_id: uuid.UUID, session_id: uuid.UUID, now: datetime | None = None
) -> None:
    """Withdraws the consent: every photo and every finding goes now, and the
    interview carries on as audio. Repeating it is safe."""
    now = _now(now)
    row = await repository.get_session(session, user_id=user_id, session_id=session_id)
    if row is None:
        raise InterviewSessionNotFoundError()
    consent = await repository.video_consent(session, session_id=row.id, lock=True)
    if consent is None:
        raise NoCameraInSessionError()
    if consent.withdrawn_at is None:
        consent.withdrawn_at = now
        await repository.withdraw_video_agreement(session, user_id=user_id, now=now)
    for photos in await repository.photo_sets(session, session_id=row.id, lock=True):
        photos.state = "REMOVED"
        photos.observations = None
        photos.camera_off_seconds = 0
        photos.settled_at = photos.settled_at or now
        await _delete_photos(photos, user_id=user_id, now=now)
    await session.flush()
    logger.info("interview_camera_turned_off")


# ---------------------------------------------------------------------------
# The review
# ---------------------------------------------------------------------------
def _keys(photos: InterviewPhotoSet, *, user_id: uuid.UUID) -> list[str]:
    return [
        photo_key(
            user_id=user_id,
            session_id=photos.session_id,
            question_index=photos.question_index,
            slot=slot,
        )
        for slot in range(photos.photo_count)
    ]


async def _delete_photos(photos: InterviewPhotoSet, *, user_id: uuid.UUID, now: datetime) -> None:
    """Delete the objects, and mark them gone once no upload link can still
    work. Until then the sweep deletes again, so a photo that lands late does
    not outlive its review.

    Storage refusing is logged and left for the sweep: it must not undo what
    called this, a withdrawn consent above all."""
    if photos.photos_deleted_at is not None:
        return
    try:
        await storage.delete_prefix(
            bucket=get_settings().s3_bucket_interview_audio,
            prefix=photo_prefix(
                user_id=user_id, session_id=photos.session_id, question_index=photos.question_index
            ),
            keys=_keys(photos, user_id=user_id),
        )
    except (BotoCoreError, ClientError, RuntimeError) as exc:
        logger.error("interview_photos_not_deleted", error=type(exc).__name__)
        return
    if photos.upload_expires_at is None or now >= photos.upload_expires_at:
        photos.photos_deleted_at = now


async def _read_photos(photos: InterviewPhotoSet, *, user_id: uuid.UUID) -> list[Photo]:
    """What arrived, in time order. A photo that is missing, too large or not a
    picture is left out."""
    bucket = get_settings().s3_bucket_interview_audio
    found = []
    for slot, key in enumerate(_keys(photos, user_id=user_id)):
        try:
            raw = await storage.read_whole_object(bucket=bucket, key=key, max_bytes=MAX_PHOTO_BYTES)
        except storage.ObjectTooLargeError:
            continue
        jpeg = prepare_photo(raw) if raw else None
        if jpeg is not None:
            found.append(Photo(photo_id(photos.question_index, slot), jpeg))
    return found


async def _describe(
    provider: VisionProvider, found: list[Photo]
) -> tuple[list[dict[str, object]] | None, VisionReply]:
    """Asked once more if the answer does not fit; never repaired."""
    reply = VisionReply({})
    for _ in range(2):
        reply = await provider.describe(photos=found)
        try:
            return parse_observations(reply.raw, photo_ids=tuple(p.photo_id for p in found)), reply
        except ObservationsInvalid as exc:
            logger.warning("interview_photos_refused", reason=str(exc))
    return None, reply


async def review_photos(
    factory: async_sessionmaker[AsyncSession],
    *,
    photo_set_id: uuid.UUID,
    provider: VisionProvider | None = None,
    now: datetime | None = None,
) -> str:
    """**System use** (the review task). Describe one answer's photos, keep the
    words, delete the photos. Returns the set's state.

    No transaction is held while the model is looking. `VisionUnavailableError`
    leaves the set STORED for the task to try again.
    """
    now = _now(now)
    provider = provider or get_vision_provider()
    async with factory() as session, session.begin():
        photos = await repository.photo_set_by_id(session, photo_set_id=photo_set_id)
        if photos is None:
            return "GONE"
        if photos.state != "STORED":
            return photos.state
        owner = await repository.get_session_by_id(session, session_id=photos.session_id)
        if owner is None:
            return "GONE"
        user_id = owner.user_id
        session.expunge(photos)

    found = await _read_photos(photos, user_id=user_id)
    seen: list[dict[str, object]] | None = None
    reply = VisionReply({})
    if found:
        seen, reply = await _describe(provider, found)

    async with factory() as session, session.begin():
        current = await repository.photo_set_by_id(session, photo_set_id=photo_set_id, lock=True)
        if current is None:
            return "GONE"
        if current.state == "STORED":
            current.state = "REVIEWED" if seen is not None else "FAILED"
            current.observations = seen
            current.failure_reason = (
                None if seen is not None else "review_invalid" if found else "no_photos"
            )
            current.settled_at = now
            if found:
                current.provider = provider.name
                current.model_id = provider.model_id
                current.prompt_version = provider.prompt_version
                current.input_tokens = reply.input_tokens
                current.output_tokens = reply.output_tokens
        state = current.state
    # Committed first: a crash here leaves photos for the sweep, never a
    # review that has to be paid for twice.
    async with factory() as session, session.begin():
        settled = await repository.photo_set_by_id(session, photo_set_id=photo_set_id, lock=True)
        if settled is not None:
            await _delete_photos(settled, user_id=user_id, now=now)
    logger.info("interview_photos_reviewed", state=state, photos=len(found))
    return state


@dataclass(slots=True)
class SweepPage:
    deleted: int = 0
    given_up: int = 0
    asked_again: int = 0
    next_after: uuid.UUID | None = None


async def sweep_page(
    session: AsyncSession, *, now: datetime | None = None, after_id: uuid.UUID | None = None
) -> SweepPage:
    """**System use** (every ten minutes). Deletes what is due and asks again
    for reviews that never happened. A set older than `PHOTOS_KEPT_HOURS` is
    given up on whatever its state: the promise is about time, not about our
    workers. An hour early, so one missed run still keeps it."""
    now = _now(now)
    give_up_at = now - timedelta(hours=PHOTOS_KEPT_HOURS - 1)
    page = SweepPage()
    due = await repository.photo_sets_to_clear(
        session,
        now=now,
        created_before=give_up_at,
        asked_before=now - REVIEW_AGAIN_AFTER,
        after_id=after_id,
        limit=SWEEP_BATCH,
    )
    for photos, user_id in due:
        if photos.state in _WAITING and photos.created_at <= give_up_at:
            photos.failure_reason = (
                "never_arrived" if photos.state == "UPLOADING" else "review_unavailable"
            )
            photos.state = "FAILED"
            photos.settled_at = now
            page.given_up += 1
        if photos.state not in _WAITING:
            await _delete_photos(photos, user_id=user_id, now=now)
            page.deleted += photos.photos_deleted_at is not None
        else:
            await _ask_for_review(session, photos, user_id=user_id, now=now)
            page.asked_again += 1
    await session.flush()
    if len(due) == SWEEP_BATCH:
        page.next_after = due[-1][0].id
    return page


async def tips_so_far(
    session: AsyncSession, *, user_id: uuid.UUID, session_id: uuid.UUID
) -> list[str]:
    """Codes from `live_tips`, for the student to read during the next answer.
    Nothing at all while there is nothing reviewed, and once the camera is off."""
    row = await repository.get_session(session, user_id=user_id, session_id=session_id)
    if row is None:
        raise InterviewSessionNotFoundError()
    if await camera_consent(session, row) is None:
        return []
    sets = await repository.photo_sets(session, session_id=row.id)
    return live_tips([AnswerPhotos(s.question_index, s.observations or []) for s in sets])


# ---------------------------------------------------------------------------
# The report's camera section
# ---------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class OnCamera:
    #: PENDING, READY, NOT_ENOUGH, FAILED or REMOVED.
    status: str
    feedback: CameraFeedback | None = None
    simulated: bool = False


async def on_camera(
    session: AsyncSession, *, user_id: uuid.UUID, session_id: uuid.UUID, now: datetime | None = None
) -> OnCamera | None:
    """None for an audio interview. Assembled from what was seen on every read,
    like the rest of the report."""
    now = _now(now)
    row = await repository.get_session(session, user_id=user_id, session_id=session_id)
    if row is None:
        raise InterviewSessionNotFoundError()
    if row.mode != MODE_VIDEO:
        return None
    consent = await repository.video_consent(session, session_id=row.id)
    if consent is None or consent.withdrawn_at is not None:
        return OnCamera("REMOVED")

    sets = await repository.photo_sets(session, session_id=row.id)
    arriving = row.completed_at is None or now <= row.completed_at + timedelta(
        minutes=PHOTOS_WAIT_MINUTES
    )
    answered = {
        a.question_index
        for a in await repository.answers_for(session, session_id=row.id)
        if a.upload_state == "STORED"
    }
    missing = answered - {s.question_index for s in sets if s.state != "UPLOADING"}
    if any(s.state == "STORED" for s in sets) or (missing and arriving):
        return OnCamera("PENDING")

    reviewed = [s for s in sets if s.state == "REVIEWED"]
    if not reviewed:
        return OnCamera("FAILED" if any(s.state == "FAILED" for s in sets) else "NOT_ENOUGH")
    feedback = assemble(
        [
            AnswerPhotos(s.question_index, s.observations or [], s.camera_off_seconds)
            for s in reviewed
        ]
    )
    return OnCamera(
        "READY" if feedback.enough else "NOT_ENOUGH",
        feedback,
        simulated=any(s.provider == "stub" for s in reviewed),
    )
