"""ai_interviews - what an employer sees and does on a job: buy, seats, questions.

What is paid for is granted elsewhere, by `offer.record_purchase`, once the
payment's signature has verified.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import KybRequiredError, PermissionDeniedError, ValidationError
from app.core.i18n import LOCALE_CODES
from app.core.logging import get_logger
from app.core.tenant import TenantContext
from app.modules.ai_interviews import copy, repository
from app.modules.ai_interviews.domain import (
    KINDS,
    MAX_PRIORITY,
    HeldSeat,
    Seats,
    count_seats,
    question_refusal,
)
from app.modules.ai_interviews.errors import (
    NotBoughtError,
    NotForThisJobError,
    NotOfferedError,
    QuestionsInvalidError,
    TooManyPriorityError,
)
from app.modules.ai_interviews.offer import on_sale
from app.modules.ai_interviews.reviewer import switched_on
from app.modules.billing import service as billing_service
from app.modules.billing.models import Payment
from app.modules.employer import service as employer_service
from app.modules.interview.domain import normalise_prompt
from app.modules.jobs import service as jobs_service
from app.modules.jobs.details import parse_stored
from app.settings import get_settings

logger = get_logger(__name__)


def _now(now: datetime | None) -> datetime:
    return now or datetime.now(UTC)


# ---------------------------------------------------------------------------
# Reading a job
# ---------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class JobInterview:
    job_id: uuid.UUID
    cannot_buy_reason: str | None
    products: Sequence[Any]
    setup: Any | None
    seats: dict[str, Seats]
    questions: Sequence[Any]


async def seats_of(session: AsyncSession, *, job_id: uuid.UUID, now: datetime) -> dict[str, Seats]:
    """Kind -> its seats, for the kinds that were bought; empty before the first.
    An audio seat never pays for a video interview, nor the other way."""
    bought = await repository.seats_bought(session, job_id=job_id)
    held = await repository.held_seats(session, job_id=job_id)
    return {
        kind: count_seats(
            total=bought[kind],
            held=[
                HeldSeat(state=state, expires_at=expires_at)
                for offered, state, expires_at in held
                if offered == kind
            ],
            now=now,
        )
        for kind in KINDS
        if kind in bought
    }


async def _why_not(session: AsyncSession, *, ctx: TenantContext, job: Any) -> str | None:
    if job.status == "CLOSED":
        return "JOB_CLOSED"
    if parse_stored(job.details).application.method == "EXTERNAL":
        return "APPLIES_ELSEWHERE"
    if await employer_service.kyb_status(session, ctx=ctx) != "APPROVED":
        return "NOT_VERIFIED"
    return None


async def price_list(session: AsyncSession, *, now: datetime | None = None) -> Sequence[Any]:
    """What is for sale today, for a job nobody has saved yet. Empty when the
    switch is off, so the job form says nothing about interviews at all."""
    return await repository.products_on_sale(session) if await on_sale(session, now=now) else []


async def for_job(
    session: AsyncSession, *, ctx: TenantContext, job_id: uuid.UUID, now: datetime | None = None
) -> JobInterview:
    """The job's panel. Another organisation's job is a 404."""
    now = _now(now)
    job = await jobs_service.get_job(session, ctx=ctx, job_id=job_id)
    setup = await repository.get_setup(session, job_id=job.id)
    reason = (
        await _why_not(session, ctx=ctx, job=job)
        if await on_sale(session, now=now)
        else "NOT_OFFERED"
    )
    products = await repository.products_on_sale(session) if reason != "NOT_OFFERED" else []
    return JobInterview(
        job_id=job.id,
        cannot_buy_reason=reason,
        products=products,
        setup=setup,
        seats=await seats_of(session, job_id=job.id, now=now),
        questions=await repository.questions(session, job_id=job.id) if setup is not None else (),
    )


# ---------------------------------------------------------------------------
# Buying
# ---------------------------------------------------------------------------
@dataclass(frozen=True, slots=True)
class CheckoutTerms:
    checkout_id: uuid.UUID
    code: str
    price_minor: int


async def checkout_terms(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    job_id: uuid.UUID,
    kind: str,
    now: datetime | None = None,
) -> CheckoutTerms:
    """Refuse before any payment exists, and keep what was shown.

    The payment is for this row, not for the product: the row says which job,
    so a settled payment can only ever give seats to the job it was opened for.
    """
    now = _now(now)
    if ctx.tenant_id is None:
        raise PermissionDeniedError()
    if not await on_sale(session, now=now):
        raise NotOfferedError()
    job = await jobs_service.get_job(session, ctx=ctx, job_id=job_id)
    reason = await _why_not(session, ctx=ctx, job=job)
    if reason == "NOT_VERIFIED":
        raise KybRequiredError()
    if reason is not None:
        raise NotForThisJobError(params={"reason": reason})
    product = next((p for p in await repository.products_on_sale(session) if p.kind == kind), None)
    if product is None:
        raise NotOfferedError()
    await repository.lock_job(session, purpose="checkout", job_id=job.id)
    row = await repository.unpaid_checkout(
        session,
        job_id=job.id,
        product_id=product.id,
        created_by=ctx.user_id,
        since=now - timedelta(minutes=get_settings().payments_checkout_reuse_minutes),
    )
    if row is None:
        row = await repository.insert_checkout(
            session,
            tenant_id=ctx.tenant_id,
            job_id=job.id,
            product_id=product.id,
            kind=product.kind,
            seats=product.seats,
            price_minor=product.price_minor,
            shown=list(terms_of(product)),
            created_by=ctx.user_id,
            created_at=now,
        )
    return CheckoutTerms(checkout_id=row.id, code=product.code, price_minor=row.price_minor)


def terms_of(product: Any) -> tuple[str, ...]:
    """What somebody pressing Pay now would be promised."""
    return copy.package_terms(kind=product.kind, seats=product.seats, feedback=switched_on())


async def checkout(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    job_id: uuid.UUID,
    kind: str,
    now: datetime | None = None,
) -> Payment:
    """Open the payment. It grants nothing: only its verified callback does."""
    now = _now(now)
    terms = await checkout_terms(session, ctx=ctx, job_id=job_id, kind=kind, now=now)
    return await billing_service.checkout_ai_interview_package(
        session,
        ctx=ctx,
        checkout_id=terms.checkout_id,
        code=terms.code,
        price_minor=terms.price_minor,
        now=now,
    )


# ---------------------------------------------------------------------------
# The employer's questions
# ---------------------------------------------------------------------------
async def save_questions(
    session: AsyncSession,
    *,
    ctx: TenantContext,
    job_id: uuid.UUID,
    questions: Sequence[tuple[str, bool]],
    language: str | None = None,
) -> None:
    """Replace the job's list. Refused before a package is paid for, here and
    in the database. A student who has started keeps the list they started
    with (`AiInterview.plan`)."""
    job = await jobs_service.get_job(session, ctx=ctx, job_id=job_id)
    if ctx.tenant_id is None:  # pragma: no cover - `get_job` refused already
        raise PermissionDeniedError()
    if await repository.get_setup(session, job_id=job.id) is None:
        raise NotBoughtError()
    if language is not None and language not in LOCALE_CODES:
        raise ValidationError(code="ai_interview_language_unknown")

    items = [(" ".join(text.split()), priority) for text, priority in questions]
    problems: list[dict[str, Any]] = []
    seen: set[str] = set()
    for index, (words, _) in enumerate(items):
        plain = normalise_prompt(words)
        problem = question_refusal(words) or ("question_repeated" if plain in seen else None)
        seen.add(plain)
        if problem is not None:
            problems.append({"index": index, "problem": problem})
    if problems:
        raise QuestionsInvalidError(params={"problems": problems})
    if sum(priority for _, priority in items) > MAX_PRIORITY:
        raise TooManyPriorityError(params={"max": MAX_PRIORITY})

    await repository.lock_job(session, purpose="questions", job_id=job.id)
    await repository.replace_questions(
        session,
        tenant_id=ctx.tenant_id,
        job_id=job.id,
        created_by=ctx.user_id,
        items=items,
    )
    if language is not None:
        await repository.set_language(session, job_id=job.id, language=language)
