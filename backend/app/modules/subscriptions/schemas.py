"""subscriptions - Pydantic request/response DTOs

Plans, periods, renewal, cancellation, seats.

Separate Create / Update / Read schemas. ORM models are never exposed
directly - the schema IS the API contract, and for several modules it is also
where an invariant is enforced structurally.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import Field

from app.core.schemas import ApiSchema


class _Base(ApiSchema):
    """Every schema in this module. `ApiSchema` strips the control
    characters Postgres cannot store -- see `app/core/schemas.py`."""


class PlanResponse(_Base):
    code: str
    audience: Literal["CANDIDATE", "EMPLOYER", "COLLEGE"]
    period: str
    months: int = Field(ge=1)
    price_minor: int = Field(ge=0, description="Paise.")
    currency: str = "INR"
    seat_allowance: int | None = None


class SubscriptionResponse(_Base):
    state: Literal["NONE", "PENDING", "ACTIVE", "GRACE", "LAPSED", "CANCELLED"] = Field(
        description="NONE: never subscribed. GRACE: the period ended while an automatic "
        "renewal is being retried; access continues until current_period_end."
    )
    has_access: bool = Field(
        description="Whether paid features are open right now, through this subscription or, "
        "for a candidate, through a seat their college pays for."
    )
    through_college: bool = Field(
        default=False,
        description="The access comes from a college seat and not from a subscription of "
        "their own, so there is no period here and nothing to renew or cancel.",
    )
    plan_code: str | None = None
    period: str | None = None
    current_period_start: datetime | None = None
    current_period_end: datetime | None = Field(
        default=None, description="Access ends at this instant, unless renewed."
    )
    cancel_at: datetime | None = Field(
        default=None, description="Set when the subscriber cancelled: it will not renew."
    )
    renews_automatically: bool = False
    mandate_state: str | None = None


class SubscriptionCheckoutRequest(_Base):
    plan_code: str = Field(min_length=1, max_length=64)
    discount_code: str | None = Field(
        default=None,
        max_length=64,
        description="Optional. Case does not matter. A code that cannot be used on this "
        "checkout is a 422 whose `code` says why: `discount_code_invalid`, "
        "`discount_code_expired`, `discount_code_exhausted`, "
        "`discount_code_already_used` or `discount_exceeds_price`.",
    )


class DiscountPreviewRequest(_Base):
    plan_code: str = Field(min_length=1, max_length=64)
    discount_code: str = Field(min_length=1, max_length=64)


class DiscountPreviewResponse(_Base):
    """What the checkout would ask for. Holds nothing: the code is checked
    again at checkout and may have been used up in between."""

    list_amount_minor: int = Field(ge=0, description="The plan's price, in paise.")
    discount_minor: int = Field(ge=0, description="What the code takes off, in paise.")
    amount_minor: int = Field(ge=0, description="What would be charged, in paise.")


class MandateResponse(_Base):
    state: str
    max_amount_minor: int = Field(
        gt=0, description="The most one renewal may debit. Fixed when registered."
    )
    valid_until: datetime | None = None
    authorisation_url: str = Field(description="Where the payer approves the mandate.")
