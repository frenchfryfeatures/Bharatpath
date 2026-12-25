"""ai_interviews - the part other modules may import: the switch, the prices,
and granting what was paid for.

**It imports no other module's service, on purpose.** `billing` imports this,
and the courses and practice interviews import `billing`. Jobs and applications
read the score, so reaching them from here would let an add-on reach `scoring`
(invariant 4-prime, import-linter).

**`record_purchase` is the only grant.** `billing._settle` calls it once the
payment's signature has verified, and the database holds the same rule
(`guard_ai_interview_package`). The switch, `ai_interviews.sale`, decides what
can be bought and whether jobs carry the label. **It never touches what was
already sold.**
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Final

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import clear_transaction_tenant, set_transaction_tenant
from app.core.logging import get_logger
from app.modules.ai_interviews import repository
from app.modules.ai_interviews.domain import (
    SALE_CONFIG_KEY,
    sale_from_config,
)
from app.modules.subscriptions.catalogue import AI_INTERVIEW_PRODUCTS

logger = get_logger(__name__)

#: The employer has to follow the answers, so English unless they choose.
DEFAULT_LANGUAGE: Final = "en"


def _now(now: datetime | None) -> datetime:
    return now or datetime.now(UTC)


# ---------------------------------------------------------------------------
# The switch and the price list
# ---------------------------------------------------------------------------
async def on_sale(session: AsyncSession, *, now: datetime | None = None) -> bool:
    """No row means off. A malformed one raises (`domain.sale_from_config`)."""
    row = await repository.current_config(session, key=SALE_CONFIG_KEY, now=_now(now))
    return row is not None and sale_from_config(row.value)


async def labels(session: AsyncSession, *, job_ids: list[uuid.UUID]) -> dict[uuid.UUID, str]:
    """AUDIO or VIDEO for each job that carries the "AI Interview" label.

    The switch is read first, so with the feature off nothing else is."""
    if not job_ids or not await on_sale(session):
        return {}
    return await repository.kinds_by_job(session, job_ids=job_ids)


async def sync_catalogue(session: AsyncSession) -> int:
    """Write the prices from `subscriptions/catalogue.py`. Returns rows written.
    A changed price or seat count is a new version; the old one is switched off
    and never edited, because a package was bought against it."""
    written = 0
    for entry in AI_INTERVIEW_PRODUCTS:
        latest = await repository.latest_product_version(session, code=entry.code)
        if (
            latest is not None
            and latest.active
            and (latest.price_minor, latest.seats) == (entry.price_minor, entry.seats)
        ):
            continue
        if latest is not None:
            latest.active = False
        await repository.insert_product(
            session,
            code=entry.code,
            kind=entry.kind,
            seats=entry.seats,
            price_minor=entry.price_minor,
            active=True,
            version=latest.version + 1 if latest is not None else 1,
        )
        written += 1
    return written


# ---------------------------------------------------------------------------
# Granting
# ---------------------------------------------------------------------------
async def record_purchase(
    session: AsyncSession, *, payment_id: uuid.UUID, checkout_id: uuid.UUID
) -> None:
    """What a verified payment bought. Called only from `billing._settle`.

    **The one other place a tenant is bound without a membership** (the first is
    the expiry sweep): settling has nobody signed in, and the checkout was
    written by a member of that organisation when it was opened.
    """
    checkout = await repository.get_checkout(session, checkout_id=checkout_id)
    if checkout is None:  # pragma: no cover - the payment was opened for it
        raise RuntimeError(f"payment {payment_id} names no AI Interview checkout")
    await set_transaction_tenant(session, checkout.tenant_id)
    if await repository.package_for_payment(session, payment_id=payment_id) is None:
        await repository.lock_job(session, purpose="checkout", job_id=checkout.job_id)
        await repository.insert_package(
            session,
            tenant_id=checkout.tenant_id,
            job_id=checkout.job_id,
            checkout_id=checkout.id,
            payment_id=payment_id,
            kind=checkout.kind,
            seats=checkout.seats,
        )
        setup = await repository.get_setup(session, job_id=checkout.job_id)
        if setup is None:
            await repository.insert_setup(
                session,
                tenant_id=checkout.tenant_id,
                job_id=checkout.job_id,
                kind=checkout.kind,
                language=DEFAULT_LANGUAGE,
            )
        elif setup.kind != checkout.kind:
            # Two checkouts of different kinds, both paid. The seats are theirs;
            # the kind stays what the job had. Somebody should look.
            logger.warning(
                "ai_interview_kinds_differ", job_id=str(checkout.job_id), bought=checkout.kind
            )
        logger.info(
            "ai_interview_package_bought", job_id=str(checkout.job_id), seats=checkout.seats
        )
    await clear_transaction_tenant(session)
