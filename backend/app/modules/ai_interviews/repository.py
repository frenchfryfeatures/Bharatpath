"""ai_interviews - persistence. SQL lives here and nowhere else.

Every read of a tenant table runs under the caller's own binding: the
organisation's (`app.tenant_id`) or the student's (`app.user_id`). Row security
answers for the rest, and `WHERE` clauses repeat it.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, or_, select, text, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.models import ConfigValue
from app.modules.ai_interviews.copy import FEEDBACK_CONSENTS
from app.modules.ai_interviews.domain import OPEN_INVITATION
from app.modules.ai_interviews.models import (
    AiInterview,
    AiInterviewAnswer,
    AiInterviewCheckout,
    AiInterviewPackage,
    AiInterviewProduct,
    AiInterviewQuestion,
    AiInterviewReview,
    AiInterviewSetup,
)


async def current_config(session: AsyncSession, *, key: str, now: datetime) -> ConfigValue | None:
    """The newest row for `key` already in effect (each module keeps its own)."""
    result = await session.execute(
        select(ConfigValue)
        .where(ConfigValue.key == key, ConfigValue.effective_from <= now)
        .order_by(ConfigValue.version.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()


async def lock_job(session: AsyncSession, *, purpose: str, job_id: uuid.UUID) -> None:
    """Serialise one thing for one job, to the end of the transaction. `seats`
    takes the lock `guard_ai_interview_write` takes."""
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"ai_interview_{purpose}:{job_id}"},
    )


# --- the price list -----------------------------------------------------------------
async def latest_product_version(session: AsyncSession, *, code: str) -> AiInterviewProduct | None:
    result = await session.execute(
        select(AiInterviewProduct)
        .where(AiInterviewProduct.code == code)
        .order_by(AiInterviewProduct.version.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()


async def insert_product(session: AsyncSession, **values: Any) -> None:
    session.add(AiInterviewProduct(**values))
    await session.flush()


async def products_on_sale(session: AsyncSession) -> list[AiInterviewProduct]:
    result = await session.execute(
        select(AiInterviewProduct)
        .where(AiInterviewProduct.active.is_(True))
        .order_by(AiInterviewProduct.price_minor, AiInterviewProduct.code)
    )
    return list(result.scalars())


# --- checkouts and packages -----------------------------------------------------------
async def unpaid_checkout(
    session: AsyncSession,
    *,
    job_id: uuid.UUID,
    product_id: uuid.UUID,
    created_by: uuid.UUID,
    since: datetime,
) -> AiInterviewCheckout | None:
    """A second press finds the first's checkout, and so its payment."""
    result = await session.execute(
        select(AiInterviewCheckout)
        .outerjoin(AiInterviewPackage, AiInterviewPackage.checkout_id == AiInterviewCheckout.id)
        .where(
            AiInterviewCheckout.job_id == job_id,
            AiInterviewCheckout.product_id == product_id,
            AiInterviewCheckout.created_by == created_by,
            AiInterviewCheckout.created_at >= since,
            AiInterviewPackage.id.is_(None),
        )
        .order_by(AiInterviewCheckout.created_at.desc())
        .limit(1)
    )
    return result.scalar_one_or_none()


async def insert_checkout(session: AsyncSession, **values: Any) -> AiInterviewCheckout:
    row = AiInterviewCheckout(**values)
    session.add(row)
    await session.flush()
    return row


async def get_checkout(
    session: AsyncSession, *, checkout_id: uuid.UUID
) -> AiInterviewCheckout | None:
    return await session.get(AiInterviewCheckout, checkout_id)


async def package_for_payment(
    session: AsyncSession, *, payment_id: uuid.UUID
) -> AiInterviewPackage | None:
    result = await session.execute(
        select(AiInterviewPackage).where(AiInterviewPackage.payment_id == payment_id)
    )
    return result.scalar_one_or_none()


async def insert_package(session: AsyncSession, **values: Any) -> None:
    session.add(AiInterviewPackage(**values))
    await session.flush()


async def seats_bought(session: AsyncSession, *, job_id: uuid.UUID) -> dict[str, int]:
    """Kind -> seats, for the kinds this job has a package of."""
    result = await session.execute(
        select(AiInterviewPackage.kind, func.sum(AiInterviewPackage.seats))
        .where(AiInterviewPackage.job_id == job_id)
        .group_by(AiInterviewPackage.kind)
    )
    return {kind: int(seats) for kind, seats in result}


# --- setup and questions ----------------------------------------------------------------
async def get_setup(session: AsyncSession, *, job_id: uuid.UUID) -> AiInterviewSetup | None:
    result = await session.execute(
        select(AiInterviewSetup).where(AiInterviewSetup.job_id == job_id)
    )
    return result.scalar_one_or_none()


async def insert_setup(session: AsyncSession, **values: Any) -> None:
    session.add(AiInterviewSetup(**values))
    await session.flush()


async def set_language(session: AsyncSession, *, job_id: uuid.UUID, language: str) -> None:
    await session.execute(
        update(AiInterviewSetup)
        .where(AiInterviewSetup.job_id == job_id)
        .values(language=language, updated_at=func.now())
    )


async def questions(session: AsyncSession, *, job_id: uuid.UUID) -> list[AiInterviewQuestion]:
    result = await session.execute(
        select(AiInterviewQuestion)
        .where(AiInterviewQuestion.job_id == job_id)
        .order_by(AiInterviewQuestion.position)
    )
    return list(result.scalars())


async def replace_questions(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    job_id: uuid.UUID,
    created_by: uuid.UUID,
    items: Sequence[tuple[str, bool]],
) -> None:
    await session.execute(delete(AiInterviewQuestion).where(AiInterviewQuestion.job_id == job_id))
    session.add_all(
        AiInterviewQuestion(
            tenant_id=tenant_id,
            job_id=job_id,
            position=position,
            text=words,
            priority=priority,
            created_by=created_by,
        )
        for position, (words, priority) in enumerate(items)
    )
    await session.flush()


# --- invitations --------------------------------------------------------------------------
async def held_seats(
    session: AsyncSession, *, job_id: uuid.UUID
) -> list[tuple[str, str, datetime]]:
    """`(offered_kind, state, expires_at)`: a video seat answered in audio is
    still a video seat."""
    result = await session.execute(
        select(AiInterview.offered_kind, AiInterview.state, AiInterview.expires_at).where(
            AiInterview.job_id == job_id,
            AiInterview.state.in_(("INVITED", "STARTED", "SUBMITTED")),
        )
    )
    return [(row[0], row[1], row[2]) for row in result]


async def latest_for_application(
    session: AsyncSession, *, application_id: uuid.UUID, for_update: bool = False
) -> AiInterview | None:
    query = (
        select(AiInterview)
        .where(AiInterview.application_id == application_id)
        .order_by(AiInterview.invited_at.desc(), AiInterview.id.desc())
        .limit(1)
    )
    if for_update:
        query = query.with_for_update().execution_options(populate_existing=True)
    result = await session.execute(query)
    return result.scalar_one_or_none()


async def insert_invitation(session: AsyncSession, **values: Any) -> AiInterview:
    row = AiInterview(state="INVITED", **values)
    session.add(row)
    await session.flush()
    return row


async def save(session: AsyncSession, *, interview: AiInterview, **changes: Any) -> AiInterview:
    for name, value in changes.items():
        setattr(interview, name, value)
    await session.flush()
    return interview


# --- the student's side: every query runs with `app.user_id` bound -------------------------
async def lock_interview(session: AsyncSession, *, interview_id: uuid.UUID, purpose: str) -> None:
    await session.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"ai_interview_{purpose}:{interview_id}"},
    )


def _visible_to_candidate() -> Any:
    # Hide pending invitations, but keep interviews already taken or in progress.
    return (AiInterview.state != OPEN_INVITATION) | ~func.employer_contact_blocked(
        AiInterview.candidate_id, AiInterview.tenant_id
    )


async def mine(
    session: AsyncSession, *, candidate_id: uuid.UUID, limit: int = 50
) -> list[AiInterview]:
    result = await session.execute(
        select(AiInterview)
        .where(AiInterview.candidate_id == candidate_id, _visible_to_candidate())
        .order_by(AiInterview.invited_at.desc(), AiInterview.id.desc())
        .limit(limit)
    )
    return list(result.scalars())


async def get_mine(
    session: AsyncSession,
    *,
    interview_id: uuid.UUID,
    candidate_id: uuid.UUID,
    for_update: bool = False,
) -> AiInterview | None:
    query = select(AiInterview).where(
        AiInterview.id == interview_id,
        AiInterview.candidate_id == candidate_id,
        _visible_to_candidate(),
    )
    if for_update:
        # NO KEY: an answer's foreign key may still be checked against it.
        query = query.with_for_update(key_share=True).execution_options(populate_existing=True)
    return (await session.execute(query)).scalar_one_or_none()


async def employer_questions(
    session: AsyncSession, *, interview_id: uuid.UUID
) -> tuple[str, list[dict[str, Any]]]:
    """`(language, [{text, priority}])` for the student's own open invitation,
    through a function: their transaction may read neither table."""
    row = (
        await session.execute(
            text("SELECT language, questions FROM ai_interview_questions_for(:id)"),
            {"id": interview_id},
        )
    ).one()
    return str(row.language), list(row.questions)


async def answers(session: AsyncSession, *, interview_id: uuid.UUID) -> list[AiInterviewAnswer]:
    result = await session.execute(
        select(AiInterviewAnswer)
        .where(AiInterviewAnswer.interview_id == interview_id)
        .order_by(AiInterviewAnswer.question_index)
        .execution_options(populate_existing=True)
    )
    return list(result.scalars())


async def lock_answer(
    session: AsyncSession, *, interview_id: uuid.UUID, question_index: int
) -> AiInterviewAnswer | None:
    result = await session.execute(
        select(AiInterviewAnswer)
        .where(
            AiInterviewAnswer.interview_id == interview_id,
            AiInterviewAnswer.question_index == question_index,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def insert_answer(session: AsyncSession, **values: Any) -> AiInterviewAnswer:
    row = AiInterviewAnswer(state="ASKED", times_begun=0, **values)
    session.add(row)
    await session.flush()
    return row


async def save_answer(
    session: AsyncSession, *, answer: AiInterviewAnswer, **changes: Any
) -> AiInterviewAnswer:
    for name, value in changes.items():
        setattr(answer, name, value)
    await session.flush()
    return answer


async def forget_what_was_heard(session: AsyncSession, *, interview_id: uuid.UUID) -> None:
    await session.execute(
        update(AiInterviewAnswer)
        .where(
            AiInterviewAnswer.interview_id == interview_id,
            AiInterviewAnswer.transcript.is_not(None),
        )
        .values(transcript=None)
    )


# --- the clean-up task: every query runs with one organisation bound -----------------------
async def _claim(session: AsyncSession, *, limit: int, where: Sequence[Any]) -> list[AiInterview]:
    result = await session.execute(
        select(AiInterview)
        .where(*where)
        .order_by(AiInterview.expires_at, AiInterview.id)
        .limit(limit)
        .with_for_update(skip_locked=True)
    )
    return list(result.scalars())


async def lock_lapsed(
    session: AsyncSession, *, tenant_id: uuid.UUID, now: datetime, limit: int
) -> list[AiInterview]:
    return await _claim(
        session,
        limit=limit,
        where=(
            AiInterview.tenant_id == tenant_id,
            AiInterview.state == "INVITED",
            AiInterview.expires_at <= now,
        ),
    )


async def lock_to_remind(
    session: AsyncSession, *, tenant_id: uuid.UUID, now: datetime, before: datetime, limit: int
) -> list[AiInterview]:
    return await _claim(
        session,
        limit=limit,
        where=(
            AiInterview.tenant_id == tenant_id,
            AiInterview.state == "INVITED",
            AiInterview.reminded_at.is_(None),
            AiInterview.expires_at > now,
            AiInterview.expires_at <= before,
        ),
    )


async def lock_overdue(
    session: AsyncSession, *, tenant_id: uuid.UUID, now: datetime, limit: int
) -> list[AiInterview]:
    return await _claim(
        session,
        limit=limit,
        where=(
            AiInterview.tenant_id == tenant_id,
            AiInterview.state == "STARTED",
            AiInterview.finish_by <= now,
        ),
    )


async def due_for_deletion(
    session: AsyncSession, *, tenant_id: uuid.UUID, now: datetime, limit: int
) -> list[tuple[uuid.UUID, uuid.UUID]]:
    result = await session.execute(
        select(AiInterview.id, AiInterview.candidate_id)
        .where(
            AiInterview.tenant_id == tenant_id,
            AiInterview.recordings_deleted_at.is_(None),
            AiInterview.recordings_delete_after <= now,
        )
        .order_by(AiInterview.recordings_delete_after, AiInterview.id)
        .limit(limit)
    )
    return [(row[0], row[1]) for row in result]


async def mark_deleted(session: AsyncSession, *, interview_id: uuid.UUID, now: datetime) -> None:
    await session.execute(
        update(AiInterview)
        .where(AiInterview.id == interview_id, AiInterview.recordings_deleted_at.is_(None))
        .values(recordings_deleted_at=now)
    )


async def cancelled_with_job(session: AsyncSession, *, job_id: uuid.UUID) -> list[AiInterview]:
    result = await session.execute(
        select(AiInterview)
        .where(
            AiInterview.job_id == job_id,
            AiInterview.state == "CANCELLED",
            AiInterview.end_reason == "JOB_CLOSED",
        )
        .order_by(AiInterview.id)
    )
    return list(result.scalars())


async def kinds_by_job(session: AsyncSession, *, job_ids: list[uuid.UUID]) -> dict[uuid.UUID, str]:
    """Which of these jobs an AI Interview was bought for: VIDEO if any of it
    was video, because a student may be asked to go on camera. Through a function
    that says that and nothing else, because a student may not read the rows."""
    result = await session.execute(
        text("SELECT job_id, kind FROM jobs_with_ai_interview(CAST(:ids AS uuid[]))"),
        {"ids": job_ids},
    )
    return {row.job_id: row.kind for row in result}


# --- the AI feedback: every query runs with one organisation bound --------------------------
async def get_for_employer(session: AsyncSession, *, interview_id: uuid.UUID) -> AiInterview | None:
    result = await session.execute(
        select(AiInterview)
        .where(AiInterview.id == interview_id)
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def review_of(session: AsyncSession, *, interview_id: uuid.UUID) -> AiInterviewReview | None:
    result = await session.execute(
        select(AiInterviewReview)
        .where(AiInterviewReview.interview_id == interview_id)
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def claim_review(
    session: AsyncSession, *, interview: AiInterview, now: datetime, hold: timedelta
) -> AiInterviewReview | None:
    """The interview's review, for this worker alone until `hold` has passed. None
    when it is finished or another worker has it."""
    await session.execute(
        pg_insert(AiInterviewReview)
        .values(
            id=uuid.uuid4(),
            interview_id=interview.id,
            tenant_id=interview.tenant_id,
            candidate_id=interview.candidate_id,
            status="PENDING",
        )
        .on_conflict_do_nothing(index_elements=["interview_id"])
    )
    result = await session.execute(
        update(AiInterviewReview)
        .where(
            AiInterviewReview.interview_id == interview.id,
            AiInterviewReview.status == "PENDING",
            or_(AiInterviewReview.busy_until.is_(None), AiInterviewReview.busy_until <= now),
        )
        .values(
            busy_until=now + hold, attempts=AiInterviewReview.attempts + 1, updated_at=func.now()
        )
        .returning(AiInterviewReview)
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def save_review(session: AsyncSession, *, interview_id: uuid.UUID, **changes: Any) -> bool:
    """False when it has been finished or deleted meanwhile."""
    result = await session.execute(
        update(AiInterviewReview)
        .where(
            AiInterviewReview.interview_id == interview_id, AiInterviewReview.status == "PENDING"
        )
        .values(**changes, updated_at=func.now())
        .returning(AiInterviewReview.id)
    )
    return result.scalar_one_or_none() is not None


async def delete_review(session: AsyncSession, *, interview_id: uuid.UUID) -> None:
    await session.execute(
        delete(AiInterviewReview).where(AiInterviewReview.interview_id == interview_id)
    )


async def without_feedback(
    session: AsyncSession,
    *,
    tenant_id: uuid.UUID,
    now: datetime,
    quiet_since: datetime,
    limit: int,
) -> list[AiInterview]:
    """Submitted interviews nobody has written about since `quiet_since`.,
    whose student was told that somebody would."""
    result = await session.execute(
        select(AiInterview)
        .outerjoin(AiInterviewReview, AiInterviewReview.interview_id == AiInterview.id)
        .where(
            AiInterview.tenant_id == tenant_id,
            AiInterview.state == "SUBMITTED",
            AiInterview.recordings_deleted_at.is_(None),
            AiInterview.recordings_delete_after > now,
            AiInterview.submitted_at <= quiet_since,
            AiInterview.consent_version.in_(FEEDBACK_CONSENTS),
            or_(
                AiInterviewReview.id.is_(None),
                (AiInterviewReview.status == "PENDING")
                & (AiInterviewReview.updated_at <= quiet_since),
            ),
        )
        .order_by(AiInterview.submitted_at, AiInterview.id)
        .limit(limit)
    )
    return list(result.scalars())
